#!/usr/bin/env node
// scripts/split-tags.mjs — 把 notes 的自由标签拆成 tags（受控）+ keywords（自由）
//
// 用法：
//   node scripts/split-tags.mjs           # 预演，只打印统计与样例
//   node scripts/split-tags.mjs --write   # 实际改写 frontmatter
//
// 幂等：重复运行不会改变结果（tags 已是受控标签，keywords 不再参与拆分）。
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const NOTES_DIR = path.join(ROOT, 'src/content/notes');
const taxonomy = JSON.parse(readFileSync(path.join(ROOT, 'src/lib/tag-taxonomy.json'), 'utf8'));

const CANONICAL = taxonomy.canonical;
const CANONICAL_SET = new Set(CANONICAL);
const ALIASES = taxonomy.aliases;
const DROPPED = new Set(taxonomy.drop);
const KEYWORD_LIMIT = 8;
const WRITE = process.argv.includes('--write');

const canonicalize = (raw) => {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (ALIASES[trimmed]) return ALIASES[trimmed];
  const lower = trimmed.toLowerCase();
  if (ALIASES[lower]) return ALIASES[lower];
  const hit = CANONICAL.find((tag) => tag.toLowerCase() === lower);
  return hit ?? trimmed;
};

const split = (rawTags) => {
  const seen = new Set();
  const tags = [];
  const keywords = [];
  for (const raw of rawTags) {
    const tag = canonicalize(raw);
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key) || DROPPED.has(tag)) continue;
    seen.add(key);
    if (CANONICAL_SET.has(tag)) tags.push(tag);
    else keywords.push(tag);
  }
  return {
    tags: CANONICAL.filter((tag) => tags.includes(tag)),
    keywords: keywords.slice(0, KEYWORD_LIMIT),
  };
};

const parseTagsLine = (line) => {
  const m = line.match(/^tags:\s*\[(.*)\]\s*$/);
  if (!m) return null;
  return m[1]
    .split(',')
    .map((part) => part.trim())
    .map((part) => part.replace(/^["']|["']$/g, ''))
    .map((part) => part.replace(/\\"/g, '"'))
    .filter(Boolean);
};

const fmt = (list) => `[${list.map((tag) => (/[,\[\]"]/.test(tag) ? JSON.stringify(tag) : tag)).join(', ')}]`;

const files = readdirSync(NOTES_DIR).filter((f) => f.endsWith('.md'));
let changed = 0;
let tagAssignments = 0;
let keywordAssignments = 0;
let noCanonical = [];
const before = new Map();
const after = new Map();
const bump = (map, key) => map.set(key, (map.get(key) ?? 0) + 1);

for (const file of files) {
  const full = path.join(NOTES_DIR, file);
  const text = readFileSync(full, 'utf8');
  const fmMatch = text.match(/^---\n([\s\S]*?)\n---/);
  if (!fmMatch) continue;
  const fm = fmMatch[1];
  const lines = fm.split('\n');
  const idx = lines.findIndex((line) => line.startsWith('tags:'));
  if (idx === -1) continue;

  const rawTags = parseTagsLine(lines[idx]);
  if (!rawTags) {
    console.warn(`! ${file}: tags 不是单行数组，跳过`);
    continue;
  }
  for (const tag of rawTags) bump(before, canonicalize(tag));

  const { tags, keywords } = split(rawTags);
  if (tags.length === 0) noCanonical.push(file);
  for (const tag of tags) bump(after, tag);
  tagAssignments += tags.length;

  const kwIdx = lines.findIndex((line) => line.startsWith('keywords:'));
  // 已存在的 keywords 要保留（人工补写的），只合并新降级的词
  const existingKeywords = kwIdx === -1 ? [] : parseTagsLine(lines[kwIdx].replace(/^keywords:/, 'tags:')) ?? [];
  const mergedKeywords = [];
  const kwSeen = new Set(tags.map((t) => t.toLowerCase()));
  for (const raw of [...existingKeywords, ...keywords]) {
    const tag = canonicalize(raw);
    if (!tag || DROPPED.has(tag)) continue;
    const key = tag.toLowerCase();
    if (kwSeen.has(key)) continue;
    kwSeen.add(key);
    mergedKeywords.push(tag);
  }
  const finalKeywords = mergedKeywords.slice(0, KEYWORD_LIMIT);
  keywordAssignments += finalKeywords.length;

  const nextTags = `tags: ${fmt(tags)}`;
  const nextKeywords = finalKeywords.length > 0 ? `keywords: ${fmt(finalKeywords)}` : null;

  const out = [...lines];
  out[idx] = nextTags;
  if (nextKeywords) {
    if (kwIdx === -1) out.splice(idx + 1, 0, nextKeywords);
    else out[kwIdx] = nextKeywords;
  } else if (kwIdx !== -1) {
    out.splice(kwIdx, 1);
  }

  const nextFm = out.join('\n');
  if (nextFm === fm) continue;
  changed += 1;
  if (WRITE) {
    writeFileSync(full, text.replace(fm, nextFm), 'utf8');
  }
}

const distinctBefore = before.size;
const distinctAfter = after.size;
const singletonsBefore = [...before.values()].filter((n) => n === 1).length;
const singletonsAfter = [...after.values()].filter((n) => n === 1).length;

console.log(`${WRITE ? '已写入' : '预演'} · 文件 ${files.length} · 变更 ${changed}`);
console.log(`标签种类：${distinctBefore} -> ${distinctAfter}（受控 ${CANONICAL.length}）`);
console.log(`仅出现 1 次的标签：${singletonsBefore} -> ${singletonsAfter}`);
console.log(`标签赋值 ${tagAssignments} · 关键词赋值 ${keywordAssignments}`);
if (noCanonical.length > 0) {
  console.log(`\n没有受控标签的笔记 ${noCanonical.length} 篇（全部标签都降级为关键词）：`);
  for (const f of noCanonical) console.log(`  - ${f}`);
}
console.log('\n新标签计数：');
for (const [tag, count] of [...after.entries()].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${String(count).padStart(3)}  ${tag}`);
}
