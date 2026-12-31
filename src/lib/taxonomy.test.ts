// src/lib/taxonomy.test.ts
import { describe, it, expect } from 'vitest';
import taxonomy from './tag-taxonomy.json';
import { CANONICAL_TAGS, TAG_ALIASES, canonicalizeTag, isCanonicalTag, splitTags } from './taxonomy';

describe('标签表自洽性', () => {
  it('每个别名都指向受控标签', () => {
    const canonical = new Set(CANONICAL_TAGS);
    const broken = Object.entries(TAG_ALIASES)
      .filter(([, target]) => !canonical.has(target))
      .map(([alias, target]) => `${alias} -> ${target}`);
    expect(broken).toEqual([]);
  });

  it('受控标签不重复，也没有自指别名', () => {
    expect(new Set(CANONICAL_TAGS).size).toBe(CANONICAL_TAGS.length);
    expect(Object.entries(TAG_ALIASES).filter(([a, b]) => a === b)).toEqual([]);
  });

  it('drop 列表不与受控标签冲突', () => {
    const canonical = new Set(CANONICAL_TAGS);
    expect(taxonomy.drop.filter((tag) => canonical.has(tag))).toEqual([]);
  });
});

describe('canonicalizeTag', () => {
  it('折叠同义写法', () => {
    expect(canonicalizeTag('Agent')).toBe('AI Agent');
    expect(canonicalizeTag('Multi-Agent')).toBe('多 Agent');
    expect(canonicalizeTag('软件架构')).toBe('架构设计');
    expect(canonicalizeTag('实测数据')).toBe('一手实测');
    expect(canonicalizeTag('Speculative Decoding')).toBe('推测解码');
  });

  it('大小写不敏感地命中受控标签', () => {
    expect(canonicalizeTag('claude code')).toBe('Claude Code');
    expect(canonicalizeTag('  llama.cpp ')).toBe('llama.cpp');
  });

  it('未收录的写法原样返回', () => {
    expect(canonicalizeTag('sqlite-vec')).toBe('sqlite-vec');
    expect(canonicalizeTag('   ')).toBe('');
  });
});

describe('splitTags', () => {
  it('受控标签进 tags，其余进 keywords', () => {
    expect(splitTags(['Agent', '架构', 'sqlite-vec', '实测数据'])).toEqual({
      tags: ['AI Agent', '架构设计', '一手实测'],
      keywords: ['sqlite-vec'],
    });
  });

  it('按受控表顺序输出，保证 diff 稳定', () => {
    expect(splitTags(['一手实测', 'Architecture', '架构设计', '工程实践']).tags).toEqual([
      '架构设计',
      '工程实践',
      '一手实测',
    ]);
  });

  it('丢弃泛化词并去重（忽略大小写）', () => {
    expect(splitTags(['干货', 'MCP', 'mcp', 'Model Context Protocol'])).toEqual({
      tags: ['MCP'],
      keywords: [],
    });
  });

  it('关键词上限 8 个', () => {
    const raw = Array.from({ length: 12 }, (_, i) => `kw-${i}`);
    expect(splitTags(raw).keywords).toHaveLength(8);
  });

  it('已是受控标签的输入再拆一次结果不变', () => {
    const once = splitTags(['Agent', 'sqlite-vec']);
    expect(splitTags([...once.tags, ...once.keywords])).toEqual(once);
  });

  it('isCanonicalTag 只认受控表', () => {
    expect(isCanonicalTag('AI Agent')).toBe(true);
    expect(isCanonicalTag('Agent')).toBe(false);
  });
});
