---
title: 流式开了，用户还在等：首字延迟的七段账
pubDate: 2026-12-04
cover: notes/ttft-streaming-latency/cover.svg
tags: [工程实践, 性能优化]
keywords: [AI 应用, 流式输出, TTFT, SSE]
draft: false
---

> **核心导读**：很多团队接了流式输出，用户还是觉得卡。原因往往不在模型，而在中间层：Nginx 默认攒够 4–8KB 才发、CORS/日志/Gzip 中间件把流截住、Agent 流程里一个同步工具调用就把整条流堵死。
>
> 用户感知的「快不快」，主要看**多久看到第一个字**，而不是总时长。一个 8 秒生成完的回答，改成 0.6 秒出首字、之后匀速流出，主观感受会好得多。
>
> 这篇把 TTFT 拆成七段，给出「假流式」的四类根因、一段可照抄的 Nginx 配置、分段度量方法和上线检查清单。数值是工程经验区间，不是基准；文末标注了来源。

---

## 一、先分清两个指标：TTFT 和总时长

用户评价一个 AI 应用「快不快」，往往不取决于总耗时，而取决于多快看到第一个字。

- **TTFT**（time to first token）：从请求发出到第一个字出现；
- **总时长**：从请求发出到最后一个字结束；
- **token 间隔**：两个字之间停顿多久，决定「卡不卡」。

一个 8 秒生成 400 字的回答，如果一次性吐出，用户会以为卡死；如果 0.6 秒出首字、之后匀速流出，感受完全不同。工程上最容易犯的错，是花大力气优化总耗时，却忽略了用户其实只在等第一个字。

还有一个常被忽略的指标：**token 间隔**。用户感知的「卡」往往不是首字慢，而是中途停顿——引擎抢占或批次重排时，token 间隔会突然变大。

![TTFT 与总时长的区别](./_ttft-streaming-latency/01-ttft-vs-total.svg)

## 二、七段账：时间花在哪

把一次请求拆开，TTFT 大致经过七段。下面是工程经验区间，不是基准：

| 环节 | 典型耗时 | 优化手段 |
|---|---:|---|
| 网络往返 | 20–80ms | CDN、就近接入、HTTP/2 |
| 网关 / 鉴权 | 5–20ms | 缓存 token 校验结果 |
| 排队 | 0–500ms | 扩容、调度优化、优先级队列 |
| 检索（如有） | 50–300ms | 缓存、并行、预取 |
| 首 token 生成 | 200–2000ms | 减 prefill、prefix cache |
| 网络传输 | 20–100ms | 压缩、分块 |
| 渲染 | 5–30ms | 虚拟滚动、增量渲染 |

![TTFT 七段：首 token 生成是最大头](./_ttft-streaming-latency/03-seven-stages.svg)

两个结论：

1. **网络只占约 5%。** 很多团队先优化网络，因为简单；改完几乎没有体感。真正的瓶颈在首 token 生成和排队。
2. **首 token 生成主要慢在 prefill。** 输入越长，prefill 越久；RAG 塞几千 token、多轮历史越积越多，都是 TTFT 的杀手。

所以优化顺序应该按「耗时 × 优化空间」排，而不是凭直觉。

## 三、假流式：四类根因

「流式开了但用户还在等」通常不是模型慢，而是中间层在攒批。四类常见根因：

### 3.1 Nginx 默认 `proxy_buffering`

Nginx 的天性是「攒一波再发」：先攒满 4KB 或 8KB，再发给客户端。这天然破坏流式。

```nginx
proxy_buffering off;
proxy_cache off;
chunked_transfer_encoding on;
proxy_read_timeout 600s;
proxy_send_timeout 600s;
```

`proxy_buffering off;` 是最核心的一行：强制 Nginx 拿到哪怕 1 个字节也立刻通过 TCP 推给下游。

### 3.2 后端中间件的「全量拦截器」

CORS、日志、Gzip 这些中间件，如果实现方式是「把流截住，等流结束再处理」，就会把流式变成假流式：

- Gzip 必然要等一段数据积攒起来才开始压；
- 日志组件用 `ContentCachingResponseWrapper` 把流截住，等结束才打日志放行。

修复：对该路径关闭 gzip；日志改成异步、非阻塞；响应头加 `X-Accel-Buffering: no`，告知上游代理禁止缓冲。

### 3.3 Agent 流程里的同步阻塞工具调用

如果 agent 在生成第一个字之前，先同步调用一个慢工具（查订单、查知识库、调外部 API），用户就会一直白屏。工具调用本身不是问题，问题是**把它放在首字之前**。

修复：能并行的工具并行；不能并行的，先吐一句「正在查询」的占位，再继续；或者把工具调用改成流式事件，让前端知道进度。

### 3.4 前端 fetch 流读取没有解码缓存

`fetch` 的 `ReadableStream` 返回的是字节块，不是字符串。没有做 `TextDecoder` 缓存，遇到多字节字符被切断时会出现乱码或卡顿。

```js
const reader = response.body.getReader();
const decoder = new TextDecoder();
let buffer = "";
while (true) {
  const { done, value } = await reader.read();
  if (done) break;
  buffer += decoder.decode(value, { stream: true });
  // 按行/事件解析 buffer，不要把整个 buffer 每帧重渲染
}
```

前端还有一个常见问题：每收到一个 chunk 就全量重排版。正确做法是增量追加节点，或按 30–50ms 的恒定节奏做平滑缓冲。

![假流式的四类根因](./_ttft-streaming-latency/02-fake-streaming.svg)

## 四、一段可照抄的服务端配置

服务端流式的最低配置，可以概括为：

```nginx
# Nginx
proxy_buffering off;
proxy_cache off;
chunked_transfer_encoding on;
proxy_read_timeout 600s;
proxy_send_timeout 600s;
gzip off;  # 至少对该路径关闭
```

```python
# FastAPI 示例：逐帧 flush
from fastapi.responses import StreamingResponse

async def event_stream():
    async for chunk in llm_stream():
        yield f"data: {chunk}\n\n"

return StreamingResponse(
    event_stream(),
    media_type="text/event-stream",
    headers={
        "X-Accel-Buffering": "no",
        "Cache-Control": "no-cache",
    },
)
```

为什么用 SSE 而不是 WebSocket？对话场景是单向推送，发送走普通 HTTP 就够了；SSE 兼容现有代理、负载均衡、鉴权，实现也简单。

## 五、分段度量：先测 TTFT，再测帧间隔

不要只看总时长，也不要只看均值。建议至少四个指标：

| 指标 | 看什么 | 异常指向 |
|---|---|---|
| TTFT P50/P95 | 首字快不快 | 大 → 排队、prefill、代理缓冲 |
| token 间隔 P95 | 中途卡不卡 | 大 → 引擎抢占、网络抖动、渲染 |
| 完整响应耗时 | 总时长 | 用于容量规划，不用于体感 |
| 中断率 | 流是否稳定 | 高 → 中间层超时、无心跳 |

一个实用的判断法：

- **TTFB 大、帧间隔正常** → 卡在排队或缓冲；
- **TTFB 正常、帧间隔大** → 卡在渲染或网络抖动；
- **整段一次性吐出** → 代理或框架缓冲；
- **首字慢但后续流畅** → 上游排队或 prompt 过长；
- **数据到了但页面不动** → 前端每帧全量重排版；
- **流中途断开不重连** → 中间层超时或无心跳。

原文给过一组效果对照：把「度量 TTFT → 关代理缓冲 → 服务端逐帧 flush → 客户端节流渲染 → 并发压测回归」走完，TTFT P50 从 4.2s 降到 0.6s，P99 从 9.8s 降到 1.4s。这是单一案例，不是通用基准，但能说明中间层的占比有多大。

## 六、流式与结构化输出、安全过滤的冲突

流式不是免费的，它和两件事天然冲突：

1. **结构化输出**：边生成边解析，前面的片段永远是不完整的 JSON。做法是「流式展示、最后校验」：前端先按文本流展示，等流结束后再做 schema 校验；或者用增量 JSON 解析器，但不要指望每个 chunk 都能解析。
2. **安全过滤**：等生成完再审核，用户已经看到了。折中做法是每累积一定长度（比如 20 字）做一次敏感词或分类器检查，命中则中断流并替换为提示。

没有方案能保证 100% 安全；流式是一个体验与管控的权衡，要在产品层明确取舍。

## 七、上线检查清单

- [ ] 是否单独监控 TTFT P50/P95，而不是只看总时长？
- [ ] 是否监控 token 间隔 P95，而不只看首字？
- [ ] Nginx 是否对该路径关闭 `proxy_buffering`？
- [ ] 是否对该路径关闭 gzip，或改成流式压缩？
- [ ] 日志/CORS 中间件是否会把流截住？
- [ ] 首个 token 之前是否有同步慢工具调用？
- [ ] 前端是否用 `TextDecoder` 流式解码，而不是拼接字节？
- [ ] 前端是否增量渲染，而不是每帧全量重排？
- [ ] SSE 是否设置了 `X-Accel-Buffering: no` 和心跳？
- [ ] 并发压测是否看 P99，而不是只看均值？

## 八、结论

流式是 AI 应用的基本要求，不是加分项。但「开了流式」不等于「用户觉得快」：

1. **先测 TTFT，再测帧间隔**，才知道卡在缓冲还是卡在模型。
2. **优先关代理缓冲和中间件拦截**，这两类最容易被忽略，也最容易修。
3. **首 token 之前不要做同步慢调用**；能并行就并行，不能并行就先给占位。
4. **流式和结构化输出、安全过滤有天然冲突**，要按产品场景做取舍。

如果只做一件事：**把 TTFT 和总时长拆成两个指标监控。** 只看总时长，你会一直优化错的地方。

---

## 参考资料

- 《首字延迟与流式体验：LLM 应用的前端性能工程》：<https://mukebb.blog.csdn.net/article/details/170586769>
- 《AI 应用后端工程(01)：流式输出开了，用户为什么还要干等？》：<https://blog.csdn.net/2301_78967866/article/details/169744484>
- 《拆解大模型后端的「假流式」与 TTFT 优化》：<https://blog.csdn.net/2301_79034198/article/details/169728593>
- 《一篇读懂流式输出：SSE、打字机效果与首 token 延迟的工程账》：<https://alishangtian.com/article/user-eea06df662>
- 《流式输出与首字延迟优化：让大模型应用的体感快起来》：<https://mukebb.blog.csdn.net/article/details/171349311>

**说明**

- 七段耗时的数值是文章给出的工程经验区间，不是统一基准；不同网络、模型、部署差异很大。
- 「TTFT P50 4.2s → 0.6s」是单一案例的效果对照，不是通用承诺。
- Nginx / FastAPI 配置是可直接照抄的骨架，生产环境要按你的代理、框架和鉴权链路调整。
- 流式与安全过滤的折中方案是工程建议，不是合规标准。