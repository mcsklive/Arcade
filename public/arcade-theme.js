/* Christmas Office Arcade 2026 — theme switch: light <-> night (two stops as of 2026-12-13).
   The choice is remembered in localStorage and applied before first paint, so there is no flash.
   This file flips one attribute, keeps every [data-theme-cycle] button in sync, and plays the
   motion: the knob springs to the other end of its track, gives a second beat and throws a
   ring, and the page colour cross-fades under it (see `gestureThenPaint`). Design reference:
   the standalone studio page `theme-toggle-pulse-demo.html`. */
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
  const reduceQuery = matchMedia('(prefers-reduced-motion: reduce)');

  /* ----------------------------------------------------------------------------------------
     The switch motion (ported from public/theme-toggle-pulse-demo.html).

     The demo's signature move is a circle of the incoming theme growing out of the pressed
     switch's knob. On a real page the honest way to do that is the View Transitions API: the
     browser snapshots the page before and after the token swap, and the new snapshot is
     revealed through an expanding clip-path circle anchored on the knob. The visitor sees the
     actual page recolour, not a flat colour that hides everything.

     Browsers without View Transitions fall back to the `.theme-fade` cross-fade, and
     prefers-reduced-motion keeps the instant swap either way. The knob's own slide, pulse and
     ripple are CSS (see the "theme switch motion" block in arcade-night.css) and play in both.
     ---------------------------------------------------------------------------------------- */
  /* ----------------------------------------------------------------------------------------
     The switch motion (ported from public/theme-toggle-pulse-demo.html).

     The demo's gesture is: the knob springs to its new end of the pill, gives a second beat,
     and throws a ring out of itself — and only then does the page colour settle. The switch
     itself is a real element, so it can animate for real; the page colour rides the existing
     `.theme-fade` cross-fade underneath. Trying to broadcast the page through a View
     Transition froze the switch into the snapshot (its own motion never showed), so the
     gesture is staged here by hand and the transition is deliberately not used for it.
     ---------------------------------------------------------------------------------------- */
  // the palette waits for the knob to be visibly on its way (the pulse peaks at ~130 ms)
  const SETTLE_MS = 300;
  let animating = false;

  /** The knob's beat: a spring pulse plus a ring, both anchored on the switch. */
  function gesture(button) {
    if (!button || reduceQuery.matches) return;
    button.classList.remove('is-pulsing');
    void button.offsetWidth; // restart the CSS animation
    button.classList.add('is-pulsing');
    clearTimeout(gesture.timer);
    gesture.timer = setTimeout(() => button.classList.remove('is-pulsing'), 380);

    const ring = button.querySelector('.ripple');
    if (!ring) return;
    ring.getAnimations?.().forEach((a) => a.cancel());
    ring.animate(
      [
        { transform: 'translate(0,-50%) scale(1)', opacity: 0.55 },
        { transform: 'translate(0,-50%) scale(2.6)', opacity: 0 },
      ],
      { duration: 620, easing: 'cubic-bezier(.22,1,.36,1)' }
    );
  }

  /** The knob starts moving on the click; the page follows it a beat later, mid-slide. */
  function gestureThenPaint(button, current, persist) {
    animating = true;
    paintSwitches(current); // the slide, the icon cross-fade and the label move right away
    gesture(button);        //                 the pulse and the ring on top of that
    setTimeout(() => {
      animating = false;
      transitioning();
      paintTheme(current, persist); // the palette cross-fades underneath while the knob lands
    }, SETTLE_MS);
  }

  /** Add a class for one transition window so the colour swap eases instead of snapping.
   *  Kept off in-page-load (so nothing animates on first paint) and off for visitors who asked
   *  for less motion. The CSS counterpart lives in arcade-night.css (`.theme-fade`). */
  function transitioning() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    root.classList.add('theme-fade');
    clearTimeout(transitioning.timer);
    transitioning.timer = setTimeout(() => root.classList.remove('theme-fade'), 460);
  }

  function apply(theme, persist, animate, origin) {
    const current = THEMES.includes(theme) ? theme : 'night';
    // A click on a switch plays the gesture first, then hands the colour change to the
    // cross-fade. Reduced motion (and the boot/URL/OS paths, which pass animate = false)
    // keep the plain instant or short cross-fade switch.
    if (animate && !reduceQuery.matches && !animating && origin) {
      gestureThenPaint(origin, current, persist);
      return;
    }
    if (animate) transitioning();
    paint(current, persist);
  }

  /** Repaint the palette itself: one attribute, the meta colour, and the stored choice. */
  function paintTheme(current, persist) {
    root.dataset.theme = current;
    root.style.colorScheme = current === 'light' ? 'light' : 'dark';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', metaColor[current] || metaColor.night);
    if (!persist) return;
    try {
      localStorage.setItem(KEY, current);
    } catch {
      /* nothing to do: the theme still applies for this page view */
    }
  }

  /** Repaint every switch: the knob slides to its new end, the icons cross-fade with it, and
   *  the labels/aria describe the stop the visitor would get if they pressed again. */
  function paintSwitches(current) {
    const next = NEXT[current];
    const label = `เปลี่ยนเป็น${NEXT_LABEL[next]}`;
    const side = current === 'night' ? 'night' : 'light';
    for (const button of document.querySelectorAll('[data-theme-cycle]')) {
      button.setAttribute('aria-pressed', String(current === 'light'));
      button.setAttribute('aria-label', label);
      button.setAttribute('title', NEXT_LABEL[next]);
      button.dataset.themeState = current;
      const knob = button.querySelector('.knob');
      if (knob) knob.dataset.state = side;
      const ring = button.querySelector('.ripple');
      if (ring) ring.dataset.side = side;
      const text = button.querySelector('.theme-cta-label');
      if (text) text.textContent = NEXT_LABEL[next];
      const barText = button.querySelector('.theme-toggle-label');
      if (barText) barText.textContent = current === 'light' ? 'สว่าง' : 'กลางคืน';
    }
  }

  function paint(current, persist) {
    paintTheme(current, persist);
    paintSwitches(current);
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
      apply(NEXT[root.dataset.theme] || 'night', true, true, button);
    });
    // Only follow the OS while the visitor has not chosen a side.
    mediaLight();
    matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', (event) => {
      if (!stored()) apply(event.matches ? 'light' : 'night', false);
    });
  }

  window.arcadeTheme = Object.freeze({
    apply: (t) => apply(t, true, true, document.querySelector('[data-theme-cycle]')),
    get: () => root.dataset.theme,
    themes: THEMES.slice(),
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
