/* Christmas Office Arcade 2026 — start-session binding (phase 5).
   Read/observe only: it can ask the server to open a game session, and it can
   re-read the caller's own session rows. It never submits scores, never awards
   coins, and never redeems rewards. No data is invented on the page. */
(() => {
  'use strict';
  const cfg = window.ARCADE_CONFIG;
  const STORE = 'christmasArcadeAuth.v1';
  const toastEl = document.getElementById('toast');
  const sourceButtons = [...document.querySelectorAll('[data-game-source]')];
  if (!cfg?.supabaseUrl || !cfg?.publishableKey || !toastEl || !sourceButtons.length) return;

  const CSS = `
    .session-note{margin:10px 0 0;font-size:.92em;line-height:1.5;color:#c9d8cf}
    .session-note[data-kind="error"]{color:#ffb4b4}
    .session-note[data-kind="ok"]{color:#b7f0c9}
    .game-foot .btn[disabled]{opacity:.6;cursor:progress;transform:none;filter:none}
  `;
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);

  function toast(message) {
    toastEl.textContent = message;
    toastEl.classList.add('show');
    clearTimeout(toast.t);
    toast.t = setTimeout(() => toastEl.classList.remove('show'), 3200);
  }

  /* Prefer the live session owned by arcade-auth.js (works even when the browser
     blocks sessionStorage); fall back to the stored copy only if that hook is absent. */
  function readSession() {
    const live = window.arcadeAuth?.getSession?.();
    if (live?.access_token && live?.user?.id) return live;
    try {
      const raw = sessionStorage.getItem(STORE);
      const parsed = raw ? JSON.parse(raw) : null;
      if (!parsed?.access_token || !parsed?.user?.id) return null;
      return parsed;
    } catch { return null; }
  }
  async function readSessionFresh() {
    const live = window.arcadeAuth;
    if (live?.refresh) {
      try {
        const refreshed = await live.refresh();
        const current = live.getSession?.();
        if (current) return current.access_token ? current : null;
        return refreshed?.access_token ? { access_token: refreshed.access_token, user: { id: refreshed.user?.id || refreshed.user_id } } : null;
      } catch { return null; }
    }
    return readSession();
  }

  /* Idempotency key: stable per account+game for one hour, so a double click or a
     reload replay cannot open two sessions for the same attempt. */
  function idempotencyKey(userId, gameId) {
    const bucket = Math.floor(Date.now() / 3600000);
    return `web-${userId.slice(0, 8)}-${gameId}-${bucket}`.replace(/[^A-Za-z0-9._:-]/g, '').slice(0, 128);
  }

  async function callStartSession(session, gameId) {
    let response;
    try {
      response = await fetch(`${cfg.supabaseUrl}/functions/v1/arcade-start-session`, {
        method: 'POST',
        credentials: 'omit',
        cache: 'no-store',
        headers: {
          apikey: cfg.publishableKey,
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey(session.user.id, gameId),
        },
        body: JSON.stringify({ gameId, metadata: { entry: 'arcade-web' } }),
      });
    } catch (networkError) {
      /* A TypeError on fetch means the browser refused the request before any HTTP
         status arrived: DNS/TLS/offline, an adblocker, or a CORS preflight that did
         not allow the origin. Safari reports this as "Load failed". */
      const blocked = new Error('network-blocked');
      blocked.network = true;
      blocked.detail = `${networkError?.name || 'Error'}: ${networkError?.message || ''}`.trim();
      blocked.origin = (() => { try { return location.origin; } catch { return 'unknown'; } })();
      throw blocked;
    }
    let payload = null;
    try { payload = await response.json(); } catch { /* handled below */ }
    if (!response.ok) {
      const error = new Error(payload?.error || 'start-session-failed');
      error.status = response.status;
      error.code = payload?.code || payload?.error_code || '';
      error.serverMessage = payload?.error || '';
      throw error;
    }
    if (typeof payload?.sessionId !== 'string' || !payload.sessionId) {
      throw new Error('start-session-response');
    }
    return payload.sessionId;
  }

  function note(button, message, kind) {
    const card = button.closest('.game-card');
    if (!card) return;
    let el = card.querySelector('.session-note');
    if (!el) {
      el = document.createElement('p');
      el.className = 'session-note';
      card.querySelector('.game-body')?.append(el);
    }
    el.textContent = message;
    if (kind) el.dataset.kind = kind;
    else delete el.dataset.kind;
  }

  /* The play-history panel in arcade-auth.js refreshes on sign-in; after a new
     session is opened this simply asks the player to reopen the profile page,
     which re-reads the real rows. No optimistic rows are inserted. */
  const errors = {
    401: 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่',
    403: 'บัญชีนี้ยังไม่ได้รับอนุญาตให้เล่น',
    409: 'เปิดเซสชันไม่ได้ เกมอาจปิดให้บริการอยู่',
    413: 'คำขอมีขนาดใหญ่เกินไป',
    429: 'ทำรายการถี่เกินไป กรุณารอสักครู่',
    503: 'ระบบยังตั้งค่าไม่ครบ กรุณาลองภายหลัง',
  };

  /* ---- On-page connectivity check (diagnostics only; never creates data) ---- */
  // The on-page diagnostics panel was removed from the UI; keep the no-op plumbing so
  // nothing here throws if the markup ever comes back.
  const diagButton = document.getElementById('runNetworkCheck');
  const diagOut = document.getElementById('networkCheckOut');
  function diagLine(parts) {
    if (!diagOut) return;
    diagOut.textContent += `${parts.join(' · ')}\n`;
  }
  async function probe(url, options, label) {
    const started = performance.now();
    try {
      const response = await fetch(url, { credentials: 'omit', cache: 'no-store', ...options });
      let body = '';
      try { body = (await response.text()).slice(0, 120); } catch { body = '(no body)'; }
      diagLine([label, `HTTP ${response.status}`, `${Math.round(performance.now() - started)}ms`, `ACAO=${response.headers.get('access-control-allow-origin') || 'none'}`, body.replace(/\s+/g, ' ')]);
    } catch (error) {
      diagLine([label, `BLOCKED ${error?.name || 'Error'}: ${error?.message || ''}`, `${Math.round(performance.now() - started)}ms`]);
    }
  }
  diagButton?.addEventListener('click', async () => {
    if (!diagOut) return;
    const session = readSession();
    diagOut.textContent = '';
    diagLine(['เวลา', new Intl.DateTimeFormat('th-TH', { timeStyle: 'medium', timeZone: 'Asia/Bangkok' }).format(new Date())]);
    diagLine(['origin', String(location.origin)]);
    diagLine(['ผูกล็อกอินในแท็บนี้', session ? `มี (ผู้ใช้ ${String(session.user.id).slice(0, 8)}…)` : 'ไม่มี']);
    diagLine(['UA', navigator.userAgent]);
    diagLine(['โหมด', matchMedia('(display-mode: standalone)').matches ? 'app-like' : 'browser', `ใน iframe: ${window.self !== window.top ? 'ใช่' : 'ไม่ใช่'}`, `online: ${navigator.onLine}`]);
    await probe(`${cfg.supabaseUrl}/rest/v1/games?select=id&limit=1`, { headers: { apikey: cfg.publishableKey, Accept: 'application/json' } }, 'GET REST /games');
    await probe(`${cfg.supabaseUrl}/functions/v1/arcade-start-session`, {
      method: 'POST',
      headers: { apikey: cfg.publishableKey, 'Content-Type': 'application/json', 'Idempotency-Key': 'web-diagnostic-anon' },
      body: JSON.stringify({ gameId: 'gift-catcher' }),
    }, 'POST start-session (ไม่มี token — คาดหวัง 401)');
    if (session) {
      await probe(`${cfg.supabaseUrl}/rest/v1/profiles?select=user_id&limit=1`, { headers: { apikey: cfg.publishableKey, Authorization: `Bearer ${session.access_token}` } }, 'GET /profiles (มี token)');
      await probe(`${cfg.supabaseUrl}/functions/v1/arcade-start-session`, {
        method: 'POST',
        headers: { apikey: cfg.publishableKey, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey(session.user.id, 'gift-catcher') },
        body: JSON.stringify({ gameId: 'gift-catcher', metadata: { entry: 'arcade-web-diagnostic' } }),
      }, 'POST start-session');
    } else {
      diagLine(['ข้ามการทดสอบแบบมี token', 'ยังไม่ล็อกอินในแท็บนี้']);
    }
    diagLine(['—', 'ส่งข้อความด้านบนให้ผู้ดูแลระบบได้เลย']);
  });

  sourceButtons.forEach(button => {
    button.addEventListener('click', async () => {
      if (button.disabled) return;
      let session = readSession();
      const gameId = button.dataset.gameSource;
      if (!session) {
        session = await readSessionFresh();
      }
      if (!session) {
        /* Session is per-tab: opening the preview in a new tab starts signed out. */
        note(button, 'ยังไม่พบการเข้าสู่ระบบในแท็บนี้ — ไปที่หน้า “โปรไฟล์ของฉัน” แล้วเข้าสู่ระบบในแท็บเดียวกันก่อนกดอีกครั้ง', 'error');
        const goProfile = document.createElement('button');
        goProfile.type = 'button';
        goProfile.className = 'btn btn-secondary';
        goProfile.style.cssText = 'margin-top:8px;font-size:14px;padding:5px 12px';
        goProfile.textContent = 'ไปที่โปรไฟล์เพื่อเข้าสู่ระบบ';
        goProfile.addEventListener('click', () => document.querySelector('.nav-btn[data-page="profile"]')?.click());
        button.closest('.game-card')?.querySelector('.session-note')?.after(goProfile);
        toast('ต้องเข้าสู่ระบบในแท็บนี้ก่อนเริ่มเซสชัน');
        return;
      }
      button.disabled = true;
      note(button, 'กำลังแจ้งเซิร์ฟเวอร์เพื่อเปิดเซสชัน…');
      try {
        try {
          await callStartSession(session, gameId);
        } catch (error) {
          if (error?.status !== 401) throw error;
          const renewed = await readSessionFresh();
          if (!renewed) throw error;
          await callStartSession(renewed, gameId);
        }
        note(button, 'บันทึกเซสชันการเล่นแล้ว · ยังไม่มีการส่งคะแนนหรือให้เหรียญ · เปิดหน้าโปรไฟล์เพื่อดูประวัติ', 'ok');
        toast('เปิดเซสชันการเล่นแล้ว (ยังไม่ได้รับเหรียญ)');
      } catch (error) {
        let friendly;
        if (error?.network) {
          friendly = `เบราว์เซอร์ถูกบล็อกก่อนถึงเซิร์ฟเวอร์ (${error.detail || 'network error'}) · origin: ${error.origin || 'unknown'} — สาเหตุที่พบบ่อย: ส่วนขยายบล็อกโฆษณา/ตัวบล็อกสคริปต์ในเบราว์เซอร์ หรือเน็ตออฟฟิศบล็อก supabase.co`;
        } else if (error?.status === 404) {
          friendly = 'ไม่พบฟังก์ชันเซิร์ฟเวอร์ (404) กรุณาแจ้งผู้ดูแลระบบ';
        } else {
          friendly = errors[error?.status] || 'เริ่มเซสชันไม่สำเร็จ กรุณาลองใหม่ภายหลัง';
        }
        const detail = error?.status ? ` · HTTP ${error.status}${error.code ? ' ' + error.code : ''}` : '';
        note(button, friendly + detail, 'error');
        toast(friendly);
      } finally {
        button.disabled = false;
      }
    });
  });
})();
