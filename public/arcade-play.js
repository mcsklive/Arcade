/* Christmas Office Arcade 2026 — playful layer, part two.
   Eight small toys that make the site feel alive. Everything here is cosmetic:
   no scores are created, no coins are minted, nothing is written to the server and
   nothing leaves the browser. The one exception is the to-do pad, which lives in
   localStorage on this device only.

   1. cursor sleigh          the pointer trails little falling snow (fine pointers only)
   2. magnetic buttons       primary buttons lean towards the pointer, then snap back
   3. greeting + clock       the hero says good morning / afternoon / evening, Bangkok time
   4. streak counter         how many days in a row you have visited (localStorage)
   5. confetti + title marquee   tiny celebration kit shared by the other modules
   6. holiday countdown      days until Christmas, fed by the Bangkok clock
   7. to-do pad              a note pad for the day, saved on this device
   8. snowball click         click anywhere on the sheep field and it puffs into snow */

(() => {
  'use strict';

  const reducedQuery = matchMedia('(prefers-reduced-motion: reduce)');
  const finePointer = matchMedia('(hover: hover) and (pointer: fine)');
  const reduced = () => reducedQuery.matches;

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const icon = (name, size = 18) => window.arcadeIcons?.svg?.(name, size) || '';
  const toast = (message) => { if (typeof window.arcadeToast === 'function') window.arcadeToast(message); };
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const store = {
    get(key, fallback) {
      try { const raw = localStorage.getItem(key); return raw === null ? fallback : JSON.parse(raw); }
      catch { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage blocked */ }
    },
  };

  /* Bangkok calendar day, so the countdown and the streak agree with the server's day. */
  const bangkok = (date = new Date()) => {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(date);
    const [year, month, day] = parts.split('-').map(Number);
    return { year, month, day, key: parts };
  };
  const hourInBangkok = () => Number(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Bangkok', hour: '2-digit', hour12: false,
  }).format(new Date()));

  /* ------------------------------------------------------ 5. celebration kit --- */
  // Shared by the rest of this file and exposed for other modules: a burst of confetti
  // and a short marquee pass over the browser tab title.
  const CONFETTI_COLORS = ['#3c4e36', '#7fae6a', '#c9a227', '#a8462f', '#e8e2d2'];

  function confetti(target, count = 26) {
    if (reduced()) return;
    const rect = (target || document.body).getBoundingClientRect();
    const host = el('div', 'play-confetti');
    host.style.left = `${rect.left + rect.width / 2}px`;
    host.style.top = `${rect.top + rect.height / 2}px`;
    host.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < count; i += 1) {
      const bit = el('i');
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.6;
      const distance = 40 + Math.random() * 90;
      bit.style.setProperty('--dx', `${Math.cos(angle) * distance}px`);
      bit.style.setProperty('--dy', `${Math.sin(angle) * distance - 30}px`);
      bit.style.setProperty('--rot', `${(Math.random() * 720 - 360).toFixed(0)}deg`);
      bit.style.background = CONFETTI_COLORS[i % CONFETTI_COLORS.length];
      bit.style.animationDelay = `${Math.random() * 120}ms`;
      host.append(bit);
    }
    document.body.append(host);
    chime([784, 988], 70);
    setTimeout(() => host.remove(), 1500);
  }

  const BASE_TITLE = document.title;
  let marqueeTimer = 0;
  function marqueeTitle(message, ms = 3600) {
    if (marqueeTimer) return;
    const frames = [`${message}`, `· ${message} ·`, `·· ${message}`];
    let step = 0;
    const startedAt = Date.now();
    marqueeTimer = setInterval(() => {
      document.title = frames[step % frames.length];
      step += 1;
      if (Date.now() - startedAt > ms) {
        clearInterval(marqueeTimer);
        marqueeTimer = 0;
        document.title = BASE_TITLE;
      }
    }, 420);
  }

  /* ------------------------------------------------------------ 0. chimes --- */
  // The rail already has a sound switch; until now flipping it only played a blip. It now
  // owns a tiny WebAudio kit that other toys can ring. Muted by default, like the switch.
  let audioCtx = null;
  let audioOn = store.get('arcade-sound', false) === true;
  const soundButton = () => document.getElementById('soundBtn');
  function audio() {
    if (!audioOn) return null;
    try {
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C) return null;
      audioCtx = audioCtx || new C();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      return audioCtx;
    } catch { return null; }
  }
  function chime(notes = [660], ms = 90) {
    const ctx = audio();
    if (!ctx) return;
    notes.forEach((freq, index) => {
      const start = ctx.currentTime + index * (ms / 1000) * 1.2;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.05, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + ms / 1000);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + ms / 1000 + 0.02);
    });
  }
  // Mirror the rail switch state (the page's own handler flips it and toasts).
  document.addEventListener('click', (event) => {
    if (!event.target.closest?.('#soundBtn')) return;
    audioOn = !audioOn;
    store.set('arcade-sound', audioOn);
    if (audioOn) chime([523, 659]);
  }, true);

  /* ------------------------------------------------------- 1. cursor sleigh --- */
  // A handful of snow specks trail the pointer. Throttled by distance so it stays cheap,
  // and limited to devices with a real pointer — no phantom specks on a touch screen.
  function cursorSleigh() {
    if (reduced() || !finePointer.matches) return;
    let lastX = 0;
    let lastY = 0;
    let travelled = 0;
    let budget = 0;
    const MAX = 18;         // specks alive at once
    let alive = 0;

    const layer = el('div', 'play-cursor');
    layer.setAttribute('aria-hidden', 'true');
    document.body.append(layer);

    const spark = (x, y) => {
      if (alive >= MAX) return;
      alive += 1;
      const dot = el('i');
      const size = 3 + Math.random() * 4;
      dot.style.left = `${x}px`;
      dot.style.top = `${y}px`;
      dot.style.width = `${size}px`;
      dot.style.height = `${size}px`;
      dot.style.setProperty('--dx', `${(Math.random() * 26 - 13).toFixed(0)}px`);
      dot.style.setProperty('--dy', `${(12 + Math.random() * 18).toFixed(0)}px`);
      layer.append(dot);
      setTimeout(() => { dot.remove(); alive -= 1; }, 900);
    };

    addEventListener('pointermove', (event) => {
      if (event.pointerType !== 'mouse') return;
      const dx = event.clientX - lastX;
      const dy = event.clientY - lastY;
      travelled += Math.hypot(dx, dy);
      lastX = event.clientX;
      lastY = event.clientY;
      if (travelled < 46) return;
      travelled = 0;
      if (Date.now() - budget < 40) return;
      budget = Date.now();
      spark(event.clientX, event.clientY);
    }, { passive: true });
  }

  /* --------------------------------------------------- 2. magnetic buttons --- */
  // Primary buttons lean a few pixels towards the pointer. Transform only, so layout
  // never shifts; the tilt resets the moment the pointer leaves.
  function magneticButtons() {
    if (reduced() || !finePointer.matches) return;
    const bind = (root = document) => {
      root.querySelectorAll('.btn-primary, .nav-toggle, .text-link').forEach((button) => {
        if (button.dataset.magnet === '1') return;
        button.dataset.magnet = '1';
        const move = (event) => {
          const rect = button.getBoundingClientRect();
          const dx = (event.clientX - (rect.left + rect.width / 2)) / rect.width;
          const dy = (event.clientY - (rect.top + rect.height / 2)) / rect.height;
          button.style.setProperty('--tx', `${(dx * 6).toFixed(2)}px`);
          button.style.setProperty('--ty', `${(dy * 4).toFixed(2)}px`);
        };
        const reset = () => {
          button.style.removeProperty('--tx');
          button.style.removeProperty('--ty');
        };
        button.addEventListener('pointermove', move);
        button.addEventListener('pointerleave', reset);
        button.addEventListener('blur', reset);
      });
    };
    bind();
    // Panels are re-rendered constantly; catch the new buttons without watching forever.
    new MutationObserver(() => bind()).observe(document.body, { childList: true, subtree: true });
  }

  /* ---------------------------------------------- 3. greeting + 6. countdown --- */
  function greeting() {
    const hour = hourInBangkok();
    const line = hour < 5 ? 'ยังไม่นอนอีกเหรอ' : hour < 12 ? 'สวัสดีตอนเช้า' : hour < 17 ? 'สวัสดีตอนบ่าย' : 'สวัสดีตอนเย็น';
    $$('[data-play-greeting]').forEach((node) => { node.textContent = line; });
  }

  // Countdown to 25 December 00:00 Bangkok, ticking every second. Bangkok has no DST, so a
  // fixed +07:00 offset is exact and keeps the maths free of browser-zone surprises.
  const BKK_OFFSET = 7 * 3600 * 1000;
  function countdown() {
    const hosts = $$('[data-play-countdown]');
    if (!hosts.length) return;
    const pad = (n) => String(Math.max(0, n)).padStart(2, '0');
    let timer = 0;
    const paint = () => {
      const now = Date.now();
      const shifted = new Date(now + BKK_OFFSET);
      const year = shifted.getUTCFullYear();
      let target = Date.UTC(year, 11, 25) - BKK_OFFSET;      // 25 Dec, 00:00 Bangkok
      if (now >= target) target = Date.UTC(year + 1, 11, 25) - BKK_OFFSET;
      const left = Math.max(0, target - now);
      const days = Math.floor(left / 86400000);
      const hours = Math.floor((left % 86400000) / 3600000);
      const minutes = Math.floor((left % 3600000) / 60000);
      const seconds = Math.floor((left % 60000) / 1000);
      const values = { days: String(days), hours: pad(hours), minutes: pad(minutes), seconds: pad(seconds) };
      hosts.forEach((host) => {
        host.dataset.days = String(days);
        host.classList.toggle('is-today', days === 0 && hours === 0 && minutes === 0);
        Object.entries(values).forEach(([key, value]) => {
          const cell = host.querySelector(`[data-cd="${key}"]`);
          if (cell) cell.textContent = value;
        });
        // Fallback for any future plain chip: one readable line.
        if (!host.querySelector('[data-cd]')) host.textContent = `อีก ${days} วันถึงคริสต์มาส`;
      });
    };
    paint();
    timer = setInterval(paint, 1000);
    // A background tab does not need to burn cycles; repaint on return instead.
    document.addEventListener('visibilitychange', () => { if (!document.hidden) paint(); });
    addEventListener('pagehide', () => clearInterval(timer));
  }

  function liveClock() {
    const hosts = $$('[data-play-clock]');
    if (!hosts.length) return;
    const paint = () => {
      const now = new Intl.DateTimeFormat('th-TH', {
        timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit',
      }).format(new Date());
      hosts.forEach((host) => { host.textContent = now; });
    };
    paint();
    setInterval(paint, 20000);
  }

  /* ------------------------------------------------------- 4. streak counter --- */
  // One visit per Bangkok day, remembered on this device. Cosmetic only — no coins, no
  // server row, nothing that could be mistaken for a reward.
  function streak() {
    const hosts = $$('[data-play-streak]');
    const state = store.get('arcade-visit-streak', null) || { day: null, count: 0 };
    const today = bangkok();
    const stamp = bkkKey(today);
    if (state.day !== stamp) {
      const yesterday = new Date(Date.UTC(today.year, today.month - 1, today.day - 1));
      const y = bangkok(yesterday);
      state.count = state.day === bkkKey(y) ? Math.min(365, (state.count || 0) + 1) : 1;
      state.day = stamp;
      store.set('arcade-visit-streak', state);
    }
    if (!hosts.length) return;
    const count = Math.max(1, Number(state.count) || 1);
    const label = count === 1 ? 'มาเล่นวันแรก' : `มาเล่นติดกัน ${count} วัน`;
    hosts.forEach((host) => {
      host.textContent = label;
      host.dataset.count = String(count);
    });
  }
  function bkkKey(d) { return `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`; }

  /* ------------------------------------------------------------ 7. to-do pad --- */
  // A tiny note pad for the day. Kept in localStorage; nothing is ever sent anywhere and
  // it is explicitly not a reward or a mission.
  const TODO_KEY = 'arcade-todo';
  function todoPad() {
    const host = $('#playTodo');
    if (!host) return;
    const today = bkkKey(bangkok());
    let items = (store.get(TODO_KEY, []) || []).filter((item) => item && item.text);
    if (!items.some((item) => item && item.day === today)) items = items.filter((item) => item.day === today);

    const render = () => {
      const list = el('ul', 'play-todo-list');
      const mine = items.filter((item) => item.day === today);
      if (!mine.length) list.append(el('li', 'play-todo-empty', 'ยังไม่มีรายการวันนี้'));
      mine.forEach((item, index) => {
        const li = el('li', item.done ? 'is-done' : '');
        const tick = el('input');
        tick.type = 'checkbox';
        tick.checked = Boolean(item.done);
        tick.setAttribute('aria-label', `ทำแล้ว: ${item.text}`);
        tick.addEventListener('change', () => {
          item.done = tick.checked;
          store.set(TODO_KEY, items);
          render();
          if (item.done) confetti(li, 10);
        });
        const label = el('span', '', item.text);
        const remove = el('button', 'play-todo-remove', 'ลบ');
        remove.type = 'button';
        remove.addEventListener('click', () => {
          items.splice(items.indexOf(item), 1);
          store.set(TODO_KEY, items);
          render();
        });
        li.append(tick, label, remove);
        list.append(li);
      });
      const count = mine.filter((item) => item.done).length;
      const foot = el('p', 'play-todo-foot', mine.length ? `ทำแล้ว ${count} จาก ${mine.length} อย่าง` : 'พิมพ์ด้านบนเพื่อเริ่มจด');
      host.replaceChildren(list, foot);
    };

    const form = $('#playTodoForm');
    const input = $('#playTodoInput');
    form?.addEventListener('submit', (event) => {
      event.preventDefault();
      const text = String(input.value || '').trim().slice(0, 60);
      if (!text) return;
      items.push({ text, day: today, done: false });
      items = items.slice(-40);
      store.set(TODO_KEY, items);
      input.value = '';
      render();
      confetti(form, 8);
    });
    render();
  }

  /* -------------------------------------------------------- 8. snowball click --- */
  // Click the sheep field and it puffs into snow. Purely visual.
  function snowball() {
    const stage = $('#mapStage');
    if (!stage || reduced()) return;
    stage.addEventListener('click', (event) => {
      const puff = el('i', 'play-puff');
      const rect = stage.getBoundingClientRect();
      puff.style.left = `${event.clientX - rect.left}px`;
      puff.style.top = `${event.clientY - rect.top}px`;
      stage.append(puff);
      setTimeout(() => puff.remove(), 700);
    });
  }

  /* -------------------------------------------------------- 8b. lucky draw --- */
  // A prize wheel for fun only. The result is a suggestion, never a coin, score or reward —
  // the honest landing place for the 'กล่องสุ่ม' idea without inventing economics.
  const DRAWS = [
    'ไปชงกาแฟให้เพื่อนร่วมทีมหนึ่งแก้ว',
    'ส่งสติกเกอร์คริสต์มาสให้เพื่อนในแชต',
    'พักสายตา 2 นาที แล้วกลับมาเล่นต่อ',
    'ทักเพื่อนร่วมงานหนึ่งคนด้วยคำอวยพร',
    'ยืดเส้นยืดสายแล้วดื่มน้ำหนึ่งแก้ว',
    'ชวนเพื่อนมาแข่งเกมสั้นหนึ่งรอบ',
    'เลือกเพลงคริสต์มาสหนึ่งเพลงเปิดฟัง',
    'ยิ้มให้กล้องแล้วถ่ายรูปในตู้ถ่ายภาพ',
  ];
  // One implementation, two buttons: the extras panel and the signed-out hero.
  let lastDraw = -1;
  const drawPairs = [];
  // Sign-out lives in the signed-in hero, next to the other actions.
  function signOutButton() {
    $('#signedInSignOut')?.addEventListener('click', () => {
      if (window.arcadeAuth?.signOut) window.arcadeAuth.signOut();
    });
  }

  function luckyDraw() {
    $('#heroDrawClose')?.addEventListener('click', closeHeroDraw);
    addEventListener('keydown', (event) => { if (event.key === 'Escape') closeHeroDraw(); });
    const pairs = [
      [$('#playDrawBtn'), $('#playDrawOut')],
      [$('#heroDrawBtn'), $('#heroDrawOut')],
    ].filter(([button, out]) => button && out);
    if (!pairs.length) return;
    for (const [button, out] of pairs) bindDraw(button, out);
    drawPairs.push(...pairs);
  }
  // The hero shows its result as a card centred over the hero itself; the extras panel keeps
  // its inline line. One class decides which: .hero-draw-overlay.
  function showResult(out, text) {
    out.hidden = false;
    out.classList.add('is-result');
    if (out.classList.contains('hero-draw-overlay')) {
      const target = out.querySelector('[data-draw-text]');
      if (target) target.textContent = text;
      out.dataset.open = '1';
    } else {
      out.textContent = text;
    }
  }
  function closeHeroDraw() {
    const out = $('#heroDrawOut');
    if (!out) return;
    out.hidden = true;
    delete out.dataset.open;
  }
  function bindDraw(button, out) {
    button.addEventListener('click', () => {
      if (button.dataset.spinning === '1') return;
      button.dataset.spinning = '1';
      button.disabled = true;
      let step = 0;
      const overlay = out.classList.contains('hero-draw-overlay');
      if (overlay) out.hidden = false;   // reveal the stage so the roll is visible in place
      const spin = setInterval(() => {
        showResult(out, DRAWS[Math.floor(Math.random() * DRAWS.length)]);
        step += 1;
        if (step > 7) {
          clearInterval(spin);
          lastDraw = (lastDraw + 1 + Math.floor(Math.random() * (DRAWS.length - 1))) % DRAWS.length;
          showResult(out, DRAWS[lastDraw]);
          button.dataset.spinning = '0';
          button.disabled = false;
          confetti(overlay ? out.querySelector('.hero-draw-card') : button, 20);
          marqueeTitle('สุ่มได้แล้ว');
        }
      }, 90);
    });
  }

  /* --------------------------------------------------------------- 9. wire it --- */
  // The celebration kit is handed to the delight layer so any other module can celebrate.
  window.arcadePlay = Object.freeze({
    confetti: (target, count) => confetti(target, count),
    marqueeTitle: (message, ms) => marqueeTitle(message, ms),
    toast: (message) => toast(message),
    streak: () => store.get('arcade-visit-streak', null),
    chime: (notes, ms) => chime(notes, ms),
    soundOn: () => audioOn,
    countdownToChristmas: () => Number($$('[data-play-countdown]')[0]?.dataset.days || 0),
  });

  const start = () => {
    cursorSleigh();
    magneticButtons();
    luckyDraw();
    signOutButton();
    greeting();
    countdown();
    liveClock();
    streak();
    todoPad();
    snowball();
    // Keep the switch's remembered state in step with the page's own toggle.
    if (store.get('arcade-sound', false) === true && soundButton()?.getAttribute('aria-pressed') !== 'true') {
      soundButton()?.click();
      audioOn = true;
    }
    // A brand new visit gets a hello, but never twice in the same hour.
    const stamp = new Date().toISOString().slice(0, 13);
    if (store.get('arcade-hello', '') !== stamp) {
      store.set('arcade-hello', stamp);
      const hour = hourInBangkok();
      setTimeout(() => {
        if (hour >= 5 && hour < 22) {
          marqueeTitle('ยินดีต้อนรับ');
        }
      }, 1200);
    }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
