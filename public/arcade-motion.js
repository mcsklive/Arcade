/* Christmas Office Arcade 2026 — motion layer (Nebula-style scroll reveals).
   Dependency-free port of the landing-page motion spec: 0.6s reveals on
   cubic-bezier(0.22,1,0.36,1), word-by-word headline entrances (y 16 -> 0 with
   blur(8px) -> 0 and a 0.06s stagger), and a hero that scales to 1.15 and fades out
   as the next section slides in.

   Rules it keeps:
   - transform / opacity / filter only, nothing that triggers layout;
   - everything is interruptible: the scroll handler writes the current progress every
     frame, so a new scroll position retargets instead of queueing;
   - prefers-reduced-motion swaps movement for fades (and kills the hero transform);
   - no external library, no CDN: the page has to run offline and in a sandboxed
     preview exactly as it does in production. */
(() => {
  'use strict';

  const reduceQuery = matchMedia('(prefers-reduced-motion: reduce)');
  let reduced = reduceQuery.matches;

  // ---------------------------------------------------------------- helpers
  const easeOut = (t) => 1 - Math.pow(1 - t, 3); // close enough to cubic-bezier(.22,1,.36,1)

  function animate(el, keyframes, duration, easing = easeOut, delay = 0) {
    if (!el) return null;
    try {
      return el.animate(keyframes, {
        duration: reduced ? Math.min(180, duration) : duration,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'both',
        delay: reduced ? 0 : delay,
      });
    } catch {
      return null;
    }
  }

  // ---------------------------------------------------------------- word reveal
  const segmenter =
    typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('th', { granularity: 'word' }) : null;

  /** Thai has no spaces between words, so use ICU word segmentation and keep the spaces. */
  function segmentWords(text) {
    if (!segmenter) return text.split(/(\s+)/).filter(Boolean);
    return [...segmenter.segment(text)].map((part) => part.segment).filter((part) => part.trim() !== '');
  }

  function splitWords(headline) {
    if (!headline || headline.dataset.motionSplit === '1') return [];
    const lines = [...headline.querySelectorAll(':scope > span.line')];
    const targets = lines.length ? lines : [headline];
    const words = [];
    for (const line of targets) {
      const text = line.textContent.trim();
      if (!text) continue;
      line.textContent = '';
      segmentWords(text).forEach((word) => {
        const span = document.createElement('span');
        span.className = 'm-word';
        span.textContent = word;
        line.append(span);
        words.push(span);
      });
    }
    headline.dataset.motionSplit = '1';
    return words;
  }

  function revealWords(headline, baseDelay = 0) {
    const words = splitWords(headline);
    if (!words.length) return;
    words.forEach((word, i) => {
      if (reduced) {
        animate(word, [{ opacity: 0 }, { opacity: 1 }], 420, easeOut, i * 0.02);
      } else {
        animate(
          word,
          [
            { opacity: 0, transform: 'translateY(16px)', filter: 'blur(8px)' },
            { opacity: 1, transform: 'translateY(0)', filter: 'blur(0px)' },
          ],
          800,
          easeOut,
          baseDelay + i * 0.06,
        );
      }
    });
  }

  // ---------------------------------------------------------------- scroll reveal
  // Deliberately NOT every card: a 20-card board that fades in item by item feels slow.
  // Only the blocks that own a page start (page heading, section heads) plus the first
  // rows/cards of each group get the entrance; the rest is instantly visible.
  const REVEAL = [
    'h1.page-title',
    '.section-head',
    '.hero',
    '.service-banner',
    '.stat',
    '.dash-grid > .panel',
    '.game-grid > .game-card:nth-child(-n+3)',
    '.wallet-card',
    '.extras-grid > .panel',
  ].join(', ');

  function prepare(el, index) {
    if (el.dataset.motionReady === '1') return;
    const known = Number(el.dataset.motionIndex ?? NaN);
    if (!Number.isFinite(known)) el.dataset.motionIndex = String(index % 6);
    el.dataset.motionReady = '1';
    el.dataset.motionDelay = String(Number(el.dataset.motionIndex || 0) * 55);
    el.style.opacity = '0';
    el.style.transform = reduced ? 'none' : 'translateY(18px)';
    el.style.willChange = 'transform, opacity';
    el.style.backfaceVisibility = 'hidden';
  }

  function reveal(el) {
    const delay = Number(el.dataset.motionDelay || 0);
    const frames = reduced
      ? [{ opacity: 0 }, { opacity: 1 }]
      : [
          { opacity: 0, transform: 'translateY(18px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ];
    const run = () =>
      animate(el, frames, 600, easeOut, delay).finished?.then(() => {
        // Drop the layer hints once settled so long pages stay cheap to scroll.
        el.style.willChange = '';
      });
    if (document.visibilityState === 'visible') run();
  }

  function collect(root) {
    const scope = root.querySelectorAll ? root : document;
    const nodes = [...scope.querySelectorAll(REVEAL)].filter(
      (el) => !el.closest('.game-stage-area') && !el.closest('.mini-target'),
    );
    nodes.forEach((el, index) => prepare(el, index));
    return nodes;
  }

  const seen = new WeakSet();
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting || seen.has(entry.target)) continue;
        seen.add(entry.target);
        reveal(entry.target);
        observer.unobserve(entry.target);
      }
    },
    { rootMargin: '0px 0px -12% 0px', threshold: 0.12 },
  );

  function watch(nodes) {
    nodes.forEach((el) => observer.observe(el));
    // Safety net: if the observer never fires (display:none page, print, exotic
    // viewport), show everything after a beat instead of leaving blank blocks.
    setTimeout(() => {
      nodes.forEach((el) => {
        if (seen.has(el)) return;
        seen.add(el);
        reveal(el);
      });
    }, 1200);
  }

  // A page that is switched on starts from scratch: its panels enter again.
  function resetPage(page) {
    page.querySelectorAll('[data-motion-ready="1"]').forEach((el) => {
      seen.delete(el);
    });
  }

  // ---------------------------------------------------------------- hero scroll
  function heroScroll() {
    const hero = document.getElementById('page-home');
    const copy = hero?.querySelector('.hero-copy');
    const art = hero?.querySelector('.hero-art');
    if (!hero || !copy) return;

    let frame = 0;
    let progress = 0;

    const apply = () => {
      frame = 0;
      const rect = hero.getBoundingClientRect();
      const height = rect.height || 1;
      // 0 when the hero top hits the viewport top, 1 when it has fully left.
      const next = Math.min(1, Math.max(0, -rect.top / height));
      if (Math.abs(next - progress) < 0.001) return;
      progress = next;

      if (reduced) {
        // Fades only: no scale, no drift.
        copy.style.transform = 'none';
        copy.style.opacity = String(Math.max(0, 1 - next * 1.6));
        if (art) art.style.transform = 'none';
        return;
      }
      const eased = easeOut(Math.min(1, next / 0.8));
      copy.style.transform = `translate3d(0, ${-next * 60}px, 0)`;
      copy.style.opacity = String(Math.max(0, 1 - eased));
      const scale = 1 + eased * 0.15;
      // The headline scales from its own centre, like the reference footage.
      const h1 = copy.querySelector('h1');
      if (h1) h1.style.transform = `scale(${scale})`;
      if (art) art.style.transform = `translate3d(0, ${-next * 40}px, 0) scale(${1 - eased * 0.06})`;
    };

    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(apply);
    };

    copy.style.willChange = 'transform, opacity';
    addEventListener('scroll', onScroll, { passive: true });
    addEventListener('resize', onScroll, { passive: true });
    apply();
  }


  // ---------------------------------------------------------------- theme
  // The arcade ships with two readings of the same shell. The choice is stored
  // locally (no account needed) and falls back to the OS preference.
  const THEME_KEY = 'arcade.theme';
  const themeQuery = matchMedia('(prefers-color-scheme: light)');

  function themeLabel(theme) {
    const btn = document.getElementById('themeToggle');
    if (!btn) return;
    const label = btn.querySelector('.theme-toggle-label');
    if (label) label.textContent = theme === 'light' ? 'มืด' : 'สว่าง';
    btn.setAttribute('aria-pressed', theme === 'light' ? 'true' : 'false');
    btn.setAttribute('aria-label', theme === 'light' ? 'สลับโหมดมืด' : 'สลับโหมดสว่าง');
  }

  function applyTheme(theme, persist) {
    document.documentElement.setAttribute('data-theme', theme);
    themeLabel(theme);
    if (persist) {
      try {
        localStorage.setItem(THEME_KEY, theme);
      } catch {
        /* private mode: the theme simply does not survive a reload */
      }
    }
    // Canvas art and any theme-tinted node need a repaint.
    document.dispatchEvent(new CustomEvent('arcade:theme', { detail: { theme } }));
  }

  function bootTheme() {
    let stored = null;
    try {
      stored = localStorage.getItem(THEME_KEY);
    } catch {
      stored = null;
    }
    applyTheme(stored === 'light' || stored === 'dark' ? stored : themeQuery.matches ? 'light' : 'dark', false);

    const btn = document.getElementById('themeToggle');
    btn?.addEventListener('click', () => {
      const next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      applyTheme(next, true);
    });

    themeQuery.addEventListener?.('change', (event) => {
      let storedNow = null;
      try {
        storedNow = localStorage.getItem(THEME_KEY);
      } catch {
        storedNow = null;
      }
      // Only follow the OS while the visitor has not picked a side.
      if (!storedNow) applyTheme(event.matches ? 'light' : 'dark', false);
    });
  }

  // ---------------------------------------------------------------- boot
  function boot() {
    bootTheme();
    document.querySelectorAll('h1').forEach((h1) => revealWords(h1, 120));

    // Reveal on the first page, then again whenever a page is switched on.
    watch(collect(document));
    document.querySelectorAll('.nav-btn[data-page]').forEach((button) => {
      button.addEventListener('click', () => {
        const page = document.getElementById(`page-${button.dataset.page}`);
        if (!page) return;
        resetPage(page);
        // Let the display:block land before measuring intersections.
        requestAnimationFrame(() => {
          watch(collect(page));
          page.querySelectorAll('h1').forEach((h1) => {
            delete h1.dataset.motionSplit;
            revealWords(h1, 40);
          });
        });
      });
    });

    heroScroll();

    reduceQuery.addEventListener?.('change', (event) => {
      reduced = event.matches;
      document.documentElement.classList.toggle('motion-off', reduced);
      const copy = document.querySelector('.hero-copy');
      if (copy) {
        copy.style.transform = 'none';
        copy.style.opacity = '1';
      }
      const h1 = copy?.querySelector('h1');
      if (h1) h1.style.transform = 'none';
    });
    document.documentElement.classList.toggle('motion-off', reduced);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
