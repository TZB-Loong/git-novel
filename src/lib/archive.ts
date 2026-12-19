// src/lib/archive.ts
export interface ArchiveEntry {
  id: string;
  data: {
    pubDate: Date;
    tags?: string[];
  };
}

export interface YearGroup<T extends ArchiveEntry> {
  year: number;
  entries: T[];
}

/**
 * Group entries by UTC publication year. Groups are ordered newest year
 * first; entries keep the order they arrived in (callers pass date-sorted
 * collections), so the archive reads like a chronological table of contents.
 */
export function groupByYear<T extends ArchiveEntry>(
  entries: T[],
): YearGroup<T>[] {
  const groups = new Map<number, T[]>();
  for (const entry of entries) {
    const year = entry.data.pubDate.getUTCFullYear();
    const bucket = groups.get(year);
    if (bucket) {
      bucket.push(entry);
    } else {
      groups.set(year, [entry]);
    }
  }
  return [...groups.entries()]
    .sort(([a], [b]) => b - a)
    .map(([year, yearEntries]) => ({ year, entries: yearEntries }));
}

/**
 * Count tags across entries. Returns [tag, count] pairs sorted by count
 * descending, then by locale order for stable display.
 */
export function collectTagCounts<T extends ArchiveEntry>(
  entries: T[],
): Array<[string, number]> {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    for (const tag of entry.data.tags ?? []) {
      if (!tag) continue;
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return [...counts.entries()].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh'),
  );
}
