/* Christmas Office Arcade 2026 — theme switch: light <-> night (two stops as of 2026-12-13).
   The choice is remembered in localStorage and applied before first paint, so there is no flash.
   This file flips one attribute, keeps every [data-theme-cycle] button in sync, and adds a short
   cross-fade class while the tokens change (see `transitioning` below). */
(() => {
  'use strict';
  const KEY = 'arcade-theme';
  // Two skins: light (clay diorama, daytime) and night (the reference clip's night sky).
  // 'dark' was retired on 2026-12-13; a stored 'dark' is migrated to 'night' on read.
  const THEMES = ['light', 'night'];
  const LEGACY = { dark: 'night' };
  const root = document.documentElement;
  const metaColor = { light: '#f2efe8', night: '#060419' };

  const mediaLight = () => matchMedia('(prefers-color-scheme: light)').matches;

  function stored() {
    try {
      const value = localStorage.getItem(KEY);
      if (LEGACY[value]) {
        try { localStorage.setItem(KEY, LEGACY[value]); } catch { /* ignore */ }
        return LEGACY[value];
      }
      return THEMES.includes(value) ? value : null;
    } catch {
      return null; // private mode / blocked storage: fall back to the default
    }
  }

  // One button, two themes: light <-> night. The label names the NEXT stop.
  const NEXT = { light: 'night', night: 'light' };
  const NEXT_LABEL = {
    light: 'โหมดสว่าง',
    night: 'โหมดกลางคืน',
  };
  const NEXT_ICON = { light: 'sun', night: 'star' };

  /** Add a class for one transition window so the colour swap eases instead of snapping.
   *  Kept off in-page-load (so nothing animates on first paint) and off for visitors who asked
   *  for less motion. The CSS counterpart lives in arcade-night.css (`.theme-fade`). */
  function transitioning() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    root.classList.add('theme-fade');
    clearTimeout(transitioning.timer);
    transitioning.timer = setTimeout(() => root.classList.remove('theme-fade'), 460);
  }

  function apply(theme, persist, animate) {
    const current = THEMES.includes(theme) ? theme : 'night';
    if (animate) transitioning();
    const next = NEXT[current];
    root.dataset.theme = current;
    root.style.colorScheme = current === 'light' ? 'light' : 'dark';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', metaColor[current] || metaColor.night);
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

  /** `?theme=light|night` wins once and is remembered, so a link can show a chosen skin. */
  function fromUrl() {
    try {
      const asked = new URLSearchParams(location.search).get('theme');
      const wanted = LEGACY[asked] || asked;
      return THEMES.includes(wanted) ? wanted : null;
    } catch { return null; }
  }

  function boot() {
    const asked = fromUrl();
    if (asked) {
      apply(asked, true, false);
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
    else root.dataset.themeReady = '1';
    // delegation: works for the bar's button and for the hero's copy inserted at any time
    document.addEventListener('click', (event) => {
      const button = event.target.closest?.('[data-theme-cycle]');
      if (!button) return;
      event.preventDefault();
      apply(NEXT[root.dataset.theme] || 'night', true, true);
    });
    // Only follow the OS while the visitor has not chosen a side.
    mediaLight();
    matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', (event) => {
      if (!stored()) apply(event.matches ? 'light' : 'night', false);
    });
  }

  window.arcadeTheme = Object.freeze({
    apply: (t) => apply(t, true, true),
    get: () => root.dataset.theme,
    themes: THEMES.slice(),
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
