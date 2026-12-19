// src/lib/reading.ts
/**
 * Estimate reading time from raw markdown. Chinese text is counted at
 * ~400 characters per minute and Latin text at ~220 words per minute;
 * fenced code and image syntax are excluded because they are skimmed
 * rather than read.
 */
export function estimateReadingMinutes(body: string): number {
  const text = body
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');

  const cjk = (text.match(/[\u3400-\u9fff]/g) ?? []).length;
  const latinWords = (
    text.replace(/[\u3400-\u9fff]/g, ' ').match(/[A-Za-z0-9]+/g) ?? []
  ).length;

  return Math.max(1, Math.ceil(cjk / 400 + latinWords / 220));
}
