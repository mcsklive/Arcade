/* Christmas Office Arcade 2026 — mini game + authenticated score submission (phase 6).
   The score here is produced by a real 10-second game played in the page: the player taps a
   moving target and every hit is timed. Nothing is invented, and the server still decides whether
   the submission counts (arcade_evaluate_score). The client never writes scores or coins. */
(() => {
  'use strict';
  const cfg = window.ARCADE_CONFIG;
  const stage = document.getElementById('miniGameStage');
  const startBtn = document.getElementById('miniStart');
  const submitBtn = document.getElementById('miniSubmit');
  const noteEl = document.getElementById('miniNote');
  if (!cfg?.supabaseUrl || !stage || !startBtn || !submitBtn || !noteEl) return;

  const GAME_ID = 'whack-elf';      // 10 s minimum session matches the mini game length
  const ROUND_MS = 10000;
  const MIN_SESSION_SECONDS = 15;   // server-side floor (games.min_session_seconds)
  const SESSION_KEY = 'christmasArcadeAuth.v1';

  let sessionId = null;
  let openedAt = 0;
  let taps = 0;
  let running = false;
  let submitKey = null;
  let lastResult = null;   // { status, score, deltaCc } reported by the server for the last submission

  const style = document.createElement('style');
  style.textContent = `
    #miniGameStage{position:relative;height:220px;border-radius:12px;border:1px solid var(--line);background:var(--sunken);overflow:hidden}
    #miniGameStage .mini-target{position:absolute;width:64px;height:64px;border-radius:50%;display:grid;place-items:center;
      background:var(--raised);border:1px solid var(--line-2);color:var(--ink);font-size:0;cursor:pointer;user-select:none;
      transition:background-color 140ms cubic-bezier(.22,1,.36,1),border-color 140ms cubic-bezier(.22,1,.36,1)}
    #miniGameStage .mini-target:hover{background:#2c2c2f;border-color:#c9a961}
    #miniGameStage .mini-hud{position:absolute;top:10px;left:12px;color:var(--ink-2);font-weight:500;font-size:13px;font-variant-numeric:tabular-nums}
  `;
  document.head.append(style);

  function note(text, kind) {
    noteEl.textContent = text;
    if (kind) noteEl.dataset.kind = kind; else delete noteEl.dataset.kind;
  }

  function storedSession() {
    const live = window.arcadeAuth?.getSession?.();
    if (live?.access_token && live?.user?.id) return live;
    try {
      const raw = sessionStorage.getItem(SESSION_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      return parsed?.access_token && parsed?.user?.id ? parsed : null;
    } catch { return null; }
  }

  async function freshSession() {
    const hook = window.arcadeAuth;
    if (hook?.refresh) {
      try { await hook.refresh(); } catch { /* fall through */ }
      const live = hook.getSession?.();
      if (live?.access_token) return live;
    }
    return storedSession();
  }

  function hourKey(userId) {
    return `web-${String(userId).slice(0, 8)}-${GAME_ID}-${Math.floor(Date.now() / 3600000)}`;
  }

  async function callFn(path, session, body, idemKey) {
    let response;
    try {
      response = await fetch(`${cfg.supabaseUrl}/functions/v1/${path}`, {
        method: 'POST',
        credentials: 'omit',
        cache: 'no-store',
        headers: {
          apikey: cfg.publishableKey,
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': idemKey,
        },
        body: JSON.stringify(body),
      });
    } catch (error) {
      const blocked = new Error('network');
      blocked.network = true;
      blocked.detail = `${error?.name || 'Error'}: ${error?.message || ''}`;
      throw blocked;
    }
    let payload = null;
    try { payload = await response.json(); } catch { /* ignore */ }
    if (!response.ok) {
      const failure = new Error(payload?.error || 'request-failed');
      failure.status = response.status;
      failure.payload = payload;
      throw failure;
    }
    return payload;
  }

  function placeTarget() {
    const target = stage.querySelector('.mini-target');
    if (!target) return;
    const pad = 8;
    const maxX = stage.clientWidth - target.offsetWidth - pad;
    const maxY = stage.clientHeight - target.offsetHeight - pad;
    target.style.left = `${pad + Math.random() * Math.max(0, maxX - pad)}px`;
    target.style.top = `${pad + 24 + Math.random() * Math.max(0, maxY - 24 - pad)}px`;
  }

  function buildStage(hudText) {
    stage.replaceChildren();
    const hud = document.createElement('div');
    hud.className = 'mini-hud';
    hud.textContent = hudText;
    const target = document.createElement('button');
    target.type = 'button';
    target.className = 'mini-target';
    target.innerHTML = window.arcadeIcons ? window.arcadeIcons.svg('gift', 24) : '';
    target.setAttribute('aria-label', 'กดที่ของขวัญ');
    target.disabled = true;
    stage.append(hud, target);
    return { hud, target };
  }

  startBtn.addEventListener('click', async () => {
    if (running) return;
    submitBtn.disabled = true;
    note('กำลังเปิดเซสชันกับเซิร์ฟเวอร์…');
    const session = (await freshSession()) || (await freshSession());
    if (!session) {
      note('ต้องเข้าสู่ระบบในแท็บนี้ก่อน (หน้าโปรไฟล์ของฉัน) จึงจะเริ่มเล่นแบบบันทึกคะแนนได้', 'error');
      return;
    }
    try {
      const opened = await callFn('arcade-start-session', session, { gameId: GAME_ID, metadata: { entry: 'arcade-minigame' } }, hourKey(session.user.id));
      sessionId = opened?.sessionId;
      if (!sessionId) throw new Error('no-session-id');
    } catch (error) {
      if (error.network) { note(`เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ (${error.detail})`, 'error'); return; }
      note(error.status === 401 ? 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่' : `เริ่มเซสชันไม่ได้ (HTTP ${error.status})`, 'error');
      return;
    }

    running = true;
    taps = 0;
    openedAt = Date.now();
    const { hud, target } = buildStage('คะแนน 0 · เหลือ 10.0 วิ');
    target.disabled = false;
    placeTarget();
    target.addEventListener('click', () => { taps += 1; hud.textContent = `คะแนน ${taps} · ${timeLeft()} วิ`; placeTarget(); });

    function timeLeft() { return Math.max(0, (ROUND_MS - (Date.now() - openedAt)) / 1000).toFixed(1); }
    const tick = setInterval(() => {
      if (!running) return;
      hud.textContent = `คะแนน ${taps} · เหลือ ${timeLeft()} วิ`;
      if (Date.now() - openedAt >= ROUND_MS) {
        running = false;
        clearInterval(tick);
        target.disabled = true;
        hud.textContent = `จบรอบ · แตะได้ ${taps} ครั้ง`;
        note(`จบรอบแล้ว (${taps} คะแนน) — รอให้ครบ 15 วินาทีนับจากเริ่มเซสชันก่อนกดส่งคะแนน`, 'ok');
        const waitMs = Math.max(0, openedAt + MIN_SESSION_SECONDS * 1000 - Date.now());
        submitBtn.disabled = true;
        setTimeout(() => { submitBtn.disabled = false; note('พร้อมส่งคะแนนแล้ว', 'ok'); }, waitMs);
      }
    }, 100);
  });

  function showWalletShortcut() {
    let box = document.getElementById('miniNextStep');
    if (!box) {
      box = document.createElement('div');
      box.id = 'miniNextStep';
      box.className = 'empty-state';
      box.style.cssText = 'margin-top:12px;text-align:left';
      stage.insertAdjacentElement('afterend', box);
    }
    box.replaceChildren();
    const head = document.createElement('strong');
    head.textContent = 'ดูผลที่ยืนยันจากเซิร์ฟเวอร์';
    const body = document.createElement('p');
    body.textContent = 'เหรียญที่ได้จะอยู่ในกระเป๋า และอันดับจะอัปเดตหลังระบบสรุปรอบถัดไป (ทุกวัน 10:10 น.)';
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:10px;margin-top:10px;flex-wrap:wrap';
    const walletBtn = document.createElement('button');
    walletBtn.type = 'button';
    walletBtn.className = 'btn btn-primary';
    walletBtn.textContent = 'เปิดกระเป๋าเหรียญ';
    // Nav buttons are keyed by data-page; data-nav only exists on two of them, so those two
    // shortcuts used to do nothing at all.
    walletBtn.addEventListener('click', () => document.querySelector('.nav-btn[data-page="wallet"]')?.click());
    const boardBtn = document.createElement('button');
    boardBtn.type = 'button';
    boardBtn.className = 'btn btn-secondary';
    boardBtn.textContent = 'ดูตารางคะแนน';
    boardBtn.addEventListener('click', () => document.querySelector('.nav-btn[data-page="leaderboard"]')?.click());
    row.append(walletBtn, boardBtn);
    box.append(head, body, row);
  }

  submitBtn.addEventListener('click', async () => {
    if (!sessionId || running) return;
    submitBtn.disabled = true;
    note('กำลังส่งคะแนน…');
    const session = await freshSession();
    if (!session) { note('เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่', 'error'); return; }
    submitKey = `web-score-${String(session.user.id).slice(0, 8)}-${Date.now()}`;
    try {
      const result = await callFn('arcade-submit-score', session, { sessionId, score: taps, clientVersion: 'mini-v1' }, submitKey);
      const status = result?.status === 'pending_review' ? 'รอตรวจสอบ (ยังไม่ได้เหรียญ)' : String(result?.status || '');
      lastResult = { status, score: taps };
      note(`ส่งคะแนนแล้ว · สถานะจากเซิร์ฟเวอร์: ${status}`, 'ok');
      sessionId = null;
      // The server owns the ledger; re-read it so the wallet/leaderboard on screen match reality.
      const refreshed = await window.arcadeAuth?.reload?.();
      if (refreshed) note(`ส่งคะแนนแล้ว · สถานะจากเซิร์ฟเวอร์: ${status} · ยอด CC ในกระเป๋าอัปเดตแล้ว`, 'ok');
      // Re-check missions/achievements so newly completed goals pay out on the spot.
      window.arcadeProgress?.refresh?.('missions');
      showWalletShortcut();
    } catch (error) {
      if (error.network) { note(`เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ (${error.detail})`, 'error'); submitBtn.disabled = false; return; }
      note(error.status === 409 ? 'ส่งไม่สำเร็จ: เซสชันหมดอายุหรือคะแนนไม่ผ่านเงื่อนไข' : `ส่งคะแนนไม่สำเร็จ (HTTP ${error.status})`, 'error');
    }
  });
})();
