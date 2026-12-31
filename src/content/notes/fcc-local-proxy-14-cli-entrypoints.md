---
title: 14 个入口、20 家供应商、一个 8082 端口：本机 CLI 代理家族的实测解剖
pubDate: 2026-12-23
cover: notes/fcc-local-proxy-14-cli-entrypoints/cover.svg
tags: [Coding Agent, 工程实践, 一手实测]
keywords: [本地代理, CLI, 协议转换, 流式续接, 环境变量]
draft: false
---

> **核心导读**：本机 PATH 里躺着 14 个以同一前缀开头的命令：10 个是给不同 AI 编码终端用的启动器，4 个是运行时组件（代理服务、桌面入口、诊断、升级）。它们全部指向同一个本地端口 `127.0.0.1:8082`，背后挂着 20 家上游供应商。这套东西的价值不在于"免费"或"多模型"这种标签，而在于它选择了一条和桌面配置管理台完全不同的接管路径——**用环境变量劫持子进程，而不碰客户端配置文件**。这篇是把它拆开之后的账：14 个入口各干什么、一次请求经过哪四段、协议转换里哪五个字段会静默消失、以及启动时那套五态探测 + 30 秒窗口 + 进程间锁到底在防什么。

前一篇写的是 [Magpie 那套协同底座](/notes/local-agent-collab-magpie-hub-practice/)，那一层解决的是"多个 Agent 怎么共享工具、技能和记忆"。这一篇讲的是更下面一层的东西：**终端里的那些 CLI，是怎么被统一接到一个本地端口上的**。

这一层在站内此前只有 [Codex 推理中断排查](/notes/codex-thinking-interrupt/) 那一次故障记录侧面提到过，当时线上结论是"转换层在 98% 的请求上返回 HTTP 200，但把 `reasoning_content` 静默丢了"。现在把它补全。

---

## 一、14 个入口的命令账

先说安装形态。这套东西是 Python 包，通过 `uv tool` 装成隔离环境：

```bash
# 包信息
$ uv tool list | grep -i free
free-claude-code v6.16.15

# 解释器版本（隔离环境自己的，不动系统 Python）
$ ls ~/.local/share/uv/tools/<pkg>/lib/
python3.14

# 入口点声明：13 个 console_scripts + 1 个 gui_scripts
$ cat ~/.local/share/uv/tools/<pkg>/lib/python3.14/site-packages/free_claude_code-6.16.15.dist-info/entry_points.txt
[console_scripts]
_fcc-update-check = free_claude_code.updater.check:main
fcc-aider = free_claude_code.cli.launchers.aider:launch
fcc-claude = free_claude_code.cli.launchers.claude:launch
fcc-cline = free_claude_code.cli.launchers.cline:launch
fcc-codex = free_claude_code.cli.launchers.codex:launch
fcc-doctor = free_claude_code.cli.entrypoints:doctor
fcc-dsh = free_claude_code.cli.launchers.dsh:launch
fcc-grok = free_claude_code.cli.launchers.grok:launch
fcc-hermes = free_claude_code.cli.launchers.hermes:launch
fcc-muse = free_claude_code.cli.launchers.muse:launch
fcc-opencode = free_claude_code.cli.launchers.opencode:launch
fcc-pi = free_claude_code.cli.launchers.pi:launch
fcc-server = free_claude_code.cli.entrypoints:serve

[gui_scripts]
fcc-desktop = free_claude_code.cli.desktop_entrypoint:launch
```

14 个入口的分工可以立刻切干净：

| 类别 | 入口 | 干什么 | 会不会碰模型调用 |
|---|---|---|---|
| harness 启动器（10） | `claude` `codex` `aider` `cline` `opencode` `grok` `hermes` `muse` `pi` `dsh` | 探测端口 → 必要时拉服务 → 注入环境变量 → exec 原生二进制 | 不直接调，只转发 |
| 代理服务（1） | `fcc-server` | 起 8082，跑协议适配与上游转发 | 全部模型流量 |
| GUI（1） | `fcc-desktop` | 桌面壳入口，只走 `gui_scripts` | 否 |
| 运维（2） | `fcc-doctor` `fcc-update` | 导出诊断、断集成、版本升级 | 否 |
| 私有（1） | `_fcc-update-check` | 下划线开头，升级检查钩子 | 否 |

![14 个命令入口的分工账本](./_fcc-local-proxy-14-cli-entrypoints/01-entrypoint-ledger.svg)

注意 `fcc-dsh` 这个入口的存在：它把本机另一个 Agent 运行时也纳进来了，说明这套代理的定位不是"给某一家客户端做中转"，而是"给所有认 `BASE_URL` + `AUTH_TOKEN` 这套约定的客户端做统一出口"。

用一条命令可以自己核对分布：

```bash
# 数一下真正会转发流量的入口有几个
ls ~/.local/share/uv/tools/<pkg>/lib/python3.14/site-packages/free_claude_code/cli/launchers/*.py \
  | xargs -n1 basename | grep -vE '^(__init__|common|runner|catalog_http|.*_config|pi_extension\.ts)$' | wc -l
# → 10
```

---

## 二、接管方式的三种流派

"用一个本地端口给多个客户端做代理"这件事，业界有三条路，各自的泄漏面完全不同：

| 流派 | 做法 | 优点 | 泄漏面 |
|---|---|---|---|
| **环境变量注入** | 启动子进程时塞 `*_BASE_URL` / `*_AUTH_TOKEN` | 不落盘、进程级、客户端零感知、换终端不用改配置 | 只在它自己的启动器下生效，绕开启动器直接跑二进制就失效 |
| **配置文件改写** | 改客户端 settings / config 文件 | 落盘可见、可回滚、GUI 好操作 | 多客户端要各改一遍；客户端升级覆盖配置时会被冲掉 |
| **全局 HTTP 代理** | 设 `HTTP_PROXY` / `HTTPS_PROXY` | 最透明，任何程序都拦得住 | 把 TLS、重定向、无关请求全抓了，噪音最大 |

本机这套走的是第一条。`fcc-claude` 的实现短得可以贴完：

```python
# free_claude_code/cli/launchers/claude.py
def _configure(ctx: LaunchContext, args: list[str], _files: LaunchResources) -> PreparedLaunch:
    return PreparedLaunch(
        [ctx.binary_path, *args],
        build_claude_proxy_env(
            proxy_root_url=ctx.proxy_root_url,
            auth_token=ctx.auth_token,
            base_env=ctx.base_env,
        ),
    )

SPEC = HarnessSpec(
    binary_name=CLAUDE_BINARY_NAME,
    display_name="Claude Code",
    install_hint="Install Claude Code with: npm install -g @anthropic-ai/claude-code",
    configure=_configure,
)
```

全部内容就是：拿到原生二进制的绝对路径，把代理 URL 和 token 拼进环境字典，然后交给公共的 `launch_harness`。`~/.claude/settings.json` 一个字都不用动。

验证这一点最直接的办法是比对两条路径的行为：

```bash
# 走启动器：会先起服务，再注入环境
fcc-claude --version

# 绕过启动器：官方二进制自己跑，此时环境里没有 BASE_URL
command -v claude && claude --version

# 看注入到底注了什么（启动器会打印或可从 admin 面板核对）
curl -s http://127.0.0.1:8082/admin/api/config | jq '.providers | keys'
```

![一次请求的完整路径：Env 注入 → 本地端口 → 协议适配 → 上游](./_fcc-local-proxy-14-cli-entrypoints/02-request-path.svg)

---

## 三、20 家上游：目录就是清单

供应商后端按目录划分，一家一个包。数一下：

```bash
P=~/.local/share/uv/tools/<pkg>/lib/python3.14/site-packages/free_claude_code
ls -d $P/providers/*/ | grep -vE '__pycache__|runtime' | wc -l
# → 20

ls -d $P/providers/*/ | xargs -n1 basename | tr '\n' ' '
# alibaba_cloud anthropic anthropic_messages cloudflare deepseek gemini
# github_copilot google_openai groq kilo lmstudio mistral nvidia_nim
# open_router openai_api openai_chat openai_codex openai_responses opencode vertex
```

拆开看这一堆名字，能看出它的组织逻辑不是"按厂商"，而是**按协议形态**：

- `anthropic_messages`、`openai_chat`、`openai_responses`、`openai_codex` —— 这是四种请求体形状
- `anthropic`、`openai_api`、`gemini`、`deepseek`、`groq`、`mistral`、`open_router`、`nvidia_nim`、`kilo`、`alibaba_cloud` —— 这些是走标准形状的厂商
- `lmstudio`、`llamacpp`（在 `providers` 顶层单列）、`opencode` —— 本地推理服务
- `github_copilot`、`vertex`、`cloudflare`、`google_openai` —— 有额外鉴权或网关包装的
- `admission*.py`、`failure_policy.py`、`request_recovery.py`、`continuation.py` —— 不是供应商，是准入与恢复策略

这个分层解释了一件容易误解的事：**"支持 20 家"不等于"有 20 套适配代码"**。真正需要独立实现的只有四种请求体形状 + 少数几个特殊鉴权，其余全是配置。

---

## 四、协议转换：五个字段会静默消失

这是整篇文章里最值得逐条记住的部分。一层协议转换只要成功返回 200，客户端就会认为一切正常；但语义层面的损失可能已经发生。本机这套为此专门写了几个模块，从文件名就能读出它踩过哪些坑：

| 模块 | 行数 | 在解决什么 |
|---|---|---|
| `core/continuation_overlap.py` | 335 | 客户端重发全文时，识别与已投递内容重叠的前缀，只投增量 |
| `providers/reasoning_compatibility.py` | 199 | 按模型能力位协商 reasoning 的开关与降级 |
| `core/tool_schema_patterns.py` | 168 | 上游不接受的工具 schema 形态就地改写 |
| `core/stream_recovery.py` | 27 个核心模块之一 | 流式中断后的断点续接 |
| `core/token_estimation.py` | — | 上游 usage 口径不一致时本地估算补位 |

五个流失点，按危险程度排：

![协议转换的五个字段流失点](./_fcc-local-proxy-14-cli-entrypoints/03-protocol-loss-map.svg)

**第一，reasoning / thinking 字段。** 这是最容易丢、后果最像"模型变笨"的一项。Messages API 有思考块，Chat Completions 没有对应的顶层概念，很多上游只把它塞在 delta 里的非标准字段。转换层如果按标准字段名筛选，它就直接没了。表现为：不报错、能出结果，但推理过程消失，长任务的中途自我修正也没了。

**第二，工具调用 schema。** 客户端发的是严格 JSON Schema，部分上游只吃简化形态（比如不认嵌套 `$ref`、不认 `anyOf`）。改写必须不留语义缺口，否则模型收到的工具定义和客户端以为的不一样，参数被截断时也不会报错。

**第三，流式增量边界。** 分块大小由上游决定，客户端的解析器却按自己的期望切事件。中间补一层转发，最常见的事故是句子被切成两半，或者最后一个 chunk 丢了。

**第四，重放前缀重复。** 客户端在长任务里会重发完整对话历史，上游可能已经吐过其中一部分。不识别重叠就会重复一整段。`continuation_overlap.py` 那 335 行就是在做这件事——它要维护"已投递到了哪一部分"的状态，还要处理多段文本、多个 part 的边界。

**第五，token 计量口径。** 各家对 `usage.total_tokens` 的算法不一致，代理若不本地估算一遍，账单和实际永远对不上。

验收不能只看状态码，看这四件事：

```bash
# 先把一次流式响应的原始字节落盘，后面三项复用同一份
curl -N -s http://127.0.0.1:8082/v1/messages \
  -H 'content-type: application/json' \
  -H 'anthropic-version: 2023-06-01' \
  -d '{"model":"<模型名>","max_tokens":64,"stream":true,
       "messages":[{"role":"user","content":"用一句话说明什么是 SSE"}]}' \
  -o /tmp/stream.txt

# ① SSE 事件类型序列是否完整
grep -E '^event:' /tmp/stream.txt | sort | uniq -c
# 期望至少看到 message_start / content_block_start / content_block_delta / message_stop

# ② reasoning 字段是否非空（被静默丢弃时这里输出 0 行）
grep -o '"reasoning_content":"[^"]*"' /tmp/stream.txt | head -c 200
grep -c 'thinking' /tmp/stream.txt

# ③ 工具参数是否完整回显：发一个必须带三个参数的假工具，
#    看返回的 arguments 里 lat / lon / radius 三个键是否都在
grep -o '"arguments":{[^}]*}' /tmp/stream.txt | tail -1

# ④ usage 与本地估算的偏差（偏差超过 15% 就查）
grep -o '"usage":{[^}]*}' /tmp/stream.txt | tail -1
```

这四条凑齐才算"能用"。只满足第一条，那叫"没报错"。

---

## 五、启动：五态探测、30 秒窗口、一把锁

每个 `fcc-*` 启动器在执行前都要回答一个问题：8082 上现在到底有没有人，是活人还是正在加载的人。公共启动逻辑里写死了三个数：

```python
# free_claude_code/cli/launchers/common.py（节选）
PROXY_PREFLIGHT_PATH = "/health"
PROXY_PREFLIGHT_TIMEOUT_SECONDS = 1.5

SERVER_STARTUP_TIMEOUT_SECONDS = 30.0
SERVER_STARTUP_LOCK_TIMEOUT_SECONDS = 30.0
SERVER_STARTUP_POLL_SECONDS = 0.25

class ProxyState(StrEnum):
    HEALTHY = "healthy"                  # /health 正常
    HTTP_ERROR = "http_error"            # 有 HTTP 服务，但状态不健康
    STARTING = "starting"                # TCP 通了但不回话：还在加载
    UNREACHABLE = "unreachable"          # 没人接
    CONNECTION_CLOSED = "connection_closed"  # 连接被关：可能在重启
    NETWORK_ERROR = "network_error"
```

五态不是为了好看，是为了区分三种完全不同的故障：**"没起"要拉起来，"在起"要等着，"起了但病"要么等要么查**。混成一个"连不上"，用户就只能瞎猜。

`STARTING` 这个状态尤其值得抄：TCP 连得上但 HTTP 不回话，这说明进程在了、端口绑了、应用层还没就绪。实战里这最常见——本地推理后端在加载模型权重，或者上游首次鉴权在走网络。

![启动状态机：五态探测 + 30 秒窗口 + 一把进程间锁](./_fcc-local-proxy-14-cli-entrypoints/04-startup-state-machine.svg)

时间预算摊开是这样的：

| 参数 | 值 | 用途 |
|---|---|---|
| `PROXY_PREFLIGHT_TIMEOUT` | 1.5 s | 单次健康探测，短到不拖慢交互启动 |
| `SERVER_STARTUP_LOCK_TIMEOUT` | 30.0 s | 抢进程间锁的上限，防止两个启动器同时起服务 |
| `SERVER_STARTUP_TIMEOUT` | 30.0 s | 等服务就绪的总窗口 |
| `SERVER_STARTUP_POLL` | 0.25 s | 轮询间隔，一秒钟四拍 |
| 默认端口 | 8082 | `settings.port`，可用 `PORT` 环境变量覆盖 |

两个启动器同时敲命令是常态（一个在 IDE 里，一个在终端里）。没有锁就会起两个服务抢同一个端口，第二个失败，第一个半死。这套的处理是：抢 `InterprocessFileLock`，抢到的负责起，没抢到的按 `STARTING` 轮询等。

失败分支怎么写才是工程内容而不是提醒：

```bash
# 端口被占，且 /health 不是本程序
lsof -nP -iTCP:8082 -sTCP:LISTEN

# 起了但一直不就绪：看日志尾部
ls -t ~/.local/state/<pkg>/logs/*.log 2>/dev/null | head -1 | xargs tail -50

# 僵尸进程残留：注册表里有 PID，按树杀
fcc-doctor            # 先导诊断
fcc-doctor --disconnect-integrations   # 摘掉已识别的编辑器集成再卸载
```

`fcc-doctor` 的两个开关值得注意：默认只导出诊断信息（不改变任何东西），带 `--disconnect-integrations` 才会动手摘除编辑器集成。把"只读诊断"和"破坏性操作"分成两个开关，是个该抄的习惯。

---

## 六、这套东西的边界

三条硬边界，都是实测出来的：

**第一，它不是网关，是代理。** 没有跨会话的路由策略、没有成本统计、没有技能与记忆。想要那些，得在它上面再叠一层控制平面——那就是前一篇写的那套东西。两者职责不重叠，也**不要串起来用**：`Agent → 代理A → 代理B → 上游` 这种双层转发的代价是排查成本翻倍，出问题时你无法从现象反推是哪一层丢的字段。

**第二，环境变量注入只对它自己的启动器生效。** 直接用官方二进制、或者从 IDE 插件里点启动，都可能绕过它。这时候表现是"配置明明对，但它就是走了官方直连"。

**第三，协议转换的代价不可消除，只能显式化。** 那五个字段的流失不是 bug，是跨协议映射的固有成本。能做的只有：把流失点写进模块名（这套做到了）、把验收判据写死（四条）、以及不要在一条链路上叠两层转换。

---

## 七、落地顺序

如果本机从零开始搭这一层：

1. **先只接一家客户端、一家上游。** 用一个启动器 + 一个 provider，把四段路径跑通，确认 SSE 事件序列完整。
2. **补上四条验收判据。** 在跑通之后立刻建，不要等出事再建——那五个字段的流失全部是静默的，没有判据你根本发现不了。
3. **再扩客户端。** 每加一个启动器，只需要确认它的 `build_*_proxy_env` 注入了正确的变量名；协议适配层不用动。
4. **最后再考虑叠控制平面。** 只有在"多 Agent 共享工具/技能/记忆"成为真实痛点时才需要，而且要保证本地只有一层代理出口。

一句话总结这一层的定位：**它把"换哪家模型"从一件要改配置、要重装、要担心被覆盖的事，变成了一件改环境变量、退出即失效的事。** 代价是你得自己盯住那五个会静默消失的字段。
