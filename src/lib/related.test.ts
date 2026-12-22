import { describe, it, expect } from 'vitest';
import { relatedByTags } from './related';

const make = (id: string, date: string, tags: string[]) => ({
  id,
  data: { pubDate: new Date(date), tags },
});

describe('relatedByTags', () => {
  const entries = [
    make('current', '2026-12-20', ['AI', 'Agent']),
    make('two-shared', '2026-01-01', ['AI', 'Agent']),
    make('one-shared-newer', '2026-12-01', ['AI', 'MCP']),
    make('one-shared-older', '2025-01-01', ['AI']),
    make('none', '2026-12-19', ['Blender']),
  ];

  it('sorts by shared tag count, then by date desc, and excludes current', () => {
    const result = relatedByTags(entries, 'current', 3);
    expect(result.map((e) => e.id)).toEqual([
      'two-shared',
      'one-shared-newer',
      'one-shared-older',
    ]);
  });

  it('respects the limit', () => {
    expect(relatedByTags(entries, 'current', 1).map((e) => e.id)).toEqual(['two-shared']);
  });

  it('returns empty when current is missing', () => {
    expect(relatedByTags(entries, 'missing')).toEqual([]);
  });

  it('returns empty when no entry shares a tag', () => {
    const isolated = [make('a', '2026-01-01', ['X']), make('b', '2026-01-02', ['Y'])];
    expect(relatedByTags(isolated, 'a')).toEqual([]);
  });
});
