// src/lib/reading.test.ts
import { describe, it, expect } from 'vitest';
import { estimateReadingMinutes } from './reading';

describe('estimateReadingMinutes', () => {
  it('returns at least one minute for empty content', () => {
    expect(estimateReadingMinutes('')).toBe(1);
  });

  it('estimates Chinese prose at roughly 400 characters per minute', () => {
    expect(estimateReadingMinutes('字'.repeat(800))).toBe(2);
    expect(estimateReadingMinutes('字'.repeat(1200))).toBe(3);
  });

  it('estimates Latin prose at roughly 220 words per minute', () => {
    expect(estimateReadingMinutes('word '.repeat(440))).toBe(2);
  });

  it('ignores fenced code blocks', () => {
    const body = `正文${'字'.repeat(398)}\n\n\`\`\`js\n${'x'.repeat(5000)}\n\`\`\`\n`;
    expect(estimateReadingMinutes(body)).toBe(1);
  });

  it('ignores image markdown', () => {
    const body = `字${'字'.repeat(399)}\n![一张很长的说明](${'x'.repeat(500)})\n`;
    expect(estimateReadingMinutes(body)).toBe(1);
  });
});
