import { describe, it, expect } from 'vitest';
import { excerptFromBody } from './excerpt';

describe('excerptFromBody', () => {
  it('returns empty string for empty body', () => {
    expect(excerptFromBody('')).toBe('');
  });

  it('strips markdown links, images, headings, code fences and formatting', () => {
    const body = [
      '# Heading',
      '> **核心导读**：这是一段[链接](https://example.com)说明。',
      '![封面](./cover.svg)',
      '```ts',
      'const hidden = true;',
      '```',
      '正文继续。',
    ].join('\n\n');
    expect(excerptFromBody(body)).toBe('核心导读：这是一段链接说明。 正文继续。');
  });

  it('collapses whitespace and keeps short text intact', () => {
    expect(excerptFromBody('  第一段\n\n  第二段  ')).toBe('第一段 第二段');
  });

  it('truncates long text with an ellipsis', () => {
    const result = excerptFromBody('字'.repeat(200), 20);
    expect(result).toBe(`${'字'.repeat(20)}…`);
  });
});
