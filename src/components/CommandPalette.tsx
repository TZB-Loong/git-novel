// src/components/CommandPalette.tsx — lightweight ⌘K global search island
import { useEffect, useMemo, useRef, useState } from 'react';
import { matchesSearchNote, matchesSearchTag } from '../lib/search-match';
import type { SearchIndexPayload, SearchNoteItem, SearchTagItem } from '../lib/search';

interface Props {
  baseURL: string;
}

type ResultItem =
  | { kind: 'note'; key: string; note: SearchNoteItem; href: string }
  | { kind: 'tag'; key: string; tag: SearchTagItem; href: string }
  | { kind: 'action'; key: string; label: string; sub: string; run: () => void };

let cachedIndex: SearchIndexPayload | null = null;
let inflightIndex: Promise<SearchIndexPayload> | null = null;

function loadSearchIndex(baseURL: string): Promise<SearchIndexPayload> {
  if (cachedIndex) return Promise.resolve(cachedIndex);
  if (!inflightIndex) {
    const normalized = baseURL.endsWith('/') ? baseURL : `${baseURL}/`;
    inflightIndex = fetch(`${normalized}search-index.json`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<SearchIndexPayload>;
      })
      .then((data) => {
        cachedIndex = data;
        return data;
      })
      .catch((err) => {
        inflightIndex = null;
        throw err;
      });
  }
  return inflightIndex;
}

function softNavigate(href: string) {
  const link = document.createElement('a');
  link.href = href;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export default function CommandPalette({ baseURL }: Props) {
  const normalizedBase = baseURL.endsWith('/') ? baseURL : `${baseURL}/`;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState<SearchIndexPayload | null>(cachedIndex);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const openPalette = () => {
    setOpen(true);
    setQuery('');
    setActiveIdx(0);
    setError(false);
    if (!cachedIndex) {
      setLoading(true);
      loadSearchIndex(normalizedBase)
        .then((data) => {
          setIndex(data);
          setLoading(false);
        })
        .catch(() => {
          setError(true);
          setLoading(false);
        });
    } else if (!index) {
      setIndex(cachedIndex);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (open) setOpen(false);
        else openPalette();
        return;
      }

      if (e.key === '/' && !isEditable && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        openPalette();
        return;
      }

      if (e.key === 'Escape' && open) {
        e.preventDefault();
        setOpen(false);
      }
    };

    const onCustomOpen = () => openPalette();
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('open-command-palette', onCustomOpen);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('open-command-palette', onCustomOpen);
    };
  }, [open, index]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const timer = window.setTimeout(() => inputRef.current?.focus(), 10);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.clearTimeout(timer);
    };
  }, [open]);

  const items = useMemo<ResultItem[]>(() => {
    const trimmed = query.trim();
    const notes = index?.notes ?? [];
    const tags = index?.tags ?? [];

    const matchedNotes: ResultItem[] = notes
      .filter((note) => matchesSearchNote(note, trimmed))
      .slice(0, trimmed ? 12 : 6)
      .map((note) => ({
        kind: 'note',
        key: `note:${note.id}`,
        note,
        href: `${normalizedBase}notes/${note.id}/`,
      }));

    const matchedTags: ResultItem[] = trimmed
      ? tags
          .filter((tag) => matchesSearchTag(tag, trimmed))
          .slice(0, 5)
          .map((tag) => ({
            kind: 'tag',
            key: `tag:${tag.name}`,
            tag,
            href: `${normalizedBase}notes/?tag=${encodeURIComponent(tag.name)}`,
          }))
      : [];

    const actions: ResultItem[] = !trimmed
      ? [
          {
            kind: 'action',
            key: 'act:index',
            label: '打开全部索引',
            sub: `${notes.length || 72} 篇图文笔记 · 支持双视图与标签搜索`,
            run: () => softNavigate(`${normalizedBase}notes/`),
          },
          {
            kind: 'action',
            key: 'act:saved',
            label: '查看收藏（稍后再读）',
            sub: '打开索引页并筛选本地收藏条目',
            run: () => softNavigate(`${normalizedBase}notes/?saved=1`),
          },
          {
            kind: 'action',
            key: 'act:theme',
            label: '切换明暗主题',
            sub: '在曜石暗舱（深色）与雾面托盘（浅色）之间切换',
            run: () => window.dispatchEvent(new Event('toggle-site-theme')),
          },
          {
            kind: 'action',
            key: 'act:home',
            label: '回到首页',
            sub: '返回精选展廊',
            run: () => softNavigate(normalizedBase),
          },
        ]
      : [];

    return [...matchedNotes, ...matchedTags, ...actions];
  }, [index, query, normalizedBase]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query, open]);

  useEffect(() => {
    if (!open) return;
    const activeEl = listRef.current?.querySelector<HTMLElement>(`[data-cmd-idx="${activeIdx}"]`);
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIdx, open]);

  const executeItem = (item: ResultItem | undefined) => {
    if (!item) return;
    setOpen(false);
    if (item.kind === 'action') {
      item.run();
    } else {
      softNavigate(item.href);
    }
  };

  const onInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (items.length > 0) setActiveIdx((i) => (i + 1) % items.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (items.length > 0) setActiveIdx((i) => (i - 1 + items.length) % items.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      executeItem(items[activeIdx]);
    }
  };

  if (!open) return null;

  return (
    <div
      className="cmd-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="全局快速搜索"
      onClick={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      <div className="cmd-dialog">
        <div className="cmd-input-row">
          <svg
            className="cmd-search-icon"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            ref={inputRef}
            type="search"
            className="cmd-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onInputKeyDown}
            placeholder="搜标题、标签或拼音首字母（如 jgsj / yssc / m4 / orca）…"
            autoComplete="off"
            spellCheck={false}
          />
          <button
            type="button"
            className="cmd-esc"
            onClick={() => setOpen(false)}
            aria-label="关闭搜索面板"
          >
            Esc
          </button>
        </div>

        <div className="cmd-results" ref={listRef} role="listbox">
          {loading && <p className="cmd-state">正在加载索引…</p>}
          {error && <p className="cmd-state">索引加载失败，请稍后重试或前往索引页搜索。</p>}
          {!loading && !error && items.length === 0 && (
            <p className="cmd-state">没有匹配的笔记或标签，试试拼音首字母或更短的关键词。</p>
          )}
          {!loading &&
            !error &&
            items.map((item, i) => {
              const selected = i === activeIdx;
              if (item.kind === 'note') {
                return (
                  <button
                    key={item.key}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    data-cmd-idx={i}
                    className={`cmd-item${selected ? ' is-selected' : ''}`}
                    onMouseEnter={() => setActiveIdx(i)}
                    onClick={() => executeItem(item)}
                  >
                    <span className="cmd-item-thumb">
                      {item.note.cover && (
                        <img src={item.note.cover} alt="" loading="lazy" width="64" height="34" />
                      )}
                    </span>
                    <span className="cmd-item-main">
                      <span className="cmd-item-title">{item.note.title}</span>
                      <span className="cmd-item-sub">
                        {item.note.date} · {item.note.mins} min
                        {item.note.tags.length > 0 ? ` · ${item.note.tags.slice(0, 3).join(' / ')}` : ''}
                      </span>
                    </span>
                    <span className="cmd-item-badge">笔记</span>
                  </button>
                );
              }
              if (item.kind === 'tag') {
                return (
                  <button
                    key={item.key}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    data-cmd-idx={i}
                    className={`cmd-item${selected ? ' is-selected' : ''}`}
                    onMouseEnter={() => setActiveIdx(i)}
                    onClick={() => executeItem(item)}
                  >
                    <span className="cmd-item-tag-icon" aria-hidden="true">#</span>
                    <span className="cmd-item-main">
                      <span className="cmd-item-title">{item.tag.name}</span>
                      <span className="cmd-item-sub">按该主题筛选全部笔记 · {item.tag.count} 篇</span>
                    </span>
                    <span className="cmd-item-badge">标签</span>
                  </button>
                );
              }
              return (
                <button
                  key={item.key}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  data-cmd-idx={i}
                  className={`cmd-item${selected ? ' is-selected' : ''}`}
                  onMouseEnter={() => setActiveIdx(i)}
                  onClick={() => executeItem(item)}
                >
                  <span className="cmd-item-tag-icon" aria-hidden="true">↗</span>
                  <span className="cmd-item-main">
                    <span className="cmd-item-title">{item.label}</span>
                    <span className="cmd-item-sub">{item.sub}</span>
                  </span>
                  <span className="cmd-item-badge">操作</span>
                </button>
              );
            })}
        </div>

        <div className="cmd-foot">
          <span>
            <kbd>↑</kbd> <kbd>↓</kbd> 选择 · <kbd>↵</kbd> 打开 · <kbd>Esc</kbd> 关闭
          </span>
          <span>{index ? `${index.notes.length} 篇 · ${index.tags.length} 标签` : '离线拼音索引'}</span>
        </div>
      </div>
    </div>
  );
}
