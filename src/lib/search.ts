// src/lib/search.ts — build-time pinyin search key generator
import { pinyin } from 'pinyin-pro';
export { matchesSearchNote, matchesSearchTag } from './search-match';

export interface PinyinKeys {
  full: string;
  initials: string;
}

export interface SearchNoteItem {
  id: string;
  title: string;
  date: string;
  md: string;
  year: number;
  mins: number;
  tags: string[];
  /** 自由关键词（非受控标签），只参与搜索匹配，不参与标签统计。 */
  keywords?: string[];
  excerpt: string;
  cover: string;
  py: string;
}

export interface SearchTagItem {
  name: string;
  count: number;
  py: string;
}

export interface SearchIndexPayload {
  notes: SearchNoteItem[];
  tags: SearchTagItem[];
}

const CJK_CHAR_RE = /[\u4e00-\u9fff]/;
const ASCII_TOKEN_RE = /^[a-z0-9]+$/i;

/**
 * Convert mixed Chinese + ASCII text into normalized tone-less full pinyin
 * and compact initials so users can match `jgsj` -> `架构设计`,
 * `yssc` -> `一手实测`, or `as` -> `Apple Silicon`.
 */
export function toPinyinSearchKeys(input: string): PinyinKeys {
  const normalized = input.trim();
  if (!normalized) {
    return { full: '', initials: '' };
  }

  const syllables = pinyin(normalized, {
    toneType: 'none',
    type: 'array',
    nonZh: 'consecutive',
  });

  const fullParts: string[] = [];
  const initialParts: string[] = [];

  for (const part of syllables) {
    const cleaned = part.toLowerCase().trim();
    if (!cleaned) continue;

    if (CJK_CHAR_RE.test(part) || ASCII_TOKEN_RE.test(cleaned)) {
      fullParts.push(cleaned);
      initialParts.push(cleaned[0]);
      continue;
    }

    const words = cleaned.match(/[a-z0-9]+/g);
    if (!words) continue;
    for (const word of words) {
      fullParts.push(word);
      initialParts.push(word[0]);
    }
  }

  return {
    full: fullParts.join(' '),
    initials: initialParts.join(''),
  };
}

/**
 * Build a single lowercase search string combining full pinyin and initials
 * (plus a space-stripped full pinyin form for continuous typing).
 */
export function buildPinyinBlob(text: string): string {
  const { full, initials } = toPinyinSearchKeys(text);
  const compact = full.replace(/\s+/g, '');
  return [full, compact, initials].filter(Boolean).join(' ');
}
