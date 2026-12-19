// src/lib/archive.test.ts
import { describe, it, expect } from 'vitest';
import { collectTagCounts, groupByYear } from './archive';

const make = (id: string, date: string, tags: string[] = []) => ({
  id,
  data: { pubDate: new Date(date), tags },
});

describe('groupByYear', () => {
  it('groups entries by UTC publication year, newest year first', () => {
    const entries = [
      make('a', '2025-06-01'),
      make('b', '2026-01-02'),
      make('c', '2024-12-31'),
      make('d', '2026-03-04'),
    ];
    const groups = groupByYear(entries);
    expect(groups.map((g) => g.year)).toEqual([2026, 2025, 2024]);
    expect(groups[0].entries.map((e) => e.id)).toEqual(['b', 'd']);
  });

  it('preserves incoming order inside each year', () => {
    const entries = [
      make('newer', '2026-12-15'),
      make('older', '2026-01-01'),
    ];
    expect(groupByYear(entries)[0].entries.map((e) => e.id)).toEqual([
      'newer',
      'older',
    ]);
  });

  it('does not mutate the input array', () => {
    const entries = [make('a', '2025-01-01'), make('b', '2026-01-01')];
    const copy = entries.map((e) => e.id);
    groupByYear(entries);
    expect(entries.map((e) => e.id)).toEqual(copy);
  });

  it('returns an empty array for no entries', () => {
    expect(groupByYear([])).toEqual([]);
  });
});

describe('collectTagCounts', () => {
  it('counts tags across entries and sorts by count desc', () => {
    const entries = [
      make('a', '2026-01-01', ['AI', 'Agent']),
      make('b', '2026-01-02', ['AI']),
      make('c', '2026-01-03', ['Agent', 'MCP']),
      make('d', '2026-01-04', ['AI']),
    ];
    expect(collectTagCounts(entries)).toEqual([
      ['AI', 3],
      ['Agent', 2],
      ['MCP', 1],
    ]);
  });

  it('breaks count ties in locale order', () => {
    const entries = [make('a', '2026-01-01', ['Beta', 'Alpha'])];
    expect(collectTagCounts(entries).map(([tag]) => tag)).toEqual([
      'Alpha',
      'Beta',
    ]);
  });

  it('ignores empty tag strings', () => {
    const entries = [make('a', '2026-01-01', ['', 'AI'])];
    expect(collectTagCounts(entries)).toEqual([['AI', 1]]);
  });
});
