// src/scripts/site.ts — shared client state (theme, bookmarks, header scroll, spotlight)
const BOOKMARKS_KEY = 'git-novel:bookmarks:v1';
const THEME_KEY = 'theme';

export function getSavedTheme(): 'dark' | 'light' {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Ignore storage failures in restricted browsing modes.
  }
  const current = document.documentElement.dataset.theme;
  return current === 'light' ? 'light' : 'dark';
}

export function setTheme(next: 'dark' | 'light') {
  const root = document.documentElement;
  root.dataset.theme = next;
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {
    // Ignore storage failures.
  }
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) {
    meta.content = next === 'dark' ? '#06090f' : '#f4f5f2';
  }
  document.querySelectorAll<HTMLButtonElement>('[data-theme-toggle]').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(next === 'dark'));
    btn.setAttribute('title', next === 'dark' ? '切换到雾面浅色' : '切换到曜石深色');
  });
  window.dispatchEvent(new Event('themechange'));
}

export function readBookmarks(): Set<string> {
  try {
    const raw = localStorage.getItem(BOOKMARKS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((v): v is string => typeof v === 'string'));
    }
  } catch {
    // Ignore malformed storage.
  }
  return new Set();
}

export function writeBookmarks(ids: Set<string>) {
  try {
    localStorage.setItem(BOOKMARKS_KEY, JSON.stringify([...ids]));
  } catch {
    // Ignore storage failures.
  }
  window.dispatchEvent(new CustomEvent('bookmarkschange', { detail: { count: ids.size } }));
}

export function toggleBookmark(id: string): boolean {
  const ids = readBookmarks();
  let saved = false;
  if (ids.has(id)) {
    ids.delete(id);
  } else {
    ids.add(id);
    saved = true;
  }
  writeBookmarks(ids);
  syncBookmarkUI();
  return saved;
}

export function syncBookmarkUI() {
  const ids = readBookmarks();
  document.querySelectorAll<HTMLElement>('[data-bookmark-btn]').forEach((btn) => {
    const id = btn.dataset.bookmarkBtn ?? '';
    const saved = ids.has(id);
    btn.classList.toggle('is-saved', saved);
    btn.setAttribute('aria-pressed', String(saved));
    btn.setAttribute('title', saved ? '移出稍后再读' : '加入稍后再读');
    const label = btn.querySelector<HTMLElement>('[data-bookmark-label]');
    if (label) label.textContent = saved ? '已收藏' : '稍后再读';
  });
  document.querySelectorAll<HTMLElement>('[data-bookmark-count]').forEach((el) => {
    el.textContent = String(ids.size);
  });
}

function bindSiteShell() {
  const theme = getSavedTheme();
  setTheme(theme);

  document.querySelectorAll<HTMLButtonElement>('[data-theme-toggle]').forEach((btn) => {
    if (btn.dataset.bound === '1') return;
    btn.dataset.bound = '1';
    btn.addEventListener('click', () => {
      const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
      setTheme(next);
    });
  });

  document.querySelectorAll<HTMLElement>('[data-open-cmd]').forEach((el) => {
    if (el.dataset.bound === '1') return;
    el.dataset.bound = '1';
    el.addEventListener('click', () => {
      window.dispatchEvent(new Event('open-command-palette'));
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-bookmark-btn]').forEach((btn) => {
    if (btn.dataset.bound === '1') return;
    btn.dataset.bound = '1';
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const id = btn.dataset.bookmarkBtn;
      if (id) toggleBookmark(id);
    });
  });

  syncBookmarkUI();

  const header = document.querySelector<HTMLElement>('.site-header');
  if (header) {
    header.classList.toggle('is-scrolled', window.scrollY > 12);
  }
}

let globalsBound = false;
function bindGlobalsOnce() {
  if (globalsBound) return;
  globalsBound = true;

  window.addEventListener('toggle-site-theme', () => {
    const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    setTheme(next);
  });

  window.addEventListener(
    'scroll',
    () => {
      const header = document.querySelector<HTMLElement>('.site-header');
      if (header) header.classList.toggle('is-scrolled', window.scrollY > 12);
    },
    { passive: true },
  );

  // Subtle ambient cursor spotlight on fine-pointer devices only
  if (window.matchMedia('(pointer: fine) and (prefers-reduced-motion: no-preference)').matches) {
    let rafId = 0;
    let mx = 0;
    let my = 0;
    window.addEventListener(
      'pointermove',
      (e) => {
        mx = e.clientX;
        my = e.clientY;
        if (!rafId) {
          rafId = window.requestAnimationFrame(() => {
            document.documentElement.style.setProperty('--mx', `${mx}px`);
            document.documentElement.style.setProperty('--my', `${my}px`);
            rafId = 0;
          });
        }
      },
      { passive: true },
    );
  }

  // Global vim-style quick jumps: g+h (home), g+n (notes)
  let lastG = 0;
  window.addEventListener('keydown', (e) => {
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable)
    ) {
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const now = Date.now();
    if (e.key === 'g') {
      lastG = now;
      return;
    }
    if (now - lastG < 700) {
      const base = document.documentElement.dataset.base || '/';
      if (e.key === 'h') {
        lastG = 0;
        const a = document.createElement('a');
        a.href = base;
        document.body.appendChild(a);
        a.click();
        a.remove();
      } else if (e.key === 'n') {
        lastG = 0;
        const a = document.createElement('a');
        a.href = `${base}notes/`;
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
    }
  });

  document.addEventListener('astro:after-swap', () => {
    const theme = getSavedTheme();
    document.documentElement.dataset.theme = theme;
  });
}

bindGlobalsOnce();
document.addEventListener('astro:page-load', bindSiteShell);
if (document.readyState !== 'loading') bindSiteShell();
