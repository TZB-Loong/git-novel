// src/components/TagCombobox.tsx — searchable pinyin tag combobox for 310+ tags
import { useEffect, useMemo, useRef, useState } from 'react';
import { matchesSearchTag } from '../lib/search-match';
import type { SearchTagItem } from '../lib/search';

interface Props {
  tags: SearchTagItem[];
}

export default function TagCombobox({ tags }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeTag, setActiveTag] = useState('all');
  const [highlightIdx, setHighlightIdx] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const syncFromEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ tag?: string }>).detail;
      if (detail && typeof detail.tag === 'string') {
        setActiveTag(detail.tag);
      }
    };
    const params = new URLSearchParams(window.location.search);
    setActiveTag(params.get('tag') || 'all');

    window.addEventListener('archive-tag-sync', syncFromEvent);
    return () => window.removeEventListener('archive-tag-sync', syncFromEvent);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onEsc, true);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 10);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onEsc, true);
      window.clearTimeout(timer);
    };
  }, [open]);

  const filtered = useMemo(() => {
    return tags.filter((tag) => matchesSearchTag(tag, query));
  }, [tags, query]);

  useEffect(() => {
    setHighlightIdx(0);
  }, [query, open]);

  const selectTag = (nextTag: string) => {
    setActiveTag(nextTag);
    setOpen(false);
    setQuery('');
    window.dispatchEvent(new CustomEvent('archive-select-tag', { detail: { tag: nextTag } }));
  };

  const onInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filtered.length > 0) setHighlightIdx((i) => (i + 1) % filtered.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filtered.length > 0) setHighlightIdx((i) => (i - 1 + filtered.length) % filtered.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filtered[highlightIdx]) selectTag(filtered[highlightIdx].name);
    }
  };

  return (
    <div className="tag-combobox" ref={wrapRef}>
      <button
        type="button"
        className={`chip tag-combobox-trigger${activeTag !== 'all' ? ' is-accent-outline' : ''}`}
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => setOpen((prev) => !prev)}
      >
        <span>{activeTag === 'all' ? `全部 ${tags.length} 标签` : `#${activeTag}`}</span>
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {open && (
        <div className="tag-popover" role="dialog" aria-label="按标签或拼音筛选">
          <input
            ref={inputRef}
            type="search"
            className="tag-popover-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onInputKeyDown}
            placeholder="搜标签或拼音（jgsj / yssc / as）…"
            autoComplete="off"
          />
          <div className="tag-popover-list" role="listbox">
            {!query.trim() && (
              <button
                type="button"
                role="option"
                aria-selected={activeTag === 'all'}
                className={`tag-popover-item${activeTag === 'all' ? ' is-active' : ''}`}
                onClick={() => selectTag('all')}
              >
                <span>全部主题</span>
                <span className="tag-popover-count">重置</span>
              </button>
            )}
            {filtered.map((tag, i) => (
              <button
                key={tag.name}
                type="button"
                role="option"
                aria-selected={activeTag === tag.name}
                className={`tag-popover-item${activeTag === tag.name ? ' is-active' : ''}${
                  i === highlightIdx ? ' is-hover' : ''
                }`}
                onMouseEnter={() => setHighlightIdx(i)}
                onClick={() => selectTag(tag.name)}
              >
                <span>#{tag.name}</span>
                <span className="tag-popover-count">{tag.count}</span>
              </button>
            ))}
            {filtered.length === 0 && (
              <p className="tag-popover-empty">没有匹配标签</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
