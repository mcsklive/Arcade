/* Christmas Office Arcade 2026 — light/dark switch.
   Light stays off by default; the choice is remembered in localStorage and applied
   before first paint by the inline snippet in arcade.html, so there is no flash.
   The pixel work lives in arcade-theme.css; this file only flips one attribute and
   keeps the button's label in sync. */
(() => {
  'use strict';
  const KEY = 'arcade-theme';
  const root = document.documentElement;

  const mediaLight = () => matchMedia('(prefers-color-scheme: light)').matches;

  function stored() {
    try {
      const value = localStorage.getItem(KEY);
      return value === 'light' || value === 'dark' ? value : null;
    } catch {
      return null; // private mode / blocked storage: fall back to the default
    }
  }

  function apply(theme, persist) {
    root.dataset.theme = theme;
    root.style.colorScheme = theme === 'light' ? 'light' : 'dark';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'light' ? '#f6f4ef' : '#141415');
    const button = document.getElementById('themeToggle');
    if (button) {
      const nextLight = theme !== 'light';
      button.setAttribute('aria-pressed', String(theme === 'light'));
      button.setAttribute('aria-label', nextLight ? 'เปิดโหมดสว่าง' : 'กลับไปโหมดมืด');
      button.setAttribute('title', nextLight ? 'โหมดสว่าง' : 'โหมดมืด');
      const artwork = window.arcadeIcons?.svg(nextLight ? 'sun' : 'moon', 18);
      if (artwork && button.dataset.iconDone !== (nextLight ? 'sun' : 'moon')) {
        button.innerHTML = artwork;
        button.dataset.iconDone = nextLight ? 'sun' : 'moon';
      }
    }
    if (persist) {
      try {
        localStorage.setItem(KEY, theme);
      } catch {
        /* nothing to do: the theme still applies for this page view */
      }
    }
  }

  function boot() {
    // First visit follows the OS; from then on the visitor's own choice wins.
    apply(stored() || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'), false);
    document.getElementById('themeToggle')?.addEventListener('click', () => {
      apply(root.dataset.theme === 'light' ? 'dark' : 'light', true);
    });
    // Only follow the OS while the visitor has not chosen a side.
    mediaLight();
    matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', () => {
      if (!stored()) apply('dark', false);
    });
  }

  window.arcadeTheme = Object.freeze({ apply: (t) => apply(t, true), get: () => root.dataset.theme });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
