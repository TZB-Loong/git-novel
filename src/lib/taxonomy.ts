// src/lib/taxonomy.ts — 受控标签表 + 同义词折叠 + 标签/关键词分层
//
// 站内 frontmatter 的标签是随手写的，82 篇曾累积出 349 个标签、其中 276 个只出现
// 一次。索引页的「N 个标签」因此没有导航价值。这里把自由标签收敛成两层：
//
//   tags     受控主题/实体标签（本文件 CANONICAL_TAGS），用于页签、筛选、卡片
//   keywords 其余自由关键词，只进搜索与文章页，不再计入「标签」统计
//
// TAG_ALIASES 负责把同义写法折到受控标签上（Agent -> AI Agent、架构 -> 架构设计）；
// 未收录的写法不会丢，只是降级为 keywords。
import taxonomy from './tag-taxonomy.json';

export const CANONICAL_TAGS: readonly string[] = taxonomy.canonical;
export const TAG_ALIASES: Record<string, string> = taxonomy.aliases;
const DROPPED_TAGS = new Set<string>(taxonomy.drop);
const CANONICAL_SET = new Set<string>(CANONICAL_TAGS);

const KEYWORD_LIMIT = 8;

/** 折叠同义词并返回规范化后的标签名（不保证是受控标签）。 */
export function canonicalizeTag(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const aliased = TAG_ALIASES[trimmed];
  if (aliased) return aliased;
  const folded = TAG_ALIASES[trimmed.toLowerCase()];
  if (folded) return folded;
  const hit = CANONICAL_TAGS.find((tag) => tag.toLowerCase() === trimmed.toLowerCase());
  return hit ?? trimmed;
}

export function isCanonicalTag(tag: string): boolean {
  return CANONICAL_SET.has(tag);
}

export interface SplitTags {
  /** 受控标签，按受控表顺序输出（同一笔记内顺序稳定，便于 diff）。 */
  tags: string[];
  /** 自由关键词，保持原文顺序，最多 KEYWORD_LIMIT 个。 */
  keywords: string[];
}

/**
 * 把一条笔记的自由标签拆成 tags / keywords。
 * 去重不区分大小写；`drop` 列表里的泛化词直接丢弃。
 */
export function splitTags(rawTags: readonly string[]): SplitTags {
  const seen = new Set<string>();
  const tags: string[] = [];
  const keywords: string[] = [];

  for (const raw of rawTags) {
    const tag = canonicalizeTag(raw);
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key) || DROPPED_TAGS.has(tag)) continue;
    seen.add(key);
    if (CANONICAL_SET.has(tag)) tags.push(tag);
    else keywords.push(tag);
  }

  const ordered = CANONICAL_TAGS.filter((tag) => tags.includes(tag));
  return {
    tags: ordered,
    keywords: keywords.slice(0, KEYWORD_LIMIT),
  };
}
