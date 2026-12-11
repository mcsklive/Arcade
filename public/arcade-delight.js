/* Christmas Office Arcade 2026 — "delight" layer.
   Small, dependency-free touches that make the page feel alive without touching any
   server rule: a reading-progress bar, numbers that count up, a coin burst when the
   balance grows, card tilt under the pointer, the snow switch, keyboard navigation and
   a back-to-top button. Everything here is cosmetic and can be switched off by the
   visitor (snow) or by prefers-reduced-motion (all motion). */

(() => {
  'use strict';

  const reducedQuery = matchMedia('(prefers-reduced-motion: reduce)');
  const finePointer = matchMedia('(hover: hover) and (pointer: fine)');
  const reduced = () => reducedQuery.matches;

  /* ---------------------------------------------------------------- helpers --- */
  const fmt = new Intl.NumberFormat('th-TH');

  function parseNumber(text) {
    const cleaned = String(text ?? '').replace(/[,\s]/g, '');
    const match = cleaned.match(/-?\d+/);
    return match ? Number(match[0]) : null;
  }

  function saysCC(el) {
    return /CC/.test(el.textContent || '');
  }

  function toast(message) {
    if (typeof window.arcadeToast === 'function') window.arcadeToast(message);
  }

  function svg(name, size = 18) {
    return window.arcadeIcons?.svg?.(name, size) || '';
  }

  /* ------------------------------------------------------- 1. progress bar --- */
  // Reading progress for the current page. The bar is 3px and never blocks a tap.
  const progress = document.createElement('div');
  progress.className = 'page-progress';
  progress.setAttribute('aria-hidden', 'true');
  const progressFill = document.createElement('i');
  progress.append(progressFill);
  document.body.append(progress);

  let progressTick = 0;
  function paintProgress() {
    progressTick = 0;
    const doc = document.documentElement;
    const max = doc.scrollHeight - doc.clientHeight;
    const ratio = max > 24 ? Math.min(1, Math.max(0, doc.scrollTop / max)) : 0;
    progressFill.style.width = `${(ratio * 100).toFixed(2)}%`;
    progress.classList.toggle('is-idle', ratio < 0.005 || ratio > 0.995);
  }
  function requestProgress() {
    if (progressTick) return;
    progressTick = requestAnimationFrame(paintProgress);
  }
  addEventListener('scroll', requestProgress, { passive: true });
  addEventListener('resize', requestProgress, { passive: true });
  paintProgress();

  /* --------------------------------------------------- 2. counters + burst --- */
  // Any .stat-value / .wallet-balance that changes to a new number rolls to it, and a
  // balance that grows throws a little ring of coins. Both are pure decoration: the
  // number the server returned is what ends up on screen.
  function rollNumber(el, from, to, suffix) {
    const duration = reduced() ? 0 : 620;
    if (!duration) { el.textContent = `${fmt.format(to)}${suffix}`; return; }
    const start = performance.now();
    el.dataset.counting = '1';
    const frame = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = `${fmt.format(Math.round(from + (to - from) * eased))}${suffix}`;
      if (t < 1) requestAnimationFrame(frame);
      else {
        el.textContent = `${fmt.format(to)}${suffix}`;
        delete el.dataset.counting;
      }
    };
    requestAnimationFrame(frame);
  }

  function coinBurst(el, count = 12) {
    if (reduced()) return;
    const rect = el.getBoundingClientRect();
    const host = document.createElement('div');
    host.className = 'coin-burst';
    host.style.left = `${rect.left + rect.width / 2}px`;
    host.style.top = `${rect.top + rect.height / 2}px`;
    for (let i = 0; i < count; i++) {
      const coin = document.createElement('span');
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.5;
      const distance = 34 + Math.random() * 46;
      coin.style.setProperty('--dx', `${Math.cos(angle) * distance}px`);
      coin.style.setProperty('--dy', `${Math.sin(angle) * distance - 16}px`);
      coin.style.animationDelay = `${Math.random() * 90}ms`;
      host.append(coin);
    }
    document.body.append(host);
    setTimeout(() => host.remove(), 1200);
  }

  const watched = '.stat-value, .wallet-balance';
  const counters = new MutationObserver((records) => {
    for (const record of records) {
      const node = record.target.nodeType === 3 ? record.target.parentElement : record.target;
      const el = node?.closest?.(watched);
      if (!el || el.dataset.counting) continue;
      const next = parseNumber(el.textContent);
      if (next === null || next === 0) continue;
      const previous = Number(el.dataset.lastSeen ?? NaN);
      if (previous === next) continue;
      el.dataset.lastSeen = String(next);
      const suffix = saysCC(el) ? ' CC' : '';
      rollNumber(el, Number.isFinite(previous) ? previous : 0, next, suffix);
      if (Number.isFinite(previous) && next > previous) coinBurst(el);
    }
  });
  counters.observe(document.body, { subtree: true, childList: true, characterData: true });

  /* ------------------------------------------------------------- 3. snow ---- */
  // The CSS layer existed but was never used. It now renders once, cheaply, and the
  // rail has a switch for it. Reduced-motion visitors start with it off.
  const snowKey = 'arcade-snow';
  const snow = document.createElement('div');
  snow.className = 'snowfall';
  snow.setAttribute('aria-hidden', 'true');
  // Flakes are always built: a reduced-motion visitor simply starts with snow off, and if they
  // press the switch themselves the snow still has something to show (it used to build zero flakes,
  // so the CSS `display:none` rule and an empty layer made the switch look broken in Safari).
  // Reduced-motion flakes fall gently and dimmer instead of not existing at all.
  const calm = reduced();
  if (calm) snow.classList.add('is-calm');
  const FLAKES = 42;
  for (let i = 0; i < FLAKES; i++) {
    const flake = document.createElement('i');
    const size = 3 + Math.random() * 4;
    flake.style.left = `${Math.random() * 100}%`;
    flake.style.width = `${size.toFixed(1)}px`;
    flake.style.height = `${size.toFixed(1)}px`;
    flake.style.opacity = (0.35 + Math.random() * 0.45).toFixed(2);
    flake.style.setProperty('--drift', `${(Math.random() * 90 - 45).toFixed(0)}px`);
    flake.style.animationDuration = `${(calm ? 26 + Math.random() * 18 : 9 + Math.random() * 11).toFixed(1)}s`;
    flake.style.animationDelay = `-${(Math.random() * 18).toFixed(1)}s`;
    snow.append(flake);
  }
  document.body.append(snow);

  function snowOn() {
    return !snow.hidden;
  }
  function setSnow(on, persist = true) {
    snow.hidden = !on;
    const button = document.getElementById('snowToggle');
    if (button) {
      button.setAttribute('aria-pressed', String(on));
      button.setAttribute('aria-label', on ? 'ปิดหิมะตก' : 'เปิดหิมะตก');
      button.setAttribute('title', on ? 'ปิดหิมะตก' : 'เปิดหิมะตก');
      button.classList.toggle('is-on', on);
    }
    if (persist) {
      try { localStorage.setItem(snowKey, on ? 'on' : 'off'); } catch { /* storage blocked */ }
    }
  }
  let storedSnow = null;
  try { storedSnow = localStorage.getItem(snowKey); } catch { /* storage blocked */ }
  setSnow(storedSnow ? storedSnow === 'on' : !reduced(), false);
  document.getElementById('snowToggle')?.addEventListener('click', () => {
    setSnow(!snowOn());
    toast(snowOn() ? 'เปิดหิมะตกแล้ว' : 'ปิดหิมะตกแล้ว');
  });

  /* ------------------------------------------------- 4. card tilt + glare --- */
  // Only on devices with a real pointer, never for reduced-motion visitors, and the
  // inline transform is always cleared so a card can never be left stuck mid-tilt.
  if (finePointer.matches) {
    let active = null;
    const clearTilt = (card) => {
      if (!card) return;
      card.classList.remove('is-tilting');
      card.style.removeProperty('transform');
      card.style.removeProperty('--gx');
      card.style.removeProperty('--gy');
    };
    document.addEventListener('pointermove', (event) => {
      if (reduced()) return;
      const card = event.target.closest?.('.game-card');
      if (card !== active) {
        clearTilt(active);
        active = card;
        if (card) card.classList.add('tilt', 'is-tilting');
      }
      if (!card) return;
      const rect = card.getBoundingClientRect();
      const px = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
      const py = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
      card.style.setProperty('--gx', `${(px * 100).toFixed(1)}%`);
      card.style.setProperty('--gy', `${(py * 100).toFixed(1)}%`);
      card.style.transform = `perspective(760px) rotateX(${((0.5 - py) * 5).toFixed(2)}deg) rotateY(${((px - 0.5) * 6).toFixed(2)}deg) translateY(-2px)`;
    }, { passive: true });
    addEventListener('scroll', () => { clearTilt(active); active = null; }, { passive: true });
  }

  /* ------------------------------------------------------ 5. back to top --- */
  const toTop = document.createElement('button');
  toTop.type = 'button';
  toTop.className = 'to-top';
  toTop.setAttribute('aria-label', 'กลับขึ้นด้านบน');
  toTop.title = 'กลับขึ้นด้านบน';
  toTop.innerHTML = svg('arrowUp');
  document.body.append(toTop);
  let topTick = 0;
  function paintToTop() {
    topTick = 0;
    toTop.classList.toggle('on', scrollY > 520);
  }
  addEventListener('scroll', () => {
    if (topTick) return;
    topTick = requestAnimationFrame(paintToTop);
  }, { passive: true });
  toTop.addEventListener('click', () => {
    const smooth = reduced() ? 'auto' : 'smooth';
    scrollTo({ top: 0, behavior: smooth });
    document.getElementById('main')?.focus({ preventScroll: true });
  });

  /* ------------------------------------------ 6. keyboard nav + shortcut card --- */
  const SHORTCUTS = [
    ['1 … 0', 'สลับไปยังเมนูทั้งสิบตามลำดับ'],
    ['g', 'ไปหน้าเกมทั้งหมด'],
    ['b', 'ไปกระเป๋าเหรียญ'],
    ['c', 'ไปคาเฟ่นั่งชิลล์'],
    ['t', 'สลับโหมดสว่าง / มืด'],
    ['s', 'เปิด–ปิดหิมะตก'],
    ['?', 'เปิดการ์ดคีย์ลัดนี้'],
    ['Esc', 'ปิดหน้าต่างที่เปิดอยู่'],
  ];

  let keyDialog = null;
  function buildKeyDialog() {
    const backdrop = document.createElement('div');
    backdrop.className = 'keys-backdrop';
    backdrop.id = 'keysDialog';
    backdrop.hidden = true;
    backdrop.innerHTML = `
      <div class="keys-box" role="dialog" aria-modal="true" aria-labelledby="keysTitle">
        <h2 class="keys-title" id="keysTitle">คีย์ลัดของ Arcade</h2>
        <p class="keys-lead">กดปุ่มเหล่านี้ได้ทุกหน้า ยกเว้นตอนที่พิมพ์อยู่ในช่องข้อความ</p>
        <div class="keys-grid">
          ${SHORTCUTS.map(([key, what]) => `<kbd>${key}</kbd><span>${what}</span>`).join('')}
        </div>
        <div class="keys-actions"><button type="button" class="btn btn-primary" id="keysClose">เข้าใจแล้ว</button></div>
      </div>`;
    document.body.append(backdrop);
    const close = () => {
      backdrop.hidden = true;
      document.removeEventListener('keydown', onKey, true);
    };
    const onKey = (event) => {
      if (event.key === 'Escape') { event.preventDefault(); close(); }
      if (event.key === 'Tab') {
        const focusables = backdrop.querySelectorAll('button');
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    backdrop.addEventListener('click', (event) => { if (event.target === backdrop) close(); });
    backdrop.querySelector('#keysClose').addEventListener('click', close);
    return {
      open() {
        backdrop.hidden = false;
        document.addEventListener('keydown', onKey, true);
        backdrop.querySelector('#keysClose').focus();
      },
      close,
    };
  }

  function navPages() {
    return [...document.querySelectorAll('.nav-btn[data-page]')].map((button) => button.dataset.page);
  }
  function goTo(page) {
    document.querySelector(`.nav-btn[data-page="${page}"]`)?.click();
  }
  function typing(event) {
    const el = event.target;
    return el instanceof HTMLElement && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
  }

  // Konami code: a small in-joke for the people who try it.
  const KONAMI = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'];
  let konamiAt = 0;

  document.addEventListener('keydown', (event) => {
    if (typing(event) || event.ctrlKey || event.metaKey || event.altKey) return;
    const openDialog = document.querySelector('.confirm-backdrop:not([hidden]), .keys-backdrop:not([hidden])');
    const pages = navPages();

    // Konami first: it must see the raw arrows before they mean anything else.
    if (event.key === KONAMI[konamiAt] || event.key.toLowerCase() === KONAMI[konamiAt]) {
      konamiAt += 1;
      if (konamiAt === KONAMI.length) {
        konamiAt = 0;
        if (!reduced()) {
          setSnow(true);
          const hero = document.querySelector('.hero') || document.body;
          coinBurst(hero, 40);
          toast('โบนัสลับ: หิมะตกทั้งหน้าจอ');
        }
      }
    } else {
      konamiAt = event.key === KONAMI[0] ? 1 : 0;
    }

    if (openDialog) return;

    if (event.key === '?') { event.preventDefault(); keyDialog ||= buildKeyDialog(); keyDialog.open(); return; }
    if (/^[0-9]$/.test(event.key)) {
      const index = event.key === '0' ? 9 : Number(event.key) - 1;
      if (pages[index]) { event.preventDefault(); goTo(pages[index]); }
      return;
    }
    const lower = event.key.toLowerCase();
    if (lower === 'g') goTo('games');
    else if (lower === 'b') goTo('wallet');
    else if (lower === 'c') goTo('cafe');
    else if (lower === 't' || lower === 's') {
      // The display switches only exist for signed-in players; ignore the shortcut otherwise.
      const button = document.getElementById(lower === 't' ? 'themeToggle' : 'snowToggle');
      if (button && button.offsetParent !== null) button.click();
    }
  });

  /* --------------------------------------------------- 7. external API ---- */
  window.arcadeDelight = Object.freeze({
    snow: (on) => setSnow(Boolean(on)),
    burst: (el) => coinBurst(el || document.body),
    shortcuts: SHORTCUTS.map(([key, what]) => ({ key, what })),
  });
})();
