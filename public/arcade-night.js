/* Christmas Office Arcade 2026 — night sky (hero ornament).
   From the reference clip Drive > Video > Night.mp4: a midnight sky, a big soft teal
   moon half off the top edge, pin-prick stars, and a slow shooting star every few
   seconds. The clip's moon has a grainy, airbrushed edge, so the disc is drawn from a
   tiny noise texture and warmed with a teal bloom underneath.

   Rules (same as the other widgets on this site):
   - requestAnimationFrame, no layout read/written per frame, backing store only on resize;
   - prefers-reduced-motion: one still frame that matches the clip's poster frame, no loop;
   - nothing is drawn unless the [data-night-sky] host exists, so this file is inert on a
     browser that turned the night theme off. */
(() => {
  'use strict';

  const hosts = document.querySelectorAll('[data-night-sky]');
  if (!hosts.length) return;

  const reduceQuery = matchMedia('(prefers-reduced-motion: reduce)');
  let reduced = reduceQuery.matches;

  const C = {
    sky: '#060419',
    skyTop: '#0a0722',
    moon: '#268495',
    moonHi: '#67c9d6',
    moonRim: 'rgba(120,214,226,.55)',
    bloom: 'rgba(38,132,149,.34)',
    star: '#eaf2ff',
    starDim: 'rgba(207,224,255,.7)',
    shot: '#dff4ff',
  };

  function makeStars(count) {
    const stars = [];
    for (let i = 0; i < count; i += 1) {
      stars.push({
        x: Math.random(),
        y: Math.random(),
        r: 0.5 + Math.random() * 1.3,
        base: 0.35 + Math.random() * 0.5,
        speed: 0.4 + Math.random() * 1.6,
        phase: Math.random() * Math.PI * 2,
      });
    }
    return stars;
  }

  function makeGrain() {
    // 48x48 grain tile: the clip's moon is airbrushed, not vector-flat.
    const tile = document.createElement('canvas');
    tile.width = tile.height = 48;
    const tctx = tile.getContext('2d');
    const img = tctx.createImageData(48, 48);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = 190 + Math.random() * 65;
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v;
      img.data[i + 3] = 26;
    }
    tctx.putImageData(img, 0, 0);
    return tile;
  }

  const grain = makeGrain();

  function mount(host) {
    const canvas = host.querySelector('canvas');
    const ctx = canvas?.getContext?.('2d', { alpha: true });
    if (!ctx) return null;

    const state = {
      ctx,
      canvas,
      w: 0,
      h: 0,
      dpr: 1,
      stars: [],
      shot: null,
      shotTimer: 2.6,
      t0: performance.now(),
      raf: 0,
    };

    function resize() {
      const box = host.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(box.width));
      const h = Math.max(1, Math.round(box.height));
      if (w === state.w && h === state.h && dpr === state.dpr) return;
      state.w = w;
      state.h = h;
      state.dpr = dpr;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // density follows area so a phone hero is not a soup of dots
      const count = Math.round(Math.min(150, Math.max(45, (w * h) / 5200)));
      state.stars = makeStars(count);
      paint(performance.now());
    }

    function paint(now) {
      const { w, h } = state;
      const t = (now - state.t0) / 1000;

      ctx.clearRect(0, 0, w, h);

      // sky: a little lift at the top, the clip's #060419 everywhere else
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, C.skyTop);
      sky.addColorStop(1, C.sky);
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      // the moon: a big disc hanging off the top-right, ~2.4x the clip's 720px frame scaled to fit
      const moonR = Math.min(w * 0.46, h * 0.62);
      const mx = w * 0.74;
      const my = -moonR * 0.42;
      const bloom = ctx.createRadialGradient(mx, my + moonR * 0.32, moonR * 0.2, mx, my + moonR * 0.32, moonR * 1.5);
      bloom.addColorStop(0, C.bloom);
      bloom.addColorStop(1, 'rgba(38,132,149,0)');
      ctx.fillStyle = bloom;
      ctx.fillRect(0, 0, w, h);

      const disc = ctx.createRadialGradient(mx - moonR * 0.3, my + moonR * 0.25, moonR * 0.1, mx, my + moonR * 0.4, moonR);
      disc.addColorStop(0, C.moonHi);
      disc.addColorStop(0.55, C.moon);
      disc.addColorStop(1, '#145a68');
      ctx.save();
      ctx.beginPath();
      ctx.arc(mx, my, moonR, 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();
      ctx.fillStyle = disc;
      ctx.fillRect(mx - moonR, my - moonR, moonR * 2, moonR * 2);
      // grain, so the disc keeps the clip's dusty texture instead of reading as a vector circle
      const pattern = ctx.createPattern(grain, 'repeat');
      if (pattern) {
        ctx.globalAlpha = 0.55;
        ctx.fillStyle = pattern;
        ctx.fillRect(mx - moonR, my - moonR, moonR * 2, moonR * 2);
        ctx.globalAlpha = 1;
      }
      ctx.restore();
      // the thin cool rim where the moon meets the sky
      ctx.beginPath();
      ctx.arc(mx, my, moonR, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.strokeStyle = C.moonRim;
      ctx.lineWidth = Math.max(1, w * 0.0035);
      ctx.stroke();

      // stars
      for (const s of state.stars) {
        const tw = reduced ? s.base : s.base * (0.62 + 0.38 * Math.sin(t * s.speed + s.phase));
        const x = s.x * w;
        const y = s.y * h;
        // the biggest stars get the clip's four-point glint
        if (s.r > 1.5) {
          ctx.strokeStyle = `rgba(234,242,255,${tw * 0.9})`;
          ctx.lineWidth = 1;
          const arm = s.r * 3.4;
          ctx.beginPath();
          ctx.moveTo(x - arm, y);
          ctx.lineTo(x + arm, y);
          ctx.moveTo(x, y - arm);
          ctx.lineTo(x, y + arm);
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.fillStyle = `rgba(234,242,255,${tw})`;
        ctx.arc(x, y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // a shooting star now and then, like the streak that opens the clip
      if (!reduced) {
        state.shotTimer -= 1 / 60;
        if (!state.shot && state.shotTimer <= 0) {
          state.shot = {
            x: w * (0.25 + Math.random() * 0.5),
            y: h * (0.08 + Math.random() * 0.3),
            len: 0,
            life: 0,
            vx: -(0.9 + Math.random() * 0.7),
            vy: 0.55 + Math.random() * 0.35,
          };
        }
        if (state.shot) {
          const sh = state.shot;
          sh.life += 1 / 60;
          sh.len = Math.min(1, sh.len + 0.09);
          const dist = sh.life * 260 * sh.len;
          const x = sh.x + sh.vx * dist;
          const y = sh.y + sh.vy * dist;
          const tail = 34 + 46 * sh.len;
          const grad = ctx.createLinearGradient(x, y, x - sh.vx * tail, y - sh.vy * tail);
          grad.addColorStop(0, `rgba(223,244,255,${0.9 * (1 - sh.life / 1.5)})`);
          grad.addColorStop(1, 'rgba(223,244,255,0)');
          ctx.strokeStyle = grad;
          ctx.lineWidth = 1.8;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x - sh.vx * tail, y - sh.vy * tail);
          ctx.stroke();
          if (sh.life > 1.5) {
            state.shot = null;
            state.shotTimer = 5 + Math.random() * 6;
          }
        }
      }
    }

    function frame(now) {
      paint(now);
      state.raf = requestAnimationFrame(frame);
    }

    function start() {
      cancelAnimationFrame(state.raf);
      resize();
      if (reduced) {
        paint(performance.now());
        return;
      }
      state.raf = requestAnimationFrame(frame);
    }

    const ro = 'ResizeObserver' in window ? new ResizeObserver(() => resize()) : null;
    ro?.observe(host);
    addEventListener('resize', resize, { passive: true });
    reduceQuery.addEventListener?.('change', (event) => {
      reduced = event.matches;
      start();
    });
    // the night theme can be switched off; stop the loop rather than paint under a light page
    const themeWatch = () => {
      const on = document.documentElement.dataset.theme === 'night';
      host.hidden = !on;
      if (on) start();
      else cancelAnimationFrame(state.raf);
    };
    new MutationObserver(themeWatch).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    themeWatch();
    return state;
  }

  hosts.forEach(mount);
})();
