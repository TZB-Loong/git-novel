interface TaggedEntry {
  id: string;
  data: {
    pubDate: Date;
    tags?: string[];
  };
}

/**
 * Pick entries that share tags with the current entry. More shared tags
 * wins; ties are broken by newest publication date. Entries without any
 * shared tag are excluded rather than padded with unrelated recents.
 */
export function relatedByTags<T extends TaggedEntry>(
  entries: T[],
  currentId: string,
  limit = 3,
): T[] {
  const current = entries.find((entry) => entry.id === currentId);
  if (!current) return [];

  const currentTags = new Set(current.data.tags ?? []);
  if (currentTags.size === 0) return [];

  return entries
    .filter((entry) => entry.id !== currentId)
    .map((entry) => ({
      entry,
      score: (entry.data.tags ?? []).filter((tag) => currentTags.has(tag)).length,
    }))
    .filter((item) => item.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.entry.data.pubDate.getTime() - a.entry.data.pubDate.getTime(),
    )
    .slice(0, Math.max(0, limit))
    .map((item) => item.entry);
}
