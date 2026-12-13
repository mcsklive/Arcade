/* Christmas Office Arcade 2026 — light/dark switch.
   Light stays off by default; the choice is remembered in localStorage and applied
   before first paint by the inline snippet in arcade.html, so there is no flash.
   The pixel work lives in arcade-theme.css; this file only flips one attribute and
   keeps the button's label in sync. */
(() => {
  'use strict';
  const KEY = 'arcade-theme';
  // night = the night-sky skin from the reference clip (arcade-night.css); dark and light stay.
  const THEMES = ['light', 'dark', 'night'];
  const root = document.documentElement;
  const metaColor = { light: '#f2efe8', dark: '#171c17', night: '#060419' };

  const mediaLight = () => matchMedia('(prefers-color-scheme: light)').matches;

  function stored() {
    try {
      const value = localStorage.getItem(KEY);
      return THEMES.includes(value) ? value : null;
    } catch {
      return null; // private mode / blocked storage: fall back to the default
    }
  }

  // One button, three themes: light -> dark -> night -> light. The label names the NEXT stop,
  // which is what the aria-label has always promised.
  const NEXT = { light: 'dark', dark: 'night', night: 'light' };
  const NEXT_LABEL = {
    light: 'โหมดสว่าง',
    dark: 'โหมดมืด',
    night: 'โหมดกลางคืน',
  };
  const NEXT_ICON = { light: 'sun', dark: 'moon', night: 'star' };

  function apply(theme, persist) {
    const current = THEMES.includes(theme) ? theme : 'dark';
    const next = NEXT[current];
    root.dataset.theme = current;
    root.style.colorScheme = current === 'light' ? 'light' : 'dark';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', metaColor[current] || metaColor.dark);
    // Every switch in the page (the hero's, for signed-out visitors, and the floating bar's) is
    // marked with [data-theme-cycle] and kept in sync here.
    const label = `เปลี่ยนเป็น${NEXT_LABEL[next]}`;
    const icon = NEXT_ICON[next];
    const artwork = window.arcadeIcons?.svg(icon, 18);
    for (const button of document.querySelectorAll('[data-theme-cycle]')) {
      button.setAttribute('aria-pressed', String(current === 'light'));
      button.setAttribute('aria-label', label);
      button.setAttribute('title', NEXT_LABEL[next]);
      button.dataset.themeState = current;
      if (!artwork) continue;
      if (button.id === 'themeToggle' && button.dataset.iconDone !== icon) {
        button.innerHTML = artwork;
        button.dataset.iconDone = icon;
      } else {
        const slot = button.querySelector('.theme-cta-ico');
        if (slot && slot.dataset.iconDone !== icon) {
          slot.innerHTML = artwork;
          slot.dataset.iconDone = icon;
        }
        const text = button.querySelector('.theme-cta-label');
        if (text) text.textContent = NEXT_LABEL[next];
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

  /** `?theme=night|dark|light` wins once and is remembered, so a link can show the new skin. */
  function fromUrl() {
    try {
      const asked = new URLSearchParams(location.search).get('theme');
      return THEMES.includes(asked) ? asked : null;
    } catch { return null; }
  }

  function boot() {
    const asked = fromUrl();
    if (asked) {
      apply(asked, true);
      // keep the address clean; the choice is already in localStorage
      try {
        const url = new URL(location.href);
        url.searchParams.delete('theme');
        history.replaceState(null, '', url.pathname + url.search + url.hash);
      } catch { /* fine */ }
    }
    // First visit opens on the night sky (the reference clip's look); once the visitor picks a
    // theme with the toggle, their choice wins from then on.
    if (!asked) apply(stored() || 'night', false);
    // delegation: works for the bar's button and for the hero's copy inserted at any time
    document.addEventListener('click', (event) => {
      const button = event.target.closest?.('[data-theme-cycle]');
      if (!button) return;
      event.preventDefault();
      apply(NEXT[root.dataset.theme] || 'dark', true);
    });
    // Only follow the OS while the visitor has not chosen a side.
    mediaLight();
    matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', (event) => {
      if (!stored()) apply(event.matches ? 'light' : 'dark', false);
    });
  }

  window.arcadeTheme = Object.freeze({ apply: (t) => apply(t, true), get: () => root.dataset.theme });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
