(() => {
  'use strict';
  const cfg = window.ARCADE_CONFIG;
  const page = document.getElementById('page-profile');
  const profileCard = page?.querySelector('.profile-card');
  if (!cfg?.supabaseUrl || !cfg?.publishableKey || !page || !profileCard) return;

  const STORE = 'christmasArcadeAuth.v1';
  const originPath = `${location.origin}${location.pathname}`;
  let session = null;
  let mode = 'signin';
  let busy = false;

  const css = document.createElement('style');
  css.textContent = `
    #arcadeAuthPanel{margin-top:14px}
    #arcadeAuthPanel .auth-box{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:clamp(16px,3vw,24px);box-shadow:none}
    #arcadeAuthPanel .auth-title{margin:0 0 8px;color:var(--ink);font-size:15px;font-weight:500}
    #arcadeAuthPanel .auth-copy,#arcadeAuthPanel .auth-note{color:var(--ink-2);line-height:1.65;font-size:13px;margin:0 0 16px}
    #arcadeAuthPanel .auth-tabs{display:flex;gap:0;margin:0 0 16px;border-bottom:1px solid rgba(255,255,255,.09)}
    #arcadeAuthPanel .auth-tab{border:0;border-bottom:2px solid transparent;background:none;color:var(--ink-3);border-radius:0;padding:8px 14px;margin-bottom:-1px;cursor:pointer;font:inherit;font-size:13px}
    #arcadeAuthPanel .auth-tab[aria-pressed="true"]{background:none;color:var(--ink);border-color:transparent;border-bottom-color:#c9a961}
    #arcadeAuthPanel .auth-field{display:grid;gap:6px;margin:16px 0;color:var(--ink-2);font-weight:500;font-size:13px}
    #arcadeAuthPanel input{box-sizing:border-box;width:100%;min-height:40px;border:1px solid var(--line-2);border-radius:8px;padding:8px 12px;background:var(--sunken);color:var(--ink);font:inherit;font-size:14px;font-weight:400}
    #arcadeAuthPanel input:focus{outline:none;border-color:#c9a961}
    #arcadeAuthPanel .auth-actions{display:flex;gap:10px;flex-wrap:wrap;margin-top:16px}
    #arcadeAuthPanel .auth-actions button{font:inherit;cursor:pointer}
    #arcadeAuthPanel .auth-secondary{border:1px solid var(--line-2);background:transparent;color:var(--ink-2);border-radius:8px;padding:9px 14px}
    #arcadeAuthPanel .auth-message{min-height:1.6em;margin:12px 0 0;color:var(--ink-2);font-size:13px;line-height:1.55}
    #arcadeAuthPanel .auth-message[data-kind="error"]{color:#e8897f}
    #arcadeAuthPanel .auth-message[data-kind="success"]{color:#6fbf9a}
    #arcadeAuthPanel .auth-privacy{font-size:12px;color:var(--ink-3);line-height:1.6;margin:12px 0}
    #arcadeAuthPanel .auth-profile{display:grid;grid-template-columns:1fr auto;gap:14px;align-items:center}
    #arcadeAuthPanel .auth-profile h3{margin:0;color:var(--ink);font-size:16px;font-weight:500}
    #arcadeAuthPanel .auth-profile p{margin:4px 0;color:var(--ink-2);font-size:13px}
    #arcadeAuthPanel .auth-actions .auth-danger{border-color:rgba(232,137,127,.35);color:#e8897f}
    #arcadeAuthPanel [hidden]{display:none!important}
    #page-wallet .cc-history{list-style:none;padding:0;margin:0;display:grid;gap:0}
    #page-wallet .cc-history-item{display:flex;justify-content:space-between;gap:16px;padding:12px 0;border-bottom:1px solid rgba(255,255,255,.09)}
    #page-wallet .cc-history-item:last-child{border-bottom:0}
    #page-wallet .cc-history-item p{margin:2px 0 0;color:var(--ink-3);font-size:13px}
    #page-wallet .cc-positive{color:#6fbf9a;font-weight:500;font-variant-numeric:tabular-nums}
    #page-wallet .cc-negative{color:#e8897f;font-weight:500;font-variant-numeric:tabular-nums}
    .nav-count{margin-left:auto;min-width:16px;padding:0;border-radius:0;background:none;color:var(--ink-3);font-size:12px;font-weight:500;text-align:right;font-variant-numeric:tabular-nums}
    .nav-count[hidden]{display:none}
  `;
  document.head.append(css);

  const hiddenStyle = document.createElement('style');
  hiddenStyle.textContent = '#page-profile [hidden]{display:none!important}';
  document.head.append(hiddenStyle);
  const oldBanner = page.querySelector('.service-banner');
  if (oldBanner) oldBanner.hidden = true;
  const panel = document.createElement('div');
  panel.id = 'arcadeAuthPanel';
  panel.innerHTML = `
    <div class="auth-box">
      <h2 class="auth-title">บัญชี Arcade</h2>
      <p class="auth-copy">เข้าสู่ระบบเพื่อใช้โปรไฟล์ออนไลน์ของคุณ อีเมลใช้สำหรับยืนยันและเข้าสู่ระบบเท่านั้น ชื่อเล่นอาจแสดงบนตารางคะแนน</p>
      <div class="auth-tabs" role="group" aria-label="เลือกการใช้งานบัญชี">
        <button class="auth-tab" type="button" data-mode="signin" aria-pressed="true">เข้าสู่ระบบ</button>
        <button class="auth-tab" type="button" data-mode="signup" aria-pressed="false">สร้างบัญชี</button>
      </div>
      <form id="arcadeAuthForm" novalidate>
        <label class="auth-field">อีเมล
          <input id="arcadeAuthEmail" name="email" type="email" inputmode="email" autocomplete="email" maxlength="254" required>
        </label>
        <label class="auth-field">รหัสผ่าน
          <input id="arcadeAuthPassword" name="password" type="password" autocomplete="current-password" maxlength="72" required>
        </label>
        <p class="auth-privacy" id="arcadeSignupNote" hidden>เมื่อสร้างบัญชี ระบบจะส่งอีเมลยืนยันก่อนใช้งาน รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร · เราเก็บเฉพาะอีเมล ชื่อเล่น และประวัติการเล่น/แลกรางวัลเพื่อให้บริการนี้ ชื่อเล่นของคุณจะแสดงบนตารางคะแนนต่อผู้เล่นที่เข้าสู่ระบบด้วยกัน (ไม่แสดงอีเมล) และคุณแก้ไขชื่อเล่นได้ตลอด · Christmas Coins เป็นเหรียญเสมือนไม่มีมูลค่าเป็นเงินจริง · ต้องการลบข้อมูลให้ติดต่อผู้ดูแลงาน</p>
        <div class="auth-actions">
          <button class="btn btn-primary" id="arcadeAuthSubmit" type="submit">เข้าสู่ระบบ</button>
          <button class="auth-secondary" id="arcadeForgotPassword" type="button">ลืมรหัสผ่าน</button>
        </div>
      </form>
      <p class="auth-message" id="arcadeAuthMessage" role="status" aria-live="polite"></p>
      <div id="arcadeSignedIn" hidden></div>
    </div>`;
  profileCard.insertAdjacentElement('afterend', panel);

  const form = panel.querySelector('#arcadeAuthForm');
  const emailInput = panel.querySelector('#arcadeAuthEmail');
  const passwordInput = panel.querySelector('#arcadeAuthPassword');
  const submitButton = panel.querySelector('#arcadeAuthSubmit');
  const forgotButton = panel.querySelector('#arcadeForgotPassword');
  const message = panel.querySelector('#arcadeAuthMessage');
  const signupNote = panel.querySelector('#arcadeSignupNote');
  const signedIn = panel.querySelector('#arcadeSignedIn');
  const tabs = [...panel.querySelectorAll('[data-mode]')];
  const walletPage = document.getElementById('page-wallet');
  const walletBalance = walletPage?.querySelector('.wallet-balance');
  const walletNote = walletPage?.querySelector('.wallet-card .muted');
  const walletHistory = walletPage?.querySelector('.panel');
  const walletHistoryDefault = walletHistory?.innerHTML || '';

  const listeners = new Set();
  function notifyDataChanged(kind) {
    for (const fn of listeners) { try { fn(kind); } catch { /* listener errors must never break auth */ } }
  }
  function setMessage(text, kind = '') {
    message.textContent = text;
    message.dataset.kind = kind;
  }
  function safeSession() {
    try { return JSON.parse(sessionStorage.getItem(STORE) || 'null'); } catch { return null; }
  }
  function saveSession(value) {
    session = value;
    try { sessionStorage.setItem(STORE, JSON.stringify(value)); }
    catch { setMessage('เบราว์เซอร์ไม่อนุญาตให้เก็บเซสชัน กรุณาเปิดใช้งาน session storage แล้วลองใหม่', 'error'); }
  }
  function clearSession() {
    session = null;
    try { sessionStorage.removeItem(STORE); } catch {}
  }
  function authHeaders(token) {
    const headers = { apikey: cfg.publishableKey, Accept: 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    return headers;
  }
  async function request(path, { method = 'GET', body, token, headers = {} } = {}) {
    const response = await fetch(`${cfg.supabaseUrl}${path}`, {
      method,
      credentials: 'omit',
      cache: 'no-store',
      headers: { ...authHeaders(token), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    let payload = null;
    try { payload = await response.json(); } catch {}
    if (!response.ok) {
      const error = new Error('request_failed');
      error.status = response.status;
      error.code = payload?.error_code || payload?.code || payload?.error || '';
      throw error;
    }
    return payload;
  }
  function friendlyError(error, action) {
    if (error?.name === 'TypeError') return 'เชื่อมต่อบริการไม่ได้ กรุณาตรวจอินเทอร์เน็ตแล้วลองอีกครั้ง';
    if (error?.status === 429) return 'มีคำขอมากเกินไป กรุณารอสักครู่แล้วลองใหม่';
    if (action === 'signin' && error?.status === 400) return 'อีเมลหรือรหัสผ่านไม่ถูกต้อง หรือบัญชียังไม่ได้ยืนยันอีเมล';
    if (action === 'signup' && error?.status === 429) return 'ส่งอีเมลยืนยันถี่เกินไป กรุณารอสักครู่';
    if (action === 'signup' && error?.status === 422) return 'ข้อมูลสมัครไม่ผ่านเงื่อนไข กรุณาตรวจอีเมลและรหัสผ่าน';
    if (error?.status === 401) return 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่';
    if (action === 'profile' && error?.status === 403) return 'ไม่สามารถแก้ไขโปรไฟล์นี้ได้';
    return 'ทำรายการไม่สำเร็จ กรุณาตรวจข้อมูลและลองอีกครั้ง';
  }
  function setMode(next) {
    mode = next === 'signup' ? 'signup' : 'signin';
    tabs.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.mode === mode)));
    signupNote.hidden = mode !== 'signup';
    passwordInput.autocomplete = mode === 'signup' ? 'new-password' : 'current-password';
    passwordInput.minLength = mode === 'signup' ? 8 : 6;
    submitButton.textContent = mode === 'signup' ? 'สร้างบัญชี' : 'เข้าสู่ระบบ';
    forgotButton.hidden = mode === 'signup';
    setMessage('');
  }
  function I(name, size) { return window.arcadeIcons ? window.arcadeIcons.svg(name, size) : ''; }
  function make(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }
  function resetWallet() {
    if (walletBalance) walletBalance.textContent = '— CC';
    if (walletNote) walletNote.textContent = 'ต้องเข้าสู่ระบบเพื่อดูยอดที่ยืนยันจากเซิร์ฟเวอร์';
    if (walletHistory) walletHistory.innerHTML = walletHistoryDefault;
  }
  async function loadWallet(current) {
    if (!walletBalance || !walletNote || !walletHistory || !current?.user?.id) return;
    try {
      const transactions = [];
      const pageSize = 500;
      for (let pageNo = 0; pageNo <= 20; pageNo++) {
        const offset = pageNo * pageSize;
        const rows = await request(`/rest/v1/coin_transactions?select=delta_cc,transaction_type,description_th,created_at&player_id=eq.${encodeURIComponent(current.user.id)}&order=created_at.desc`, {
          token: current.access_token,
          headers: { Range: `${offset}-${offset + pageSize - 1}`, 'Range-Unit': 'items' },
        });
        if (!Array.isArray(rows)) throw new Error('ledger-response');
        transactions.push(...rows);
        if (rows.length < pageSize) break;
        if (pageNo === 20) throw new Error('ledger-page-limit');
      }
      const balance = transactions.reduce((sum, tx) => sum + Number(tx.delta_cc || 0), 0);
      if (!Number.isSafeInteger(balance)) throw new Error('ledger-total-range');
      walletBalance.textContent = `${new Intl.NumberFormat('th-TH').format(balance)} CC`;
      walletNote.textContent = 'ยอดคำนวณจากบัญชีแยกประเภทของคุณ · CC ไม่มีมูลค่าเป็นเงินจริง';
      walletHistory.replaceChildren();
      walletHistory.append(make('h3', '', 'ประวัติรายการ'));
      if (!transactions.length) {
        const empty = make('div', 'empty-state');
        empty.append(make('div', 'empty-ico', I('coin')));
        empty.append(make('strong', '', 'ยังไม่มีรายการ Christmas Coins'));
        empty.append(make('p', '', 'ยอดคงเหลือจากรายการที่บันทึกไว้คือ 0 CC'));
        walletHistory.append(empty);
        return;
      }
      const labels = { game_reward: 'รางวัลจากเกม', daily_login: 'รางวัลล็อกอิน', mission_reward: 'รางวัลภารกิจ', achievement_reward: 'รางวัลความสำเร็จ', event_reward: 'รางวัลกิจกรรม', reward_purchase: 'แลกรางวัล', refund: 'คืนเหรียญ', admin_adjustment: 'ปรับยอดโดยผู้ดูแล' };
      const list = make('ul', 'cc-history');
      for (const tx of transactions.slice(0, 20)) {
        const item = make('li', 'cc-history-item');
        const details = document.createElement('div');
        details.append(make('strong', '', tx.description_th || labels[tx.transaction_type] || 'รายการ Christmas Coins'));
        const when = tx.created_at ? new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Bangkok' }).format(new Date(tx.created_at)) : '';
        details.append(make('p', '', when));
        const delta = Number(tx.delta_cc || 0);
        item.append(details, make('span', delta >= 0 ? 'cc-positive' : 'cc-negative', `${delta > 0 ? '+' : ''}${new Intl.NumberFormat('th-TH').format(delta)} CC`));
        list.append(item);
      }
      walletHistory.append(list);
    } catch {
      walletBalance.textContent = '— CC';
      walletNote.textContent = 'โหลดบัญชีแยกประเภทยังไม่สำเร็จ จึงไม่แสดงยอดคาดเดา';
      walletHistory.replaceChildren();
      walletHistory.append(make('div', 'empty-state', 'ยังโหลดประวัติรายการไม่ได้ กรุณาลองใหม่ภายหลัง'));
    }
  }
  const playHistory = make('section', 'panel');
  playHistory.id = 'arcadePlayHistory';
  playHistory.setAttribute('aria-label', 'ประวัติการเล่นของฉัน');
  playHistory.setAttribute('aria-live', 'polite');
  page.append(playHistory);
  function historyMessage(message) {
    playHistory.replaceChildren(make('h3', '', 'ประวัติการเล่นของฉัน'), make('p', 'muted', message));
  }
  async function loadPlayHistory(current) {
    historyMessage('กำลังโหลดประวัติจากเซิร์ฟเวอร์…');
    try {
      const rows = await request(`/rest/v1/game_sessions?select=game_id,status,started_at,completed_at&player_id=eq.${encodeURIComponent(current.user.id)}&order=started_at.desc,id.desc&limit=20`, { token: current.access_token });
      if (session?.access_token !== current.access_token) return;
      if (!Array.isArray(rows)) throw new Error('history-response');
      historyMessage(rows.length ? '20 รายการล่าสุดหรือน้อยกว่า · อ่านอย่างเดียว · ไม่ใช่ผลคะแนนหรือการยืนยันรับเหรียญ' : 'ยังไม่มีประวัติการเล่นที่บันทึกบนเซิร์ฟเวอร์');
      const labels = { active: 'เริ่มเซสชันแล้ว', completed: 'จบเซสชันแล้ว', expired: 'เซสชันหมดอายุ', abandoned: 'ยกเลิกเซสชัน' };
      const list = make('ul', 'list');
      list.style.cssText = 'list-style:none;padding:0';
      for (const row of rows) {
        const item = make('li', 'list-row');
        item.dataset.rewardId = reward.id;
        const copy = make('div', 'list-copy');
        copy.append(make('strong', '', `รหัสเกม: ${row.game_id}`));
        const date = new Date(row.started_at);
        const when = Number.isNaN(date.getTime()) ? 'ไม่ทราบเวลา' : new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Bangkok' }).format(date);
        copy.append(make('small', '', `${labels[row.status] || 'ไม่ทราบสถานะ'} · ${when} (กรุงเทพฯ)`));
        item.append(copy);
        list.append(item);
      }
      if (rows.length) playHistory.append(list);
    } catch {
      if (session?.access_token === current.access_token) historyMessage('โหลดประวัติไม่ได้ กรุณาลองเข้าสู่ระบบใหม่ภายหลัง · ไม่ได้หมายความว่าไม่มีรายการ');
    }
  }
  // ---- Read-only leaderboard binding (phase 4). Never writes; never invents data. ----
  const leaderboardPage = document.getElementById('page-leaderboard');
  const leaderboardPanel = leaderboardPage?.querySelector('.panel');
  const leaderboardChips = leaderboardPage ? [...leaderboardPage.querySelectorAll('#leaderFilters .filter-chip')] : [];
  const PERIOD_BY_LABEL = [['โดยรวม','overall'],['วันนี้','daily'],['สัปดาห์นี้','weekly']];
  let leaderboardPeriod = 'overall';
  function leaderboardMessage(title, detail) {
    if (!leaderboardPanel) return;
    const empty = make('div', 'empty-state');
    empty.append(make('div', 'empty-ico', I('trophy')));
    empty.append(make('strong', '', title));
    empty.append(make('p', '', detail));
    leaderboardPanel.replaceChildren(empty);
  }
  function renderLeaderboardRows(rows, cards, periodLabel) {
    if (!leaderboardPanel) return;
    const wrap = document.createElement('div');
    if (periodLabel) wrap.append(make('p', 'muted', periodLabel));
    const list = make('ul', 'list');
    list.style.cssText = 'list-style:none;padding:0';
    const cardMap = new Map((cards || []).map(card => [String(card.player_id), card]));
    for (const row of rows) {
      const card = cardMap.get(String(row.player_id));
      const item = make('li', 'list-row');
      item.append(make('div', 'list-icon', `#${row.rank}`));
      const copy = make('div', 'list-copy');
      copy.append(make('strong', '', `${card?.nickname || 'ผู้เล่น Arcade'}`));
      copy.append(make('small', '', `${new Intl.NumberFormat('th-TH').format(Number(row.score || 0))} แต้ม`));
      item.append(copy);
      list.append(item);
    }
    wrap.append(list);
    leaderboardPanel.replaceChildren(wrap);
  }
  async function fetchSnapshots(period, current) {
    const base = `/rest/v1/leaderboard_snapshots?select=player_id,rank,score,period_start,period_end,game_id&order=rank.asc&limit=20`;
    if (period === 'overall') {
      // Overall snapshots are expected as a single set; rows mix safely because order=rank.asc&limit=20.
      return request(`${base}&period_type=eq.overall`, { token: current.access_token });
    }
    const latest = await request(`/rest/v1/leaderboard_snapshots?select=period_start&period_type=eq.${encodeURIComponent(period)}&period_start=not.is.null&order=period_start.desc&limit=1`, { token: current.access_token });
    const periodStart = Array.isArray(latest) && latest[0]?.period_start;
    if (!periodStart) return [];
    const rows = await request(`${base}&period_type=eq.${encodeURIComponent(period)}&period_start=eq.${encodeURIComponent(periodStart)}`, { token: current.access_token });
    return Array.isArray(rows) ? rows.map(row => ({ ...row, __periodStart: periodStart })) : rows;
  }
  /* The nickname shown on the board is the player's own public display name. If the public-card
     function is unavailable, fall back to the caller's OWN profile row only — never to other
     players' profiles, and never to a guessed name. Unresolved rows show as "ผู้เล่น". */
  async function fallbackCards(ids, current) {
    const mine = [];
    if (ids.includes(current.user.id)) {
      try {
        const rows = await request(`/rest/v1/profiles?select=user_id,nickname,avatar&user_id=eq.${encodeURIComponent(current.user.id)}&limit=1`, { token: current.access_token });
        if (Array.isArray(rows) && rows[0]) mine.push({ player_id: rows[0].user_id, nickname: rows[0].nickname, avatar: rows[0].avatar });
      } catch { /* stay unresolved */ }
    }
    return mine;
  }
  async function loadLeaderboard(current, period = leaderboardPeriod) {
    if (!leaderboardPanel) return;
    leaderboardPeriod = period;
    if (!current?.access_token || !current.user?.id) {
      leaderboardMessage('ต้องเข้าสู่ระบบก่อน', 'ตารางคะแนนอ่านจากเซิร์ฟเวอร์และแสดงเฉพาะผู้เล่นที่เข้าสู่ระบบ · CC ไม่มีมูลค่าเป็นเงินจริง');
      return;
    }
    leaderboardMessage('กำลังโหลดอันดับจริง…', 'อ่านข้อมูลอย่างเดียวจาก leaderboard snapshots');
    try {
      const rows = await fetchSnapshots(period, current);
      if (session?.access_token !== current.access_token) return;
      if (!Array.isArray(rows)) throw new Error('leaderboard-response');
      if (!rows.length) { leaderboardMessage('ยังไม่มีคะแนนจัดอันดับในรอบนี้', 'ระบบยังไม่สร้าง snapshot จากคะแนนจริง · หน้านี้จะไม่แสดงอันดับตัวอย่าง'); return; }
      const ids = [...new Set(rows.map(row => row.player_id))];
      let cards = [];
      try {
        // Public cards expose nickname + avatar only, never emails or profile rows.
        cards = await request('/rest/v1/rpc/arcade_public_player_cards', { method: 'POST', token: current.access_token, body: { p_player_ids: ids } });
        if (!Array.isArray(cards) || !cards.length) cards = await fallbackCards(ids, current);
      } catch { cards = await fallbackCards(ids, current); }
      if (session?.access_token !== current.access_token) return;
      const rawStart = rows[0]?.__periodStart || rows[0]?.period_start;
      const periodLabel = rawStart ? `รอบ: ${new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium', timeZone: 'Asia/Bangkok' }).format(new Date(rawStart))} (เวลาไทย) · อัปเดตทันทีหลังจบรอบ · อ่านอย่างเดียว` : 'รอบสะสม · อัปเดตทันทีหลังจบรอบ · อ่านอย่างเดียว';
      renderLeaderboardRows(rows, Array.isArray(cards) ? cards : [], periodLabel);
    } catch {
      if (session?.access_token === current.access_token) leaderboardMessage('โหลดตารางคะแนนไม่ได้', 'อ่านข้อมูลไม่สำเร็จในขณะนี้ หน้านี้จะไม่แสดงตัวเลขหรืออันดับที่เดาจากฝั่งเบราว์เซอร์');
    }
  }
  function resetLeaderboard() { leaderboardMessage('ต้องเข้าสู่ระบบก่อน', 'ตารางคะแนนแสดงอันดับจริงจากเซิร์ฟเวอร์หลังเข้าสู่ระบบ · ไม่มีการแสดงตัวเลขตัวอย่าง'); }
  leaderboardChips.forEach((chip, index) => {
    const mapping = PERIOD_BY_LABEL[index];
    if (mapping) { chip.dataset.period = mapping[1]; chip.addEventListener('click', () => { leaderboardChips.forEach(c => c.classList.toggle('active', c === chip)); loadLeaderboard(session, chip.dataset.period); }); }
    else { chip.disabled = true; chip.setAttribute('aria-disabled', 'true'); chip.title = 'ต้องมีข้อมูลเกมจริงก่อนจึงจะเปิดใช้ตัวกรองนี้'; chip.textContent = 'คะแนนเกมเดียว · ยังไม่พร้อม'; }
  });

  // ---- Read-only missions / achievements / rewards / events bindings. Never writes; fail closed. ----
  const missionsPanel = document.getElementById('missionsPanel');
  const achievementList = document.getElementById('achievementList');
  const rewardCatalogPanel = document.getElementById('rewardCatalogPanel');
  const redemptionHistoryPanel = document.getElementById('redemptionHistoryPanel');
  const serverEventsList = document.getElementById('serverEventsList');
  const bangkokDate = iso => new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium', timeZone: 'Asia/Bangkok' }).format(new Date(iso));
  const emptyState = (icon, title, detail) => { const wrap = make('div', 'empty-state'); wrap.append(make('div', 'empty-ico', icon), make('strong', '', title), make('p', '', detail)); return wrap; };
  const signInPrompt = message => emptyState('user', 'ต้องเข้าสู่ระบบก่อน', message);
  const statusBadge = (text) => make('span', 'locked', text);
  const rr = (detail) => { const s = make('small', '', detail); return s; };

  /* Mission targets mirror the server rule: play-missions count validated runs, so the goal is
     whatever the mission's requirement asks for. Display only — the server decides completion. */
  function missionTarget(mission) {
    const req = mission?.requirement || {};
    const raw = req.games_completed ?? req.gte ?? 1;
    const value = Number(raw);
    return Number.isFinite(value) && value > 0 ? value : 1;
  }
  /* Small "something is waiting for you" counters in the sidebar. Purely derived from rows the
     player is already allowed to read; tapping through still shows the authoritative list. */
  function setNavCount(key, value) {
    const el = document.querySelector(`[data-count="${key}"]`);
    if (!el) return;
    const n = Number(value) || 0;
    el.hidden = n <= 0;
    el.textContent = n > 99 ? '99+' : String(n);
  }
  async function loadMissions(current) {
    if (!missionsPanel) return;
    if (!current?.access_token || !current.user?.id) {
      missionsPanel.replaceChildren(signInPrompt('ภารกิจและความคืบหน้าของคุณอ่านจากเซิร์ฟเวอร์หลังเข้าสู่ระบบเท่านั้น · ไม่มีการบันทึกหรือให้เหรียญจากหน้านี้'));
      return;
    }
    try {
      const [missions, progressRows] = await Promise.all([
        request(`/rest/v1/missions?select=id,title_th,description_th,mission_type,requirement,reward_cc,is_daily,starts_at,ends_at&is_enabled=eq.true&order=is_daily.desc,created_at.asc&limit=50`, { token: current.access_token }),
        request(`/rest/v1/mission_progress?select=mission_id,period_key,progress,completed_at,reward_claimed_at&player_id=eq.${encodeURIComponent(current.user.id)}&order=period_key.desc,updated_at.desc&limit=200`, { token: current.access_token }),
      ]);
      if (session?.access_token !== current.access_token) return;
      if (!Array.isArray(missions)) throw new Error('missions-response');
      const progressByMission = new Map();
      if (Array.isArray(progressRows)) for (const row of progressRows) { if (!progressByMission.has(row.mission_id)) progressByMission.set(row.mission_id, row); }
      if (!missions.length) { missionsPanel.replaceChildren(emptyState('compass', 'ยังไม่มีภารกิจที่ผู้ดูแลตั้งค่า', 'ภารกิจจริงจะแสดงที่นี่เมื่อเปิดใช้งาน · หน้านี้จะไม่สร้างภารกิจหรือมอบเหรียญเอง')); return; }
      const wrap = document.createElement('div');
      wrap.append(make('h3', '', 'ภารกิจจากเซิร์ฟเวอร์'));
      const list = make('ul', 'list'); list.style.cssText = 'list-style:none;padding:0';
      for (const m of missions) {
        const row = progressByMission.get(m.id);
        const item = make('li', 'list-row');
        item.dataset.rewardId = reward.id;
        const copy = make('div', 'list-copy');
        copy.append(make('strong', '', m.title_th), rr(`${m.description_th || 'ไม่มีคำอธิบาย'} · รางวัล ${new Intl.NumberFormat('th-TH').format(m.reward_cc)} CC${m.is_daily ? ' · รายวัน (รีเซ็ตตามเวลาไทย)' : ''}`));
        item.append(copy);
        const target = missionTarget(m);
        const nf = new Intl.NumberFormat('th-TH', { maximumFractionDigits: 2 });
        let badge = `0/${nf.format(target)}`;
        if (row?.reward_claimed_at) badge = `สำเร็จ · ได้ ${nf.format(Number(m.reward_cc))} CC แล้ว`;
        else if (row?.completed_at) badge = 'สำเร็จ · ระบบกำลังให้รางวัล';
        else if (row && Number(row.progress) > 0) badge = `${nf.format(Number(row.progress))}/${nf.format(target)}`;
        item.append(statusBadge(badge));
        list.append(item);
      }
      setNavCount('missions', missions.filter(m => {
        const row = progressByMission.get(m.id);
        return Boolean(row?.completed_at) || Number(row?.progress || 0) > 0;
      }).length);
      wrap.append(list, make('p', 'muted', 'ความคืบหน้าคำนวณจากรอบที่ผ่านการตรวจสอบแล้วบนเซิร์ฟเวอร์ · รางวัลถูกโอนเข้า CC อัตโนมัติเมื่อสำเร็จ ไม่มีปุ่มรับรางวัลและกดรับซ้ำไม่ได้'));
      missionsPanel.replaceChildren(wrap);
    } catch {
      if (session?.access_token === current.access_token) missionsPanel.replaceChildren(emptyState('alert', 'โหลดภารกิจไม่ได้', 'อ่านข้อมูลไม่สำเร็จในขณะนี้ · ไม่ได้หมายความว่าไม่มีภารกิจ และไม่แสดงข้อมูลสมมติแทน'));
    }
  }
  function resetMissions() { if (missionsPanel) missionsPanel.replaceChildren(signInPrompt('ภารกิจและความคืบหน้าของคุณอ่านจากเซิร์ฟเวอร์หลังเข้าสู่ระบบเท่านั้น')); }

  async function loadAchievements(current) {
    if (!achievementList) return;
    if (!current?.access_token || !current.user?.id) { achievementList.replaceChildren(signInPrompt('ความสำเร็จและความคืบหน้าของคุณอ่านจากเซิร์ฟเวอร์หลังเข้าสู่ระบบเท่านั้น · ไม่มีป้าย “ปลดล็อกแล้ว” ปลอม')); return; }
    try {
      const [achievements, mine] = await Promise.all([
        request(`/rest/v1/achievements?select=id,title_th,description_th,icon,reward_cc,requirement&is_enabled=eq.true&order=created_at.asc&limit=100`, { token: current.access_token }),
        request(`/rest/v1/player_achievements?select=achievement_id,progress,unlocked_at&player_id=eq.${encodeURIComponent(current.user.id)}&limit=200`, { token: current.access_token }),
      ]);
      if (session?.access_token !== current.access_token) return;
      if (!Array.isArray(achievements)) throw new Error('achievements-response');
      const mineMap = new Map(); if (Array.isArray(mine)) for (const row of mine) mineMap.set(row.achievement_id, row);
      if (!achievements.length) { achievementList.replaceChildren(emptyState('medal', 'ยังไม่มีความสำเร็จที่ผู้ดูแลตั้งค่า', 'รายการจริงจะแสดงที่นี่เมื่อเปิดใช้งาน · หน้านี้จะไม่แสดงเป้าหมายจำลองเป็นของคุณ')); return; }
      const nodes = [];
      for (const a of achievements) {
        const own = mineMap.get(a.id);
        const article = make('article', 'list-row');
        const iconSpan = make('span', 'list-icon'); iconSpan.innerHTML = I('medal', 18); article.append(iconSpan);
        const copy = make('div', 'list-copy');
        copy.append(make('strong', '', a.title_th), rr(`${a.description_th || ''}${a.reward_cc ? ` · รางวัล ${a.reward_cc} CC` : ''}`));
        article.append(copy);
        const target = Number(a.requirement?.gte ?? 1) || 1;
        const nfmt = new Intl.NumberFormat('th-TH', { maximumFractionDigits: 2 });
        const have = Number(own?.progress ?? 0);
        let badge = `0/${nfmt.format(target)}`;
        if (own?.unlocked_at) badge = a.reward_cc > 0 ? `ปลดล็อก · ได้ ${nfmt.format(Number(a.reward_cc))} CC` : 'ปลดล็อกแล้ว';
        else if (own && have > 0) badge = `${nfmt.format(have)}/${nfmt.format(target)}`;
        article.append(statusBadge(badge));
        nodes.push(article);
      }
      setNavCount('achievements', achievements.filter(a => Boolean(mineMap.get(a.id)?.unlocked_at)).length);
      achievementList.replaceChildren(...nodes);
    } catch {
      if (session?.access_token === current.access_token) achievementList.replaceChildren(emptyState('alert', 'โหลดความสำเร็จไม่ได้', 'อ่านข้อมูลไม่สำเร็จในขณะนี้ · ไม่แสดงข้อมูลสมมติแทน'));
    }
  }
  function resetAchievements() { if (achievementList) achievementList.replaceChildren(signInPrompt('ความสำเร็จและความคืบหน้าของคุณอ่านจากเซิร์ฟเวอร์หลังเข้าสู่ระบบเท่านั้น')); }

  /* Redeem flow (2026-12-10). Confirming the dialog is the whole decision: the server debits CC and
     writes the redemption row already approved, so the reward is in the wallet straight away. There is
     no approval queue and nothing for staff to confirm. One redemption per reward per account,
     enforced by the database; this module only mirrors that state in the UI. */
  function toastLine(text, kind) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = text;
    el.dataset.kind = kind || '';
    el.classList.add('show');
    clearTimeout(toastLine.t);
    toastLine.t = setTimeout(() => el.classList.remove('show'), 4200);
  }

  const confirmEls = {};
  let confirmResolve = null;
  function confirmDialog() {
    if (confirmEls.box) return confirmEls;
    confirmEls.box = document.getElementById('redeemConfirm');
    if (!confirmEls.box) return confirmEls;
    confirmEls.reward = document.getElementById('redeemConfirmReward');
    confirmEls.cost = document.getElementById('redeemConfirmCost');
    confirmEls.balance = document.getElementById('redeemConfirmBalance');
    confirmEls.note = document.getElementById('redeemConfirmNote');
    confirmEls.ok = document.getElementById('redeemConfirmOk');
    confirmEls.cancel = document.getElementById('redeemConfirmCancel');
    const close = (answer) => {
      if (!confirmResolve) return;
      const resolve = confirmResolve;
      confirmResolve = null;
      confirmEls.box.hidden = true;
      document.removeEventListener('keydown', onKey);
      resolve(answer);
    };
    const onKey = (event) => {
      if (event.key === 'Escape') { event.preventDefault(); close(false); }
      if (event.key === 'Tab') {
        const focusables = [confirmEls.cancel, confirmEls.ok];
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    confirmEls.ok.addEventListener('click', () => close(true));
    confirmEls.cancel.addEventListener('click', () => close(false));
    confirmEls.box.addEventListener('click', (event) => { if (event.target === confirmEls.box) close(false); });
    confirmEls.onKey = onKey;
    return confirmEls;
  }
  function askRedeem(reward, balance) {
    const ui = confirmDialog();
    const nf = new Intl.NumberFormat('th-TH');
    const price = Number(reward.coin_price || 0);
    if (!ui.box) return Promise.resolve(false);
    ui.reward.textContent = reward.name_th || 'รางวัล';
    ui.cost.textContent = `${nf.format(price)} CC`;
    ui.balance.textContent = typeof balance === 'number' ? `${nf.format(Math.max(0, balance - price))} CC` : '—';
    ui.note.hidden = true;
    ui.note.textContent = '';
    ui.ok.disabled = false;
    ui.ok.textContent = 'ยืนยันการแลก';
    ui.box.hidden = false;
    document.addEventListener('keydown', ui.onKey);
    ui.ok.focus();
    return new Promise((resolve) => { confirmResolve = resolve; });
  }
  function markRedeemed(list, rows, rewards) {
    if (!list || !Array.isArray(rows) || !rows.length) return;
    const taken = new Map();
    for (const row of rows) if (row.status !== 'cancelled') taken.set(row.reward_id, row);
    for (const item of list.querySelectorAll('li[data-reward-id]')) {
      const row = taken.get(item.dataset.rewardId);
      if (!row) continue;
      item.dataset.redeemed = '1';
      const button = item.querySelector('button');
      if (button) {
        button.disabled = true;
        button.textContent = 'แลกแล้ว';
        button.setAttribute('aria-label', 'รางวัลนี้แลกแล้ว · แลกได้ครั้งเดียวต่อบัญชี');
      }
      const badge = item.querySelector('.locked');
      if (badge) badge.textContent = 'แลกแล้ว · เข้ากระเป๋า';
    }
  }
  async function redeemReward(reward, button, balance) {
    if (!reward?.id) return;
    const nf = new Intl.NumberFormat('th-TH');
    const ok = await askRedeem(reward, balance);
    if (!ok) return;
    let current;
    try { current = await validSession(); } catch { toastLine('เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่', 'error'); return; }
    if (button) button.disabled = true;
    const ui = confirmDialog();
    if (ui.ok) { ui.ok.disabled = true; ui.ok.textContent = 'กำลังแลก…'; }
    try {
      const response = await fetch(`${cfg.supabaseUrl}/functions/v1/arcade-redeem-reward`, {
        method: 'POST',
        credentials: 'omit',
        cache: 'no-store',
        headers: {
          apikey: cfg.publishableKey,
          Authorization: `Bearer ${current.access_token}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': `redeem-web-${String(current.user.id).slice(0, 8)}-${Date.now()}`,
        },
        body: JSON.stringify({ rewardId: reward.id }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        toastLine(payload?.error || `แลกรางวัลไม่สำเร็จ (HTTP ${response.status})`, 'error');
        if (ui.note) { ui.note.textContent = payload?.error || 'แลกรางวัลไม่สำเร็จ'; ui.note.hidden = false; }
        if (button) button.disabled = false;
        if (ui.box) ui.box.hidden = false;
        if (ui.ok) { ui.ok.disabled = false; ui.ok.textContent = 'ยืนยันการแลก'; }
        return;
      }
      if (ui.box) ui.box.hidden = true;
      const balanceAfter = Number(payload?.balance ?? NaN);
      toastLine(`แลกสำเร็จ · ${reward.name_th} เข้ากระเป๋าแล้ว${Number.isFinite(balanceAfter) ? ` · คงเหลือ ${nf.format(balanceAfter)} CC` : ''}`, 'ok');
      await loadProfile(current);
    } catch {
      toastLine('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาลองใหม่', 'error');
      if (button) button.disabled = false;
      if (ui.box) ui.box.hidden = true;
    }
  }
  async function loadRewards(current) {
    if (!rewardCatalogPanel) return;
    if (!current?.access_token || !current.user?.id) { rewardCatalogPanel.replaceChildren(make('h3', '', 'ร้านรางวัล'), signInPrompt('รายการรางวัลจริงอ่านจากเซิร์ฟเวอร์หลังเข้าสู่ระบบ · CC และยอดเหรียญจะแสดงหลังเข้าสู่ระบบ')); return; }
    try {
      // One round trip for the catalogue, one for the player's own redemptions (so a used reward can
      // say so) and one for the ledger (the dialog shows what the balance becomes).
      const [rewards, mine, ledger] = await Promise.all([
        request(`/rest/v1/rewards?select=id,name_th,description_th,category,coin_price,stock_remaining,available_from,available_until&is_enabled=eq.true&order=coin_price.asc&limit=50`, { token: current.access_token }),
        request(`/rest/v1/reward_redemptions?select=reward_id,status,requested_at&player_id=eq.${encodeURIComponent(current.user.id)}&limit=100`, { token: current.access_token }).catch(() => []),
        request(`/rest/v1/coin_transactions?select=delta_cc&player_id=eq.${encodeURIComponent(current.user.id)}&limit=1000`, { token: current.access_token }).catch(() => []),
      ]);
      if (session?.access_token !== current.access_token) return;
      if (!Array.isArray(rewards)) throw new Error('rewards-response');
      const myBalance = Array.isArray(ledger) ? ledger.reduce((sum, row) => sum + Number(row.delta_cc || 0), 0) : null;
      if (!rewards.length) { rewardCatalogPanel.replaceChildren(make('h3', '', 'ร้านรางวัล'), emptyState('gift', 'ยังไม่มีรายการรางวัลที่ผู้ดูแลตั้งค่า', 'เมื่อผู้ดูแลเพิ่มรางวัลและเปิดใช้งาน รายการจริงจะแสดงที่นี่พร้อมปุ่มแลก')); return; }
      const list = make('ul', 'list'); list.style.cssText = 'list-style:none;padding:0';
      const now = Date.now();
      for (const reward of rewards) {
        const item = make('li', 'list-row');
        item.dataset.rewardId = reward.id;
        const copy = make('div', 'list-copy');
        const stock = reward.stock_remaining == null ? 'ไม่ประกาศจำนวน' : (reward.stock_remaining === 0 ? 'หมดชั่วคราว' : `เหลือ ${reward.stock_remaining} ชิ้น`);
        copy.append(make('strong', '', reward.name_th), rr(`${reward.description_th || 'ไม่มีคำอธิบาย'} · ${new Intl.NumberFormat('th-TH').format(reward.coin_price)} CC · ${stock}`));
        item.append(copy);
        const notStarted = reward.available_from && new Date(reward.available_from).getTime() > now;
        const expired = reward.available_until && new Date(reward.available_until).getTime() < now;
        const outOfStock = reward.stock_remaining === 0;
        let badge = 'พร้อมแลก';
        if (notStarted) badge = 'ยังไม่เริ่มวางจำหน่าย';
        else if (expired) badge = 'หมดช่วงเวลาแล้ว';
        else if (outOfStock) badge = 'หมดชั่วคราว';
        item.append(statusBadge(badge));
        const action = make('button', 'btn btn-primary', 'แลกเลย');
        action.type = 'button';
        action.style.cssText = 'padding:6px 14px;font-size:15px;white-space:nowrap';
        action.disabled = Boolean(notStarted || expired || outOfStock);
        action.addEventListener('click', () => redeemReward(reward, action, myBalance));
        item.append(action);
        list.append(item);
      }
      markRedeemed(list, mine, rewards);
      rewardCatalogPanel.replaceChildren(make('h3', '', 'ร้านรางวัล'), list, make('p', 'muted', 'ราคาและสต็อกมาจากฐานข้อมูลจริง · ยืนยันในหน้าต่างยืนยันแล้วระบบจะตัด CC และใส่รางวัลเข้ากระเป๋าทันที ไม่ต้องรออนุมัติ · แต่ละรางวัลแลกได้ 1 ครั้งต่อบัญชี · CC ไม่มีมูลค่าเป็นเงินจริง'));
    } catch {
      if (session?.access_token === current.access_token) rewardCatalogPanel.replaceChildren(make('h3', '', 'ร้านรางวัล'), emptyState('alert', 'โหลดร้านรางวัลไม่ได้', 'อ่านข้อมูลไม่สำเร็จในขณะนี้ · ไม่แสดงราคาหรือสต็อกสมมติแทน'));
    }
  }
  function resetRewards() { if (rewardCatalogPanel) rewardCatalogPanel.replaceChildren(make('h3', '', 'ร้านรางวัล'), signInPrompt('รายการรางวัลจริงอ่านจากเซิร์ฟเวอร์หลังเข้าสู่ระบบ · CC และยอดเหรียญจะแสดงหลังเข้าสู่ระบบ')); }

  const REDEMPTION_LABELS = { pending: 'รอดำเนินการ (คำขอเก่า)', approved: 'แลกสำเร็จ · เข้ากระเป๋าแล้ว', ready_for_collection: 'พร้อมให้รับของแล้ว', collected: 'รับของแล้ว', rejected: 'ถูกยกเลิกและคืน CC', cancelled: 'ยกเลิกและคืน CC' };
  async function loadRedemptions(current) {
    if (!redemptionHistoryPanel) return;
    if (!current?.access_token || !current.user?.id) { redemptionHistoryPanel.replaceChildren(make('h3', '', 'ของรางวัลในกระเป๋า'), signInPrompt('รายการรางวัลที่คุณแลกจะแสดงหลังเข้าสู่ระบบ')); return; }
    try {
      let rows;
      try {
        rows = await request(`/rest/v1/reward_redemptions?select=reference_code,coin_cost,status,requested_at,rewards(name_th)&player_id=eq.${encodeURIComponent(current.user.id)}&order=requested_at.desc&limit=20`, { token: current.access_token });
      } catch {
        rows = await request(`/rest/v1/reward_redemptions?select=reference_code,coin_cost,status,requested_at,reward_id&player_id=eq.${encodeURIComponent(current.user.id)}&order=requested_at.desc&limit=20`, { token: current.access_token });
      }
      if (session?.access_token !== current.access_token) return;
      if (!Array.isArray(rows)) throw new Error('redemptions-response');
      if (!rows.length) { redemptionHistoryPanel.replaceChildren(make('h3', '', 'ของรางวัลในกระเป๋า'), emptyState('receipt', 'ยังไม่มีรางวัลในกระเป๋า', 'เมื่อคุณกดแลกและยืนยัน รางวัลจะเข้ามาที่นี่ทันที')); return; }
      const list = make('ul', 'list'); list.style.cssText = 'list-style:none;padding:0';
      for (const row of rows) {
        const rewardName = row.rewards?.name_th || 'รางวัล';
        const item = make('li', 'list-row');
        item.dataset.rewardId = reward.id;
        const copy = make('div', 'list-copy');
        copy.append(make('strong', '', `${rewardName} · ${row.reference_code}`), rr(`ขอบริการเมื่อ ${bangkokDate(row.requested_at)} · ค่าใช้จ่าย ${new Intl.NumberFormat('th-TH').format(row.coin_cost)} CC`));
        item.append(copy, statusBadge(REDEMPTION_LABELS[row.status] || row.status));
        list.append(item);
      }
      redemptionHistoryPanel.replaceChildren(make('h3', '', 'ของรางวัลในกระเป๋า'), list, make('p', 'muted', 'ทุกแถวคือรายการที่แลกสำเร็จแล้วและตัด CC ตามจริงจากเซิร์ฟเวอร์ · ไม่มีสถานะรออนุมัติ · CC ไม่มีมูลค่าเป็นเงินจริง'));
    } catch {
      if (session?.access_token === current.access_token) redemptionHistoryPanel.replaceChildren(make('h3', '', 'ของรางวัลในกระเป๋า'), emptyState('alert', 'โหลดรายการรางวัลไม่ได้', 'อ่านข้อมูลไม่สำเร็จในขณะนี้ · ไม่แสดงข้อมูลสมมติแทน'));
    }
  }
  function resetRedemptions() { if (redemptionHistoryPanel) redemptionHistoryPanel.replaceChildren(make('h3', '', 'ของรางวัลในกระเป๋า'), signInPrompt('รายการรางวัลที่คุณแลกจะแสดงหลังเข้าสู่ระบบ')); }

  const EVENT_LABELS = { scheduled: 'เร็ว ๆ นี้', active: 'กำลังจัด · เข้าร่วมผ่านศูนย์เกม', completed: 'จบแล้ว' };
  async function loadEvents(current) {
    if (!serverEventsList) return;
    if (!current?.access_token || !current.user?.id) { serverEventsList.replaceChildren(signInPrompt('อีเวนต์ที่จัดตามกำหนดแสดงหลังเข้าสู่ระบบเท่านั้น · ยังไม่มีการเข้าร่วมหรือให้รางวัลจากหน้านี้')); return; }
    try {
      const events = await request(`/rest/v1/arcade_events?select=id,title_th,description_th,status,starts_at,ends_at&status=in.(scheduled,active,completed)&order=starts_at.asc&limit=20`, { token: current.access_token });
      if (session?.access_token !== current.access_token) return;
      if (!Array.isArray(events)) throw new Error('events-response');
      if (!events.length) { serverEventsList.replaceChildren(emptyState('bell', 'ยังไม่มีอีเวนต์ที่ผู้ดูแลตั้งค่า', 'เมื่อมีอีเวนต์ scheduled/active/completed จะแสดงที่นี่พร้อมวันเวลาจริง')); return; }
      const list = make('ul', 'list'); list.style.cssText = 'list-style:none;padding:0';
      for (const ev of events) {
        const item = make('li', 'list-row');
        item.dataset.rewardId = reward.id;
        const copy = make('div', 'list-copy');
        copy.append(make('strong', '', ev.title_th), rr(`${ev.description_th || 'ไม่มีคำอธิบาย'} · ${bangkokDate(ev.starts_at)} – ${bangkokDate(ev.ends_at)}`));
        item.append(copy, statusBadge(EVENT_LABELS[ev.status] || ev.status));
        list.append(item);
      }
      serverEventsList.replaceChildren(list);
    } catch {
      if (session?.access_token === current.access_token) serverEventsList.replaceChildren(emptyState('alert', 'โหลดอีเวนต์ไม่ได้', 'อ่านข้อมูลไม่สำเร็จในขณะนี้ · ไม่แสดงอีเวนต์สมมติแทน'));
    }
  }
  function resetEvents() { if (serverEventsList) serverEventsList.replaceChildren(signInPrompt('อีเวนต์ที่จัดตามกำหนดแสดงหลังเข้าสู่ระบบเท่านั้น · ยังไม่มีการเข้าร่วมหรือให้รางวัลจากหน้านี้')); }

  function loadReadOnlySections(current) {
    return Promise.allSettled([loadMissions(current), loadAchievements(current), loadRewards(current), loadRedemptions(current), loadEvents(current)]);
  }
  function resetReadOnlySections() { resetMissions(); resetAchievements(); resetRewards(); resetRedemptions(); resetEvents(); }

  function renderSignedOut() {
    resetWallet();
    resetLeaderboard();
    resetReadOnlySections();
    historyMessage('เข้าสู่ระบบเพื่อดูประวัติการเล่นของคุณเท่านั้น');
    profileCard.replaceChildren();
    const avatar = make('div', 'profile-avatar', ''); avatar.innerHTML = I('user', 22);
    avatar.setAttribute('aria-hidden', 'true');
    const copy = document.createElement('div');
    copy.append(make('h3', '', 'ยังไม่ได้เข้าสู่ระบบ'));
    copy.append(make('p', '', 'เข้าสู่ระบบหรือสร้างบัญชีด้านล่างเพื่อเริ่มใช้โปรไฟล์ออนไลน์'));
    profileCard.append(avatar, copy);
    form.hidden = false;
    panel.querySelector('.auth-tabs').hidden = false;
    signedIn.hidden = true;
    forgotButton.hidden = mode !== 'signin';
    setMode(mode);
  }
  function renderSignedIn(profile, user) {
    profileCard.replaceChildren();
    const avatar = make('div', 'profile-avatar', ''); avatar.innerHTML = I('user', 22);
    avatar.setAttribute('aria-hidden', 'true');
    const copy = document.createElement('div');
    copy.append(make('h3', '', profile?.nickname || 'ผู้เล่น Arcade'));
    copy.append(make('p', '', profile ? 'เชื่อมต่อโปรไฟล์แล้ว · ชื่อเล่นอาจแสดงต่อผู้เล่นอื่น' : 'เข้าสู่ระบบแล้ว แต่ยังโหลดโปรไฟล์ไม่ได้'));
    profileCard.append(avatar, copy);

    signedIn.replaceChildren();
    signedIn.hidden = false;
    form.hidden = true;
    panel.querySelector('.auth-tabs').hidden = true;
    const editor = make('form', 'auth-edit');
    editor.innerHTML = `
      <h3 class="auth-title">ตั้งค่าโปรไฟล์</h3>
      <label class="auth-field">ชื่อเล่น (2–24 ตัวอักษร)
        <input name="nickname" type="text" minlength="2" maxlength="24" autocomplete="nickname" required>
      </label>
      <label class="auth-field">อีโมจิประจำตัว
        <input name="avatar" type="text" maxlength="8" aria-label="อีโมจิประจำตัว">
      </label>
      <div class="auth-actions"><button class="btn btn-primary" type="submit">บันทึกโปรไฟล์</button><button class="auth-secondary auth-danger" type="button" data-signout>ออกจากระบบ</button></div>`;
    const nickname = editor.elements.nickname;
    const avatarInput = editor.elements.avatar;
    nickname.value = profile?.nickname || '';
    avatarInput.value = profile?.avatar || '';
    signedIn.append(editor);
    if (session?.recoveryFlow) {
      const resetForm = make('form', 'auth-edit');
      resetForm.innerHTML = `
        <h3 class="auth-title">ตั้งรหัสผ่านใหม่</h3>
        <label class="auth-field">รหัสผ่านใหม่ (อย่างน้อย 8 ตัวอักษร)
          <input name="newPassword" type="password" autocomplete="new-password" minlength="8" maxlength="72" required>
        </label>
        <div class="auth-actions"><button class="btn btn-primary" type="submit">บันทึกรหัสผ่านใหม่</button></div>`;
      signedIn.append(resetForm);
      resetForm.addEventListener('submit', async event => {
        event.preventDefault();
        if (busy || !session) return;
        const newPassword = resetForm.elements.newPassword.value;
        if (newPassword.length < 8) { setMessage('รหัสผ่านใหม่ต้องมีอย่างน้อย 8 ตัวอักษร', 'error'); return; }
        busy = true;
        resetForm.querySelector('button[type="submit"]').disabled = true;
        try {
          const current = await validSession();
          await request('/auth/v1/user', { method: 'PUT', token: current.access_token, body: { password: newPassword } });
          passwordInput.value = '';
          session.recoveryFlow = false;
          saveSession(session);
          await loadProfile(session, 'เปลี่ยนรหัสผ่านแล้ว');
        } catch (error) { setMessage(friendlyError(error, 'password'), 'error'); }
        finally { busy = false; }
      });
    }
    editor.addEventListener('submit', async event => {
      event.preventDefault();
      if (busy || !session) return;
      const cleanName = Array.from(nickname.value.trim()).length;
      if (cleanName < 2 || cleanName > 24) { setMessage('ชื่อเล่นต้องมีความยาว 2–24 ตัวอักษร', 'error'); return; }
      busy = true;
      editor.querySelector('button[type="submit"]').disabled = true;
      setMessage('กำลังบันทึกโปรไฟล์…');
      try {
        const current = await validSession();
        await request(`/rest/v1/profiles?user_id=eq.${encodeURIComponent(user.id)}`, {
          method: 'PATCH', token: current.access_token,
          body: { nickname: nickname.value.trim(), avatar: avatarInput.value.trim() || '' },
          headers: { Prefer: 'return=minimal' },
        });
        await loadProfile(current, 'บันทึกโปรไฟล์แล้ว');
      } catch (error) { setMessage(friendlyError(error, 'profile'), 'error'); }
      finally { busy = false; if (signedIn.querySelector('button[type="submit"]')) signedIn.querySelector('button[type="submit"]').disabled = false; }
    });
    editor.querySelector('[data-signout]').addEventListener('click', signOut);
    setMessage(user?.email ? 'เข้าสู่ระบบแล้ว · อีเมลจะไม่แสดงบนตารางคะแนน' : 'เข้าสู่ระบบแล้ว', 'success');
  }
  async function validSession() {
    if (!session?.access_token) throw new Error('no-session');
    if (Number(session.expires_at || 0) > Date.now() + 60000) return session;
    if (!session.refresh_token) throw new Error('session-expired');
    const refreshed = await request('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: session.refresh_token } });
    const updated = { ...session, ...refreshed, expires_at: Date.now() + Number(refreshed.expires_in || 3600) * 1000 };
    saveSession(updated);
    return updated;
  }
  async function loadProfile(current = session, notice = '') {
    if (!current?.access_token || !current.user?.id) return;
    try {
      const rows = await request(`/rest/v1/profiles?select=user_id,nickname,avatar,account_status&user_id=eq.${encodeURIComponent(current.user.id)}&limit=1`, { token: current.access_token });
      const profile = Array.isArray(rows) ? rows[0] : null;
      if (!profile || profile.account_status !== 'active') throw new Error('profile-unavailable');
      renderSignedIn(profile, current.user);
      await Promise.all([loadWallet(current), loadPlayHistory(current), loadLeaderboard(current, leaderboardPeriod), loadReadOnlySections(current)]);
      notifyDataChanged('refresh');
      if (notice) setMessage(notice, 'success');
    } catch (error) {
      renderSignedIn(null, current.user);
      if (notice) setMessage(notice, 'success');
      else setMessage('อ่านโปรไฟล์ไม่ได้ในขณะนี้ แต่คุณยังออกจากระบบได้', 'error');
    }
  }
  async function verifyStoredSession() {
    const saved = safeSession();
    if (!saved?.access_token) return;
    session = saved;
    try {
      let current = await validSession();
      let user;
      try { user = await request('/auth/v1/user', { token: current.access_token }); }
      catch (error) {
        if (error?.status !== 401 || !current.refresh_token) throw error;
        const refreshed = await request('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: current.refresh_token } });
        current = { ...current, ...refreshed, expires_at: Date.now() + Number(refreshed.expires_in || 3600) * 1000 };
        saveSession(current);
        user = refreshed.user || await request('/auth/v1/user', { token: current.access_token });
      }
      current.user = user;
      saveSession(current);
      await loadProfile(current);
    } catch {
      clearSession();
      renderSignedOut();
      setMessage('เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่');
    }
  }
  function showProfilePage() {
    document.querySelector('.nav-btn[data-page="profile"]')?.click();
  }
  async function handleAuthCallback() {
    const params = new URLSearchParams(location.hash.replace(/^#/, ''));
    const access = params.get('access_token');
    const refresh = params.get('refresh_token');
    if (!access || !refresh) {
      if (params.has('error') || params.has('error_description')) {
        history.replaceState(null, '', `${location.pathname}${location.search}#profile`);
        showProfilePage();
        setMessage('ยืนยันอีเมลหรือกู้คืนบัญชีไม่สำเร็จ ลิงก์อาจหมดอายุหรือไม่ถูกต้อง', 'error');
        return true;
      }
      return false;
    }
    const expiresIn = Number(params.get('expires_in') || 3600);
    const type = params.get('type');
    history.replaceState(null, '', `${location.pathname}${location.search}#profile`);
    showProfilePage();
    try {
      const user = await request('/auth/v1/user', { token: access });
      const current = { access_token: access, refresh_token: refresh, expires_at: Date.now() + expiresIn * 1000, user, recoveryFlow: params.get('type') === 'recovery' };
      saveSession(current);
      await loadProfile(current, type === 'signup' ? 'ยืนยันอีเมลและเข้าสู่ระบบแล้ว' : 'เข้าสู่ระบบแล้ว');
    } catch {
      clearSession();
      setMessage('ยืนยันบัญชีแล้ว แต่เข้าสู่ระบบอัตโนมัติไม่ได้ กรุณาเข้าสู่ระบบอีกครั้ง', 'error');
    }
    return true;
  }
  async function signOut() {
    if (busy) return;
    busy = true;
    try {
      if (session?.access_token) await request('/auth/v1/logout', { method: 'POST', token: session.access_token });
    } catch { /* Clear this browser session even if the network is unavailable. */ }
    clearSession();
    busy = false;
    setMode('signin');
    renderSignedOut();
    setMessage('ออกจากระบบแล้ว', 'success');
  }

  tabs.forEach(button => button.addEventListener('click', () => setMode(button.dataset.mode)));
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy) return;
    if (!form.reportValidity()) return;
    const email = emailInput.value.trim();
    const password = passwordInput.value;
    if (mode === 'signup' && password.length < 8) { setMessage('รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร', 'error'); return; }
    if (mode === 'signin' && password.length < 1) { setMessage('กรุณากรอกรหัสผ่าน', 'error'); return; }
    busy = true;
    submitButton.disabled = true;
    forgotButton.disabled = true;
    setMessage(mode === 'signup' ? 'กำลังสร้างบัญชี…' : 'กำลังเข้าสู่ระบบ…');
    try {
      if (mode === 'signup') {
        const result = await request(`/auth/v1/signup?redirect_to=${encodeURIComponent(originPath)}`, { method: 'POST', body: { email, password } });
        if (result?.access_token && result?.refresh_token) {
          const current = { ...result, expires_at: Date.now() + Number(result.expires_in || 3600) * 1000 };
          saveSession(current);
          const user = result.user || await request('/auth/v1/user', { token: current.access_token });
          current.user = user;
          saveSession(current);
          passwordInput.value = '';
          await loadProfile(current, 'สร้างบัญชีและเข้าสู่ระบบแล้ว');
        } else {
          passwordInput.value = '';
          setMessage('ส่งคำขอสมัครแล้ว หากอีเมลนี้ใช้ได้ ระบบจะส่งลิงก์ยืนยันไปให้ โปรดตรวจกล่องจดหมายและโฟลเดอร์สแปม', 'success');
        }
      } else {
        const result = await request('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } });
        if (!result?.access_token || !result?.refresh_token) throw new Error('invalid-session');
        const current = { ...result, expires_at: Date.now() + Number(result.expires_in || 3600) * 1000 };
        current.user = result.user || await request('/auth/v1/user', { token: current.access_token });
        saveSession(current);
        passwordInput.value = '';
        await loadProfile(current, 'เข้าสู่ระบบแล้ว');
      }
    } catch (error) { setMessage(friendlyError(error, mode), 'error'); }
    finally { busy = false; submitButton.disabled = false; forgotButton.disabled = mode === 'signup'; }
  });
  forgotButton.addEventListener('click', async () => {
    const email = emailInput.value.trim();
    if (!email || !emailInput.checkValidity()) { setMessage('กรอกอีเมลที่ใช้สมัครก่อน แล้วกดลืมรหัสผ่านอีกครั้ง', 'error'); emailInput.focus(); return; }
    if (busy) return;
    busy = true; forgotButton.disabled = true; submitButton.disabled = true;
    try {
      await request(`/auth/v1/recover?redirect_to=${encodeURIComponent(originPath)}`, { method: 'POST', body: { email } });
      setMessage('หากอีเมลนี้มีบัญชี ระบบจะส่งลิงก์ตั้งรหัสผ่านใหม่ให้ โปรดตรวจกล่องจดหมายและโฟลเดอร์สแปม', 'success');
    } catch (error) { setMessage(friendlyError(error, 'recover'), 'error'); }
    finally { busy = false; forgotButton.disabled = false; submitButton.disabled = false; }
  });

  renderSignedOut();
  // Read-only hook for sibling scripts. Exposes the live in-memory session (which also
  // works when the browser blocks sessionStorage) plus a refresh helper. No writes.
  window.arcadeAuth = Object.freeze({
    /* Read-only subscription: called after the player's own server data is re-read
       (sign-in, refresh, or a reload() request). Never writes anything. */
    subscribe(listener) { if (typeof listener === 'function') listeners.add(listener); return () => listeners.delete(listener); },
    /* Re-read the signed-in player's own rows (wallet, history, leaderboard, catalogues).
       Used after a server-side action so the screen matches the ledger. */
    async reload() {
      const current = session?.access_token ? session : safeSession();
      if (!current?.access_token) return false;
      try { await loadProfile(current); return true; } catch { return false; }
    },
    getSession() {
      if (!session?.access_token || !session?.user?.id) return null;
      return { access_token: session.access_token, refresh_token: session.refresh_token, expires_at: session.expires_at, user: { id: session.user.id } };
    },
    refresh() { return validSession(); },
  });
  handleAuthCallback().then(handled => { if (!handled) return verifyStoredSession(); }).catch(() => setMessage('ตรวจสอบเซสชันไม่ได้ กรุณาเข้าสู่ระบบใหม่', 'error'));
})();
