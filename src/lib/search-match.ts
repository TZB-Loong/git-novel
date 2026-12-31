// src/lib/search-match.ts — zero-dependency browser-safe search matchers
export interface MatchableNote {
  title: string;
  tags: string[];
  keywords?: string[];
  excerpt: string;
  py: string;
}

export interface MatchableTag {
  name: string;
  py: string;
}

/**
 * Match a search query against title, tags, excerpt, and precomputed pinyin.
 * Every whitespace-separated token must match at least one field.
 */
export function matchesSearchNote(item: MatchableNote, rawQuery: string): boolean {
  const tokens = rawQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;

  const haystack = [
    item.title.toLowerCase(),
    item.tags.join(' ').toLowerCase(),
    (item.keywords ?? []).join(' ').toLowerCase(),
    item.excerpt.toLowerCase(),
    item.py.toLowerCase(),
  ].join(' ');

  return tokens.every((token) => haystack.includes(token));
}

/**
 * Match a search query against a tag name and its precomputed pinyin.
 */
export function matchesSearchTag(item: MatchableTag, rawQuery: string): boolean {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return true;
  return item.name.toLowerCase().includes(query) || item.py.toLowerCase().includes(query);
}
