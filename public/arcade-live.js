/* Christmas Office Arcade 2026 — the "not boring" layer (phase 12).
   Three small things that make the site feel alive instead of like a dashboard:

   1. Live rail  — Supabase Realtime on arcade_live_feed; a score, a coffee order, a new signup or
      someone hanging a bauble pops up as a card in the corner (max 3 at a time, silent if the
      browser asks for reduced motion).
   2. Office tree — one shared tree everyone decorates together, on the home page. Your own
      ornaments are highlighted; new ones arrive live.
   3. Gift box + badges — one box per Bangkok day (streak counted server-side), badges shown on the
      profile.

   Everything that changes state goes through a SECURITY DEFINER RPC, so nothing here can mint
   coins or decorations on its own. */
(() => {
  'use strict';
  const cfg = window.ARCADE_CONFIG;
  if (!cfg?.supabaseUrl) return;
  const STORE = 'christmasArcadeAuth.v1';
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)');

  function session() {
    const live = window.arcadeAuth?.getSession?.();
    if (live?.access_token) return live;
    try {
      const parsed = JSON.parse(sessionStorage.getItem(STORE) || 'null');
      return parsed?.access_token ? parsed : null;
    } catch { return null; }
  }

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // arcade-icons.js hydrates [data-icon] once at load; anything inserted later needs a nudge.
  function hydrate(node) {
    try { window.arcadeIcons?.hydrate?.(node || document); } catch { /* icons are optional */ }
  }

  function fmtTime(iso) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' });
  }

  async function rest(path, options = {}) {
    const current = session();
    const response = await fetch(`${cfg.supabaseUrl}${path}`, {
      method: options.method || 'GET',
      credentials: 'omit',
      cache: 'no-store',
      headers: {
        apikey: cfg.publishableKey,
        Authorization: `Bearer ${current?.access_token || cfg.publishableKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(options.headers || {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
    const text = await response.text();
    let payload = null;
    try { payload = text ? JSON.parse(text) : null; } catch { payload = null; }
    if (!response.ok) {
      const error = new Error(payload?.message || payload?.error || `HTTP ${response.status}`);
      error.status = response.status;
      error.code = payload?.code;
      throw error;
    }
    return payload;
  }

  /* ------------------------------------------------------- editable, JS-side copy ---
     Text this module builds itself (toasts, gift states, tree captions) still has to be editable
     from โหมดปรับปรุงแก้ไข, so it goes through window.arcadeT with a stable key. The editor
     replaces window.arcadeT once it has loaded the overrides; before that the default is used. */
  const T = {
    'live.treeEmpty': 'ยังไม่มีใครตกแต่งต้นไม้ — เริ่มแขวนชิ้นแรกเลย!',
    'live.treeCount': 'ต้นไม้ของออฟฟิศ · แขวนแล้ว {n}/60 ชิ้น',
    'live.treeLoginFirst': 'เข้าสู่ระบบก่อนจึงจะตกแต่งต้นไม้ได้',
    'live.treePlaced': 'แขวน{ornament}บนต้นไม้แล้ว · ทั้งออฟฟิศมี {n} ชิ้น',
    'live.treeFailed': 'วางของไม่สำเร็จ',
    'live.giftLoginFirst': 'เข้าสู่ระบบเพื่อเปิดกล่องวันละครั้ง',
    'live.giftTitle': 'กล่องของขวัญประจำวัน',
    'live.giftStreak': 'เปิดติดต่อกัน {streak} วัน · เปิดแล้วทั้งหมด {total} ครั้ง',
    'live.giftStreakShort': 'เปิดติดต่อกัน {streak} วัน',
    'live.giftPrompt': 'เปิดวันละครั้ง ได้ CC หรือป้ายพิเศษ',
    'live.giftOpen': 'เปิดกล่องของขวัญ',
    'live.giftOpened': 'วันนี้เปิดแล้ว · กลับมาพรุ่งนี้',
    'live.giftCoins': 'ได้ {coins} CC',
    'live.giftBadge': 'ได้ป้ายพิเศษ',
    'live.giftFail': 'เปิดกล่องไม่สำเร็จ',
  };
  /* The text registry. `_original` keeps the strings this file ships with, next to the
     `_defaults` map the page editor reads; `_retranslate()` re-applies overrides when a
     theme or language change asks for it. */
  const applyArcadeT = () => {
    // `_original` must exist before anything wraps arcadeT, or the wrapper would call itself.
    const existing = window.arcadeT || {};
    if (!existing._original) existing._original = Object.assign({}, T);
    if (!existing._defaults) existing._defaults = Object.assign({}, T);
    if (!window.arcadeT) {
      window.arcadeT = Object.assign((key, fallback) => {
        const table = window.arcadeT._original || T;
        return key && Object.prototype.hasOwnProperty.call(table, key) ? table[key] : (fallback ?? key);
      }, existing);
    }
    return window.arcadeT;
  };
  applyArcadeT();
  const t = (key) => {
    const raw = (window.arcadeT?.(key, T[key]) ?? T[key] ?? key);
    return raw;
  };

  /** Repaint every string this module owns (called by arcade-editor.js after a theme change). */
  function retranslate() {
    applyArcadeT();
    try { railHost?.replaceChildren?.(); } catch { /* nothing on screen */ }
    try { loadTree?.(); } catch { /* tree not mounted */ }
    try { paintGift?.(); } catch { /* gift box not mounted */ }
  }
  window.arcadeLive = Object.freeze({ retranslate, t });

  const fill = (template, vars) => String(template).replace(/\{(\w+)\}/g, (_, k) => (vars && k in vars ? String(vars[k]) : ''));

  /* ---------------------------------------------------------------- 1. live rail --- */
  const KIND_ICON = { score: 'trophy', order: 'cup', signup: 'user', tree: 'tree', badge: 'medal', level: 'gift' };
  let railHost = null;
  let railCount = 0;

  function railCard(row) {
    if (!railHost) return;
    const card = el('div', 'live-card');
    card.dataset.kind = row.kind || 'score';
    const ico = el('span', 'live-ico');
    ico.dataset.icon = KIND_ICON[row.kind] || 'sparkle';
    const copy = el('div', 'live-copy');
    copy.append(
      el('strong', '', row.message || 'มีกิจกรรมใหม่'),
      el('small', '', fmtTime(row.created_at)),
    );
    card.append(ico, copy);
    railHost.append(card);
    hydrate(card);
    railCount += 1;
    // Never let the corner turn into a wall: keep the three newest.
    while (railHost.children.length > 3) railHost.firstElementChild?.remove();
    if (!reduced?.matches) requestAnimationFrame(() => card.classList.add('is-in'));
    setTimeout(() => {
      card.classList.remove('is-in');
      setTimeout(() => card.remove(), 400);
    }, 9000);
  }

  async function startRail() {
    const current = session();
    if (!current?.access_token) { stopRail(); return; }
    if (railHost) return;
    railHost = el('div', 'live-rail');
    railHost.id = 'liveRail';
    railHost.setAttribute('aria-live', 'polite');
    railHost.setAttribute('aria-label', 'กิจกรรมสด');
    document.body.append(railHost);

    // Seed with what just happened so the rail is never empty for a visitor arriving mid-party.
    try {
      const rows = await rest('/rest/v1/arcade_live_feed?select=kind,message,created_at&order=id.desc&limit=3');
      [...(rows || [])].reverse().forEach((row) => railCard(row));
    } catch { /* an empty rail is fine */ }

    try {
      const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
      const client = createClient(cfg.supabaseUrl, cfg.publishableKey, {
        auth: { persistSession: false, autoRefreshToken: false },
        realtime: { params: { eventsPerSecond: 4 } },
      });
      const channel = client.channel('arcade-live-feed')
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'arcade_live_feed' }, (payload) => railCard(payload.new))
        .subscribe();
      railChannel = { client, channel };
    } catch (error) {
      // No CDN (offline, or a strict CSP): fall back to polling the feed every 15 s.
      console.warn('[live] realtime unavailable, polling instead', error?.message);
      railTimer = setInterval(async () => {
        if (!session()?.access_token) return;
        try {
          const rows = await rest('/rest/v1/arcade_live_feed?select=id,kind,message,created_at&order=id.desc&limit=1');
          const latest = rows?.[0];
          if (latest && latest.id !== railSeen) {
            if (railSeen !== undefined) railCard(latest);
            railSeen = latest.id;
          }
        } catch { /* ignore */ }
      }, 15000);
    }
  }

  let railChannel = null;
  let railTimer = null;
  let railSeen;

  function stopRail() {
    if (railHost) { railHost.remove(); railHost = null; }
    if (railTimer) { clearInterval(railTimer); railTimer = null; }
    if (railChannel) {
      try { railChannel.client.removeChannel(railChannel.channel); } catch { /* ignore */ }
      railChannel = null;
    }
  }

  /* ------------------------------------------------------------- 2. office tree --- */
  const ORNAMENTS = [
    { key: 'star', label: 'ดาว', icon: 'star' },
    { key: 'ball', label: 'ลูกบอล', icon: 'wheel' },
    { key: 'candy', label: 'ลูกกวาด', icon: 'sparkle' },
    { key: 'light', label: 'ไฟกระพริบ', icon: 'sun' },
    { key: 'bell', label: 'กระดิ่ง', icon: 'bell' },
    { key: 'gift', label: 'ของขวัญ', icon: 'gift' },
  ];
  // Where the 60 ornaments hang on the drawn tree (percent of the stage box).
  function slotPosition(slot) {
    const rows = [
      { y: 17, from: 44, to: 56, n: 1 },
      { y: 27, from: 39, to: 61, n: 2 },
      { y: 37, from: 34, to: 66, n: 3 },
      { y: 47, from: 29, to: 71, n: 4 },
      { y: 57, from: 24, to: 76, n: 5 },
      { y: 67, from: 19, to: 81, n: 6 },
      { y: 77, from: 15, to: 85, n: 7 },
      { y: 87, from: 11, to: 89, n: 8 },
    ];
    let index = slot;
    for (const row of rows) {
      if (index < row.n) {
        const step = row.n === 1 ? 0 : (row.to - row.from) / (row.n - 1);
        // Stagger so ornaments do not line up like a grid.
        const offset = (row.y % 10 === 7 ? step * 0.35 : 0) % step || 0;
        return { x: row.from + step * index + (row.n === 1 ? 0 : offset), y: row.y };
      }
      index -= row.n;
    }
    return { x: 50, y: 90 };
  }

  let treeHost = null;
  let treeWatcher = null;

  function paintTree(decorations, mineId) {
    if (!treeHost) return;
    const stage = el('div', 'tree-stage');
    const layer = el('div', 'tree-layer');
    const art = el('div', 'tree-art');
    art.setAttribute('aria-hidden', 'true');
    art.innerHTML = `
      <svg viewBox="0 0 200 260" role="presentation">
        <defs>
          <linearGradient id="treeGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#2f7a53"/><stop offset="1" stop-color="#14432f"/>
          </linearGradient>
        </defs>
        <rect x="92" y="228" width="16" height="26" rx="3" fill="#6b4a2f"/>
        <polygon points="100,10 150,80 50,80" fill="url(#treeGrad)"/>
        <polygon points="100,55 162,140 38,140" fill="url(#treeGrad)"/>
        <polygon points="100,105 176,205 24,205" fill="url(#treeGrad)"/>
        <ellipse cx="100" cy="238" rx="58" ry="8" fill="#000" opacity=".12"/>
      </svg>`;
    layer.append(art);

    for (const item of decorations) {
      const pos = slotPosition(item.slot);
      const node = el('span', 'tree-orn');
      node.dataset.ornament = item.ornament;
      node.style.left = `${pos.x}%`;
      node.style.top = `${pos.y}%`;
      node.dataset.icon = (ORNAMENTS.find((o) => o.key === item.ornament) || ORNAMENTS[0]).icon;
      if (item.player_id && mineId && item.player_id === mineId) node.classList.add('is-mine');
      if (item.created_at && Date.now() - Date.parse(item.created_at) < 3600000) node.classList.add('is-new');
      node.title = `${(ORNAMENTS.find((o) => o.key === item.ornament) || {}).label || ''}${item.player_id === mineId ? ' (ของคุณ)' : ''}`;
      layer.append(node);
    }
    stage.append(layer);

    hydrate(stage);
    const count = decorations.length;
    const legend = el('p', 'tree-count', count
      ? fill(t('live.treeCount'), { n: count })
      : t('live.treeEmpty'));
    const wrap = el('div', 'tree-wrap');
    wrap.append(stage, legend);
    return wrap;
  }

  async function loadTree() {
    if (!treeHost) return;
    const current = session();
    try {
      const rows = await rest('/rest/v1/arcade_tree_decorations?select=player_id,ornament,slot,created_at&order=id.asc&limit=60');
      const mineId = current?.user?.id || null;
      const painted = paintTree(rows || [], mineId);
      const old = treeHost.querySelector('.tree-wrap');
      if (old) old.replaceWith(painted); else treeHost.append(painted);
      paintTreeButtons(rows || [], mineId);
    } catch {
      const old = treeHost.querySelector('.tree-count');
      if (old) old.textContent = 'โหลดต้นไม้ไม่สำเร็จ';
    }
  }

  function paintTreeButtons(rows, mineId) {
    const rail = treeHost?.querySelector('.tree-picker');
    if (!rail) return;
    const mine = new Set((rows || []).filter((r) => r.player_id === mineId).map((r) => r.ornament));
    rail.replaceChildren();
    for (const ornament of ORNAMENTS) {
      const placed = mine.has(ornament.key);
      const button = el('button', 'tree-pick');
      button.type = 'button';
      button.disabled = placed || !mineId;
      button.dataset.placed = String(placed);
      const ico = el('span');
      ico.dataset.icon = ornament.icon;
      button.append(ico, el('span', '', placed ? `${ornament.label} ✓` : ornament.label));
      button.addEventListener('click', () => placeOrnament(ornament, button));
      rail.append(button);
    }
    hydrate(rail);
  }

  async function placeOrnament(ornament, button) {
    if (!session()?.access_token) {
      railToast(t('live.treeLoginFirst'));
      return;
    }
    button.disabled = true;
    try {
      const result = await rest('/rest/v1/rpc/arcade_decorate_tree', { method: 'POST', body: { p_ornament: ornament.key } });
      railToast(fill(t('live.treePlaced'), { ornament: ornament.label, n: result?.total ?? '' }));
      await loadTree();
    } catch (error) {
      railToast(error.message || t('live.treeFailed'), true);
      button.disabled = false;
    }
  }

  function railToast(text, isError) {
    const node = el('div', `live-toast${isError ? ' is-error' : ''}`, text);
    document.body.append(node);
    requestAnimationFrame(() => node.classList.add('is-in'));
    setTimeout(() => { node.classList.remove('is-in'); setTimeout(() => node.remove(), 300); }, 3200);
  }

  function mountTree() {
    if (treeHost || !document.getElementById('homeSignedIn')) return;
    treeHost = document.createElement('section');
    treeHost.className = 'panel tree-panel';
    treeHost.id = 'officeTreePanel';
    treeHost.append(
      el('h3', '', 'ต้นคริสต์มาสของออฟฟิศ'),
      el('p', 'sub', 'ทุกคนช่วยกันตกแต่งต้นเดียว · แขวนได้คนละชิ้นต่อของตกแต่งหนึ่งอย่าง'),
    );
    const picker = el('div', 'tree-picker');
    treeHost.append(picker);
    const anchor = document.getElementById('homeSignedIn');
    anchor.insertBefore(treeHost, anchor.querySelector('.section-head'));
    loadTree();
    // Realtime: someone else's bauble appears without a refresh.
    watchTree();
  }

  async function watchTree() {
    if (treeWatcher) return;
    try {
      const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
      const client = createClient(cfg.supabaseUrl, cfg.publishableKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const channel = client.channel('arcade-office-tree')
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'arcade_tree_decorations' }, () => loadTree())
        .subscribe();
      treeWatcher = { client, channel };
    } catch {
      // No CDN: refresh on an interval while the page is open.
      treeWatcher = { timer: setInterval(loadTree, 20000) };
    }
  }

  /* --------------------------------------------------------- 3. gift box + badges --- */
  async function loadGift() {
    const host = document.getElementById('giftBoxPanel');
    if (!host) return;
    const current = session();
    if (!current?.access_token) {
      host.replaceChildren(
        el('h3', '', t('live.giftTitle')),
        el('p', 'sub', t('live.giftLoginFirst')),
      );
      return;
    }
    try {
      const [state, badges] = await Promise.all([
        rest(`/rest/v1/arcade_gift_state?select=last_opened_on,streak,total_opened&player_id=eq.${encodeURIComponent(current.user.id)}&limit=1`).catch(() => []),
        rest(`/rest/v1/arcade_badges?select=badge,earned_at&player_id=eq.${encodeURIComponent(current.user.id)}&order=earned_at.desc&limit=24`).catch(() => []),
      ]);
      paintGift(host, state?.[0] || null, badges || []);
    } catch {
      host.replaceChildren(el('h3', '', 'กล่องของขวัญประจำวัน'), el('p', 'sub', 'โหลดสถานะกล่องไม่สำเร็จ'));
    }
  }

  function paintGift(host, state, badges) {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
    const openedToday = state?.last_opened_on === today;
    host.replaceChildren(
      el('h3', '', t('live.giftTitle')),
      el('p', 'sub', state?.streak
        ? fill(t('live.giftStreak'), { streak: state.streak, total: state.total_opened })
        : t('live.giftPrompt')),
    );
    const box = el('button', 'gift-box');
    box.type = 'button';
    box.disabled = openedToday;
    box.dataset.opened = String(openedToday);
    const ico = el('span', 'gift-box-ico');
    ico.dataset.icon = 'gift';
    box.append(ico, el('span', '', openedToday ? t('live.giftOpened') : t('live.giftOpen')));
    box.addEventListener('click', () => openGift(box));
    host.append(box);
    hydrate(box);

    if (badges.length) {
      const wrap = el('div', 'badge-row');
      for (const item of badges) {
        const chip = el('span', 'badge-chip', BADGE_LABEL[item.badge] || item.badge);
        chip.dataset.badge = item.badge;
        wrap.append(chip);
      }
      host.append(wrap);
    }
  }

  const BADGE_LABEL = {
    'first-gift': 'เปิดกล่องครั้งแรก',
    'streak-3': 'เปิดกล่อง 3 วันติด',
    'lucky-box': 'กล่องนำโชค',
  };

  async function openGift(button) {
    button.disabled = true;
    try {
      const result = await rest('/rest/v1/rpc/arcade_open_gift', { method: 'POST', body: {} });
      button.dataset.opened = 'true';
      const prize = result?.coins > 0 ? fill(t('live.giftCoins'), { coins: result.coins }) : t('live.giftBadge');
      button.replaceChildren(el('span', 'gift-box-ico'), el('span', '', `🎉 ${prize}`));
      railToast(`${prize} · ${fill(t('live.giftStreakShort'), { streak: result?.streak ?? 1 })}`);
      document.dispatchEvent(new CustomEvent('arc:coins-changed'));
      await loadGift();
    } catch (error) {
      railToast(error.message || t('live.giftFail'), true);
      button.disabled = false;
    }
  }

  /* ------------------------------------------------------------------- boot --- */
  function boot() {
    const auth = document.documentElement.dataset.auth;
    loadGift();
    if (auth === 'in') {
      startRail();
      mountTree();
    } else {
      stopRail();
      if (treeHost) { treeHost.remove(); treeHost = null; }
    }
  }

  // arcade-auth.js flips <html data-auth>; there is no event, so watch the attribute.
  new MutationObserver(boot).observe(document.documentElement, { attributes: true, attributeFilter: ['data-auth'] });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
