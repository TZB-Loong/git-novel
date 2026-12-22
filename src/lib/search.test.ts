import { describe, expect, it } from 'vitest';
import {
  buildPinyinBlob,
  matchesSearchNote,
  matchesSearchTag,
  toPinyinSearchKeys,
} from './search';

describe('toPinyinSearchKeys', () => {
  it('returns empty strings for blank input', () => {
    expect(toPinyinSearchKeys('   ')).toEqual({ full: '', initials: '' });
  });

  it('extracts tone-less pinyin and initials for Chinese text', () => {
    expect(toPinyinSearchKeys('架构设计')).toEqual({
      full: 'jia gou she ji',
      initials: 'jgsj',
    });
    expect(toPinyinSearchKeys('一手实测')).toEqual({
      full: 'yi shou shi ce',
      initials: 'yssc',
    });
  });

  it('handles ASCII words and mixed Chinese/English input', () => {
    expect(toPinyinSearchKeys('Apple Silicon')).toEqual({
      full: 'apple silicon',
      initials: 'as',
    });
    const mixed = toPinyinSearchKeys('AI Agent 架构设计');
    expect(mixed.full).toContain('ai');
    expect(mixed.full).toContain('agent');
    expect(mixed.full).toContain('jia gou she ji');
    expect(mixed.initials).toBe('aajgsj');
  });

  it('ignores standalone punctuation tokens', () => {
    expect(toPinyinSearchKeys('· / —')).toEqual({ full: '', initials: '' });
  });
});

describe('buildPinyinBlob', () => {
  it('includes spaced full pinyin, compact pinyin, and initials', () => {
    const blob = buildPinyinBlob('架构设计');
    expect(blob).toContain('jia gou she ji');
    expect(blob).toContain('jiagousheji');
    expect(blob).toContain('jgsj');
  });
});

describe('matchesSearchNote', () => {
  const sample = {
    title: '同一台 M4 Pro 跑 Qwen4-35B：Strata 输给 llama.cpp',
    tags: ['Apple Silicon', '本地推理', '一手实测'],
    excerpt: 'Prefill 读题慢了 2.8 倍',
    py: buildPinyinBlob('同一台 M4 Pro 跑 Qwen4-35B Apple Silicon 本地推理 一手实测'),
  };

  it('matches empty query', () => {
    expect(matchesSearchNote(sample, '')).toBe(true);
    expect(matchesSearchNote(sample, '   ')).toBe(true);
  });

  it('matches Chinese text, English text, and multi-token queries', () => {
    expect(matchesSearchNote(sample, '读题')).toBe(true);
    expect(matchesSearchNote(sample, 'm4 llama')).toBe(true);
    expect(matchesSearchNote(sample, 'apple 2.8')).toBe(true);
  });

  it('matches pinyin initials and compact full pinyin', () => {
    expect(matchesSearchNote(sample, 'yssc')).toBe(true);
    expect(matchesSearchNote(sample, 'bendituili')).toBe(true);
  });

  it('rejects queries when any token misses', () => {
    expect(matchesSearchNote(sample, 'm4 vulkan')).toBe(false);
  });
});

describe('matchesSearchTag', () => {
  const tag = { name: '架构设计', py: buildPinyinBlob('架构设计') };

  it('matches empty, native, and pinyin tag queries', () => {
    expect(matchesSearchTag(tag, '')).toBe(true);
    expect(matchesSearchTag(tag, '架构')).toBe(true);
    expect(matchesSearchTag(tag, 'jgsj')).toBe(true);
    expect(matchesSearchTag(tag, 'jiagou')).toBe(true);
    expect(matchesSearchTag(tag, 'vulkan')).toBe(false);
  });
});
