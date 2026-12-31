// src/pages/search-index.json.ts — build-time static search & tag index
import { getCollection } from 'astro:content';
import { getImage } from 'astro:assets';
import { collectTagCounts } from '../lib/archive';
import { sortByDateDesc } from '../lib/date';
import { excerptFromBody } from '../lib/excerpt';
import { estimateReadingMinutes } from '../lib/reading';
import { buildPinyinBlob, type SearchIndexPayload, type SearchNoteItem, type SearchTagItem } from '../lib/search';

const coverModules = import.meta.glob<{ default: import('astro/assets').ImageMetadata }>(
  '/src/assets/**/*.{svg,png,jpg,jpeg,gif,webp}',
  { eager: true },
);

export async function GET(): Promise<Response> {
  const notes = await getCollection('notes');
  const visible = sortByDateDesc(
    notes.filter((entry) => (!entry.data.draft || import.meta.env.DEV) && Boolean(entry.data.cover)),
  );

  const searchNotes: SearchNoteItem[] = await Promise.all(
    visible.map(async (entry) => {
      const tags = entry.data.tags ?? [];
      const keywords = entry.data.keywords ?? [];
      const body = entry.body ?? '';
      const coverKey = entry.data.cover ? `/src/assets/${entry.data.cover}` : '';
      const mod = coverModules[coverKey]?.default;
      let coverUrl = '';
      if (mod) {
        if (mod.format === 'svg') {
          coverUrl = mod.src;
        } else {
          const optimized = await getImage({ src: mod, width: 480, format: 'webp' });
          coverUrl = optimized.src;
        }
      }

      const month = String(entry.data.pubDate.getUTCMonth() + 1).padStart(2, '0');
      const day = String(entry.data.pubDate.getUTCDate()).padStart(2, '0');
      const year = entry.data.pubDate.getUTCFullYear();

      return {
        id: entry.id,
        title: entry.data.title,
        date: `${year}-${month}-${day}`,
        md: `${month}.${day}`,
        year,
        mins: estimateReadingMinutes(body),
        tags,
        keywords,
        excerpt: excerptFromBody(body, 78),
        cover: coverUrl,
        py: buildPinyinBlob(`${entry.data.title} ${tags.join(' ')} ${keywords.join(' ')}`),
      };
    }),
  );

  const tagCounts = collectTagCounts(visible);
  const searchTags: SearchTagItem[] = tagCounts.map(([name, count]) => ({
    name,
    count,
    py: buildPinyinBlob(name),
  }));

  const payload: SearchIndexPayload = { notes: searchNotes, tags: searchTags };

  return new Response(JSON.stringify(payload), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
