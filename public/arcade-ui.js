/* Christmas Office Arcade 2026 — four UI pieces re-drawn from the BoardUI reference in this
   project's own green "clay" theme. No React, no Tailwind, no build step: everything here is
   plain DOM + the CSS variables already defined in arcade.html.
   
   Ported ideas (BoardUI 0.5.12 → Arcade):
     1. underline Tabs with a count pill      (pages/games + leaderboard filter)
     2. date Picker: chip → calendar → Apply   (café order filter)
     3. data Table with sticky head            (leaderboard rows)
     4. Modal shell — Arcade already had one; reused for the calendar.
   
   Nothing here decides scores or coins; it only renders what the page passes in. */

(() => {
  'use strict';

  const nf = new Intl.NumberFormat('th-TH');
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const BANGKOK = 'Asia/Bangkok';

  /* ---------------------------------------------------------------- helpers --- */
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  };

  function bangkokToday() {
    // Noon in Bangkok, as a plain Y-M-D triple, so DST/timezone can never shift the day.
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: BANGKOK, year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(new Date());
    const get = (type) => Number(parts.find((p) => p.type === type)?.value);
    return { year: get('year'), month: get('month'), day: get('day') };
  }

  const iso = ({ year, month, day }) =>
    `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

  const thaiDate = (ymd, style = 'medium') => {
    if (!ymd) return '';
    const [y, m, d] = ymd.split('-').map(Number);
    return new Intl.DateTimeFormat('th-TH', { dateStyle: style, timeZone: BANGKOK })
      .format(new Date(Date.UTC(y, m - 1, d, 5)));
  };

  const daysInMonth = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();
  const firstWeekday = (year, month) => new Date(Date.UTC(year, month - 1, 1)).getUTCDay();

  /* ------------------------------------------------------ 1. underline tabs --- */
  // Markup contract:
  //   <div class="arc-tabs" data-tabs>
  //     <div class="arc-tablist" role="tablist">
  //       <button class="arc-tab" role="tab" data-tab="all" aria-controls="pane-all" aria-selected="true">
  //         ทั้งหมด <span class="arc-tab-count">8</span>
  //       </button> …
  //     </div>
  //   </div>
  // The underline is a single element moved under the selected tab, exactly like the reference.
  function initTabs(root) {
    const list = root.querySelector('.arc-tablist');
    if (!list || list.dataset.arcTabs === '1') return;
    list.dataset.arcTabs = '1';
    const tabs = [...list.querySelectorAll('.arc-tab')];
    const underline = el('span', 'arc-tab-underline');
    underline.setAttribute('aria-hidden', 'true');
    list.append(underline);

    const move = () => {
      const active = tabs.find((tab) => tab.getAttribute('aria-selected') === 'true') || tabs[0];
      if (!active) return;
      underline.style.width = `${active.offsetWidth}px`;
      underline.style.transform = `translateX(${active.offsetLeft}px)`;
      list.classList.toggle('is-ready', true);
    };

    const select = (tab, focus) => {
      for (const other of tabs) {
        const on = other === tab;
        other.setAttribute('aria-selected', String(on));
        other.tabIndex = on ? 0 : -1;
        const pane = document.getElementById(other.getAttribute('aria-controls'));
        if (pane) pane.hidden = !on;
      }
      if (focus) tab.focus();
      move();
      root.dispatchEvent(new CustomEvent('arc:tab', { bubbles: true, detail: { value: tab.dataset.tab } }));
    };

    tabs.forEach((tab, index) => {
      tab.addEventListener('click', () => select(tab, false));
      tab.addEventListener('keydown', (event) => {
        const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
        if (!step) return;
        event.preventDefault();
        select(tabs[(index + step + tabs.length) % tabs.length], true);
      });
      tab.tabIndex = tab.getAttribute('aria-selected') === 'true' ? 0 : -1;
    });

    // Tabs can grow when a count pill fills in after a fetch, so re-measure on both.
    addEventListener('resize', move, { passive: true });
    if (document.fonts?.ready) document.fonts.ready.then(move).catch(() => {});
    requestAnimationFrame(move);
    // A hidden tab strip measures 0; the page re-announces itself after each navigation.
    list.addEventListener('arc:measure', move);
    root._arcSelect = (value) => {
      const tab = tabs.find((item) => item.dataset.tab === value);
      if (tab) select(tab, false);
    };
  }

  /* -------------------------------------------------------------- 2. chips --- */
  // Single-select chip group that publishes its value on the root element.
  function initChips(root) {
    if (root.dataset.arcChips === '1') return;
    root.dataset.arcChips = '1';
    const chips = [...root.querySelectorAll('.arc-chip')];
    chips.forEach((chip) => {
      chip.addEventListener('click', () => {
        for (const other of chips) {
          const on = other === chip;
          other.classList.toggle('is-active', on);
          other.setAttribute('aria-pressed', String(on));
        }
        root.dispatchEvent(new CustomEvent('arc:chip', { bubbles: true, detail: { value: chip.dataset.value } }));
      });
    });
  }

  /* ------------------------------------------------- 3. date picker (chip) --- */
  // A compact trigger showing the current range plus a popover calendar with Apply/Cancel,
  // mirroring the BoardUI date-picker flow. Value is a { start, end } pair of ISO dates.
  function initDateRange(picker) {
    if (picker.dataset.arcPicker === '1') return;
    picker.dataset.arcPicker = '1';

    const trigger = picker.querySelector('.arc-picker-trigger');
    const label = picker.querySelector('.arc-picker-label');
    const popover = picker.querySelector('.arc-picker-popover');
    const grid = picker.querySelector('.arc-calendar-grid');
    const monthLabel = picker.querySelector('.arc-calendar-month');
    const apply = picker.querySelector('.arc-picker-apply');
    const cancel = picker.querySelector('.arc-picker-cancel');
    const presets = [...picker.querySelectorAll('.arc-preset')];
    if (!trigger || !popover || !grid) return;

    popover.hidden = true;                       // closed until the trigger is pressed
    let selected = { start: null, end: null };   // committed value
    let draft = { start: null, end: null };      // what the calendar is showing
    const today = bangkokToday();
    let view = { year: today.year, month: today.month };

    const syncLabel = () => {
      if (!label) return;
      if (selected.start && selected.end && selected.start !== selected.end) {
        // Short, unambiguous Thai: "10 ธ.ค. – 14 ธ.ค." (no Buddhist-era year on both ends).
        const short = (ymd) => {
          const [y, m, d] = ymd.split('-').map(Number);
          return new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'short', timeZone: BANGKOK })
            .format(new Date(Date.UTC(y, m - 1, d, 5)));
        };
        label.textContent = `${short(selected.start)} – ${short(selected.end)}`;
      } else if (selected.start) {
        label.textContent = thaiDate(selected.start);
      } else {
        label.textContent = 'ทุกวัน';
      }
      trigger.classList.toggle('is-set', Boolean(selected.start));
    };

    const between = (day) => draft.start && draft.end && day > draft.start && day < draft.end;

    const paint = () => {
      const total = daysInMonth(view.year, view.month);
      const lead = firstWeekday(view.year, view.month);
      monthLabel.textContent = new Intl.DateTimeFormat('th-TH', {
        month: 'long', year: 'numeric', timeZone: BANGKOK,
      }).format(new Date(Date.UTC(view.year, view.month - 1, 1, 5)));

      grid.replaceChildren();
      for (let i = 0; i < lead; i++) grid.append(el('span', 'arc-day is-blank'));

      for (let day = 1; day <= total; day++) {
        const value = iso({ year: view.year, month: view.month, day });
        const button = el('button', 'arc-day', String(day));
        button.type = 'button';
        button.dataset.date = value;
        button.setAttribute('aria-label', thaiDate(value, 'full'));
        const isToday = value === iso(today);
        if (isToday) button.classList.add('is-today');
        if (value === draft.start || value === draft.end) button.classList.add('is-edge');
        if (between(value)) button.classList.add('is-mid');
        button.setAttribute('aria-pressed', String(value === draft.start || value === draft.end));
        grid.append(button);
      }
      apply.disabled = !draft.start;
      presets.forEach((preset) => {
        preset.classList.toggle('is-active', preset.dataset.range === activePreset());
      });
    };

    const activePreset = () => {
      const { start, end } = draft;
      if (!start && !end) return 'all';
      const t = iso(today);
      if (start === t && end === t) return 'today';
      const week = new Date(Date.UTC(today.year, today.month - 1, today.day));
      week.setUTCDate(week.getUTCDate() - 6);
      const [y, m, d] = [week.getUTCFullYear(), week.getUTCMonth() + 1, week.getUTCDate()];
      if (start === iso({ year: y, month: m, day: d }) && end === t) return 'week';
      return '';
    };

    // Keep the popover inside the viewport: right-align it when the control sits near the
    // right edge, and flip it above the trigger when there is not enough room below.
    const align = () => {
      picker.removeAttribute('data-align');
      const width = Math.min(322, window.innerWidth - 32);
      const triggerBox = trigger.getBoundingClientRect();
      let left = triggerBox.left;
      if (left + width > window.innerWidth - 16) {
        picker.dataset.align = triggerBox.right - width < 12 ? 'center' : 'end';
        left = triggerBox.right - width;
      }
      const height = popover.offsetHeight || 380;
      if (triggerBox.bottom + 6 + height > window.innerHeight - 12) {
        // Not enough room below: open upwards, and if even that is tight, cap the height so
        // the calendar scrolls instead of running off the top of the screen.
        popover.dataset.flip = 'up';
        const room = triggerBox.top - 24;
        popover.style.maxHeight = room < height ? `${Math.max(180, room)}px` : '';
      } else {
        delete popover.dataset.flip;
        popover.style.maxHeight = '';
      }
    };

    const open = () => {
      draft = { ...selected };
      if (selected.start) {
        const [y, m] = selected.start.split('-').map(Number);
        view = { year: y, month: m };
      }
      paint();
      popover.hidden = false;
      align();
      trigger.setAttribute('aria-expanded', 'true');
      const first = popover.querySelector('.arc-day.is-edge, .arc-day.is-today, .arc-day:not(.is-blank)');
      first?.focus({ preventScroll: true });
      document.addEventListener('keydown', onKey, true);
      document.addEventListener('pointerdown', onOutside, true);
    };

    const close = (focusTrigger = true) => {
      popover.hidden = true;
      trigger.setAttribute('aria-expanded', 'false');
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onOutside, true);
      if (focusTrigger) trigger.focus({ preventScroll: true });
    };

    function onKey(event) {
      if (event.key === 'Escape') { event.preventDefault(); close(); }
      if (event.key !== 'Tab') return;
      const focusables = [...popover.querySelectorAll('button:not([disabled])')];
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
    function onOutside(event) {
      if (!picker.contains(event.target)) close(false);
    }

    trigger.addEventListener('click', () => (popover.hidden ? open() : close()));
    cancel?.addEventListener('click', () => close());
    apply?.addEventListener('click', () => {
      selected = { ...draft };
      syncLabel();
      close();
      picker.dispatchEvent(new CustomEvent('arc:range', { bubbles: true, detail: { ...selected } }));
    });

    picker.querySelector('.arc-calendar-prev')?.addEventListener('click', () => {
      view = view.month === 1 ? { year: view.year - 1, month: 12 } : { year: view.year, month: view.month - 1 };
      paint();
    });
    picker.querySelector('.arc-calendar-next')?.addEventListener('click', () => {
      view = view.month === 12 ? { year: view.year + 1, month: 1 } : { year: view.year, month: view.month + 1 };
      paint();
    });

    grid.addEventListener('click', (event) => {
      const button = event.target.closest('.arc-day[data-date]');
      if (!button) return;
      const value = button.dataset.date;
      // First click starts a range, second click closes it (or restarts if it is before the start).
      if (!draft.start || (draft.start && draft.end) || value < draft.start) draft = { start: value, end: null };
      else draft = { start: draft.start, end: value };
      paint();
    });

    presets.forEach((preset) => preset.addEventListener('click', () => {
      const t = iso(today);
      const range = preset.dataset.range;
      if (range === 'all') draft = { start: null, end: null };
      if (range === 'today') draft = { start: t, end: t };
      if (range === 'week') {
        const then = new Date(Date.UTC(today.year, today.month - 1, today.day));
        then.setUTCDate(then.getUTCDate() - 6);
        draft = {
          start: iso({ year: then.getUTCFullYear(), month: then.getUTCMonth() + 1, day: then.getUTCDate() }),
          end: t,
        };
        view = { year: today.year, month: today.month };
      }
      paint();
    }));

    syncLabel();
    picker.arcRange = () => ({ ...selected });
    picker.arcReset = () => { selected = { start: null, end: null }; syncLabel(); };
  }

  /* ------------------------------------------------------------- 4. table --- */
  // Renders leaderboard rows into a real <table>. On phones each row folds into a stacked card
  // (see the CSS); the head stays available to screen readers.
  function renderLeaderboardTable(panel, rows, cards, myId) {
    if (!panel) return;
    const cardMap = new Map((cards || []).map((card) => [String(card.player_id), card]));
    const table = el('table', 'arc-table');
    const head = el('thead');
    const headRow = el('tr');
    for (const [text, cls] of [['อันดับ', 'is-rank'], ['ผู้เล่น', ''], ['คะแนน', 'is-num']]) {
      const th = el('th', cls, text);
      th.scope = 'col';
      headRow.append(th);
    }
    head.append(headRow);

    const body = el('tbody');
    for (const row of rows) {
      const card = cardMap.get(String(row.player_id));
      const tr = el('tr');
      if (myId && String(row.player_id) === myId) tr.classList.add('is-mine');

      const rank = el('td', 'is-rank');
      const medal = Number(row.rank);
      const rankBadge = el('span', 'arc-rank', medal <= 3 ? `#${medal}` : String(medal));
      if (medal <= 3) rankBadge.classList.add(`is-top`);
      rank.append(rankBadge);

      const who = el('td', 'is-player');
      const avatar = el('span', 'arc-avatar');
      if (card?.avatar && window.arcadeAuth?.presetIconFor) avatar.innerHTML = window.arcadeAuth.presetIconFor(card.avatar);
      else avatar.innerHTML = window.arcadeIcons?.svg?.('user', 16) || '';
      avatar.setAttribute('aria-hidden', 'true');
      const ring = window.arcadeAuth?.frameRingFor?.(card?.frame) || '';
      if (ring) avatar.style.borderColor = ring;
      const name = el('span', 'arc-player-name', card?.nickname || 'ผู้เล่น Arcade');
      const inline = el('span', 'arc-player');
      inline.append(avatar, name);
      if (myId && String(row.player_id) === myId) inline.append(el('span', 'arc-me', 'ฉัน'));
      who.append(inline);

      const score = el('td', 'is-num', nf.format(Number(row.score || 0)));
      score.dataset.label = 'คะแนน';
      tr.append(rank, who, score);
      body.append(tr);
    }
    table.append(head, body);
    const wrap = el('div', 'arc-table-wrap');
    wrap.append(table);
    panel.replaceChildren(wrap);
  }

  /* ------------------------------------------------------------------ boot --- */
  function boot() {
    document.querySelectorAll('[data-tabs]').forEach(initTabs);
    document.querySelectorAll('[data-chips]').forEach(initChips);
    document.querySelectorAll('[data-picker]').forEach(initDateRange);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();

  window.arcadeUi = Object.freeze({
    initTabs: (root) => root && initTabs(root),
    initChips: (root) => root && initChips(root),
    initDateRange: (picker) => picker && initDateRange(picker),
    renderLeaderboardTable,
    thaiDate,
    bangkokToday,
    reducedMotion: () => reduceMotion.matches,
  });
})();
