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
    /* the dialog copy of the form is outside #arcadeAuthPanel, so it carries the same rules */
    .auth-box-dialog{display:block}
    .auth-box-dialog .auth-title{margin:0 0 8px;color:var(--ink);font-size:15px;font-weight:500}
    .auth-box-dialog .auth-copy,.auth-box-dialog .auth-note{color:var(--ink-2);line-height:1.65;font-size:14px;margin:0 0 16px}
    .auth-box-dialog .auth-tabs{display:flex;gap:0;margin:0 0 16px;border-bottom:1px solid var(--line)}
    .auth-box-dialog .auth-tab{border:0;border-bottom:2px solid transparent;background:none;color:var(--ink-3);border-radius:0;padding:8px 14px;margin-bottom:-1px;cursor:pointer;font:inherit;font-size:14px}
    .auth-box-dialog .auth-tab[aria-pressed="true"]{background:none;color:var(--ink);border-bottom-color:var(--accent)}
    .auth-box-dialog .auth-field{display:grid;gap:6px;margin:14px 0;color:var(--ink-2);font-weight:500;font-size:14px}
    .auth-box-dialog input{box-sizing:border-box;width:100%;min-height:44px;border:1px solid var(--line-2);border-radius:var(--r-ctl);padding:10px 12px;background:var(--raised);color:var(--ink);font:inherit;font-size:15px;font-weight:400}
    .auth-box-dialog input:focus{outline:2px solid var(--accent);outline-offset:1px;border-color:var(--accent)}
    .auth-box-dialog .auth-actions{display:flex;gap:10px;flex-wrap:wrap;margin-top:16px}
    .auth-box-dialog .auth-privacy{font-size:13px;line-height:1.65;color:var(--ink-3);margin:0 0 12px}
    .auth-box-dialog .auth-message{margin:12px 0 0;font-size:14px;line-height:1.6;color:var(--ink-2)}
    .auth-box-dialog .auth-message[data-kind="error"]{color:#b4453c}
    .auth-box-dialog .auth-message[data-kind="success"]{color:var(--accent)}
    [data-theme="dark"] .auth-box-dialog .auth-message[data-kind="error"]{color:#e8897f}
    #arcadeAuthPanel .auth-box{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:clamp(16px,3vw,24px);box-shadow:none}
    #arcadeAuthPanel .auth-title{margin:0 0 8px;color:var(--ink);font-size:15px;font-weight:500}
    #arcadeAuthPanel .auth-copy,#arcadeAuthPanel .auth-note{color:var(--ink-2);line-height:1.65;font-size:15.5px;margin:0 0 16px}
    #arcadeAuthPanel .auth-tabs{display:flex;gap:0;margin:0 0 16px;border-bottom:1px solid rgba(255,255,255,.09)}
    #arcadeAuthPanel .auth-tab{border:0;border-bottom:2px solid transparent;background:none;color:var(--ink-3);border-radius:0;padding:8px 14px;margin-bottom:-1px;cursor:pointer;font:inherit;font-size:13px}
    #arcadeAuthPanel .auth-tab[aria-pressed="true"]{background:none;color:var(--ink);border-color:transparent;border-bottom-color:#c9a961}
    #arcadeAuthPanel .auth-field{display:grid;gap:6px;margin:16px 0;color:var(--ink-2);font-weight:500;font-size:15.5px}
    #arcadeAuthPanel input{box-sizing:border-box;width:100%;min-height:40px;border:1px solid var(--line-2);border-radius:8px;padding:8px 12px;background:var(--sunken);color:var(--ink);font:inherit;font-size:14px;font-weight:400}
    #arcadeAuthPanel input:focus{outline:none;border-color:#c9a961}
    #arcadeAuthPanel .auth-actions{display:flex;gap:10px;flex-wrap:wrap;margin-top:16px}
    #arcadeAuthPanel .auth-actions button{font:inherit;cursor:pointer}
    #arcadeAuthPanel .auth-secondary{border:1px solid var(--line-2);background:transparent;color:var(--ink-2);border-radius:8px;padding:9px 14px}
    #arcadeAuthPanel .auth-message{min-height:1.6em;margin:12px 0 0;color:var(--ink-2);font-size:15.5px;line-height:1.58}
    #arcadeAuthPanel .auth-message[data-kind="error"]{color:#e8897f}
    [data-theme="light"] #arcadeAuthPanel .auth-message[data-kind="error"]{color:#9d3f36}
    [data-theme="light"] #arcadeAuthPanel .auth-message[data-kind="success"]{color:#2f6b4f}
    #arcadeAuthPanel .auth-message[data-kind="success"]{color:#6fbf9a}
    #arcadeAuthPanel .auth-privacy{font-size:14.5px;color:var(--ink-3);line-height:1.6;margin:12px 0}
    #arcadeAuthPanel .auth-profile{display:grid;grid-template-columns:1fr auto;gap:14px;align-items:center}
    #arcadeAuthPanel .auth-profile h3{margin:0;color:var(--ink);font-size:16px;font-weight:500}
    #arcadeAuthPanel .auth-profile p{margin:4px 0;color:var(--ink-2);font-size:15.5px}
    #arcadeAuthPanel .auth-actions .auth-danger{border-color:rgba(232,137,127,.35);color:#e8897f}
    #arcadeAuthPanel [hidden]{display:none!important}
    /* ---- profile identity (identity card, pickers, quick stats) ---- */
    #page-profile .pf-grid{display:grid;gap:14px;margin-top:14px}
    #page-profile .pf-identity{display:grid;grid-template-columns:auto 1fr;gap:16px;align-items:center}
    #page-profile .pf-portrait{position:relative;width:76px;height:76px;flex:0 0 auto;display:grid;place-items:center;
      border-radius:20px;border:2px solid var(--line-2);background:var(--raised);color:var(--ink)}
    #page-profile .pf-portrait svg{width:34px;height:34px}
    #page-profile .pf-portrait[data-frame="pine"]{border-color:#6b8f5e;background:rgba(107,143,94,.14);box-shadow:0 0 0 3px rgba(107,143,94,.14)}
    #page-profile .pf-portrait[data-frame="brass"]{border-color:#b99a5b;background:rgba(185,154,91,.14);box-shadow:0 0 0 3px rgba(185,154,91,.16)}
    #page-profile .pf-portrait[data-frame="trophy"]{border-color:#d9b45c;background:rgba(217,180,92,.16);box-shadow:0 0 0 3px rgba(217,180,92,.18)}
    #page-profile .pf-portrait[data-frame="five"]{border-color:#7fa6c9;background:rgba(127,166,201,.16);box-shadow:0 0 0 3px rgba(127,166,201,.18)}
    #page-profile .pf-portrait[data-frame="champion"]{border-color:#c98b7f;background:rgba(201,139,127,.16);box-shadow:0 0 0 3px rgba(201,139,127,.18)}
    #page-profile .pf-portrait[data-frame="all-eight"]{border-color:#8f9fd9;background:rgba(143,159,217,.16);box-shadow:0 0 0 3px rgba(143,159,217,.18)}
    #page-profile .pf-portrait[data-frame="gold"]{border-color:#e0c071;background:rgba(224,192,113,.2);box-shadow:0 0 0 3px rgba(224,192,113,.22)}
    #page-profile .pf-portrait[data-empty="true"]{opacity:.55}
    #page-profile .pf-name{margin:0;font-size:18px;font-weight:600;color:var(--ink);line-height:1.3}
    #page-profile .pf-meta{margin:4px 0 0;font-size:15.5px;color:var(--ink-2);line-height:1.58}
    #page-profile .pf-badges{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
    #page-profile .pf-badge{font-size:13px;line-height:1.25;padding:6px 10px;border-radius:999px;border:1px solid var(--line-2);color:var(--ink-2);background:var(--card)}
    #page-profile .pf-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(96px,1fr));gap:10px;margin:0;padding:0;list-style:none}
    #page-profile .pf-stat{border:1px solid var(--line);border-radius:12px;padding:10px 12px;background:var(--card)}
    #page-profile .pf-stat dt{font-size:14px;color:var(--ink-2);margin:0 0 5px}
    #page-profile .pf-stat dd{margin:0;font-size:17px;font-weight:600;color:var(--ink);font-variant-numeric:tabular-nums;line-height:1.2}
    #page-profile .pf-picker-group{margin:0 0 16px}
    #page-profile .pf-picker-label{display:flex;justify-content:space-between;gap:12px;align-items:baseline;margin:0 0 8px;font-size:14.5px;color:var(--ink-2);font-weight:500}
    #page-profile .pf-picker-label span{font-size:14px;color:var(--ink-3);font-weight:400}
    #page-profile .pf-options{display:grid;grid-template-columns:repeat(auto-fill,minmax(64px,1fr));gap:8px}
    #page-profile .pf-option{position:relative;display:grid;justify-items:center;gap:4px;padding:9px 4px 7px;border:1px solid var(--line-2);
      border-radius:12px;background:var(--card);color:var(--ink);cursor:pointer;font:inherit;font-size:10.5px;line-height:1.2;text-align:center}
    #page-profile .pf-option svg{width:20px;height:20px}
    #page-profile .pf-option[aria-pressed="true"]{border-color:#c9a961;box-shadow:inset 0 0 0 1px #c9a961;background:rgba(201,169,97,.12)}
    #page-profile .pf-option[disabled]{cursor:not-allowed;color:var(--ink-3);background:var(--sunken)}
    #page-profile .pf-option[disabled] svg{opacity:.45}
    #page-profile .pf-option small{font-size:10px;color:var(--ink-3);font-weight:400}
    #page-profile .pf-option[aria-pressed="true"] small{color:var(--ink-2)}
    #page-profile .pf-hint{margin:10px 0 0;font-size:12px;color:var(--ink-2);line-height:1.6}
    .lb-avatar{display:inline-grid;place-items:center;width:22px;height:22px;margin-right:7px;border-radius:7px;
      border:2px solid var(--line-2);background:var(--raised);vertical-align:-6px;color:var(--ink)}
    .lb-avatar svg{width:13px;height:13px}
    .lb-me{color:var(--ink-3);font-weight:400;font-size:12px}
    .list-row[data-mine="true"]{background:rgba(201,169,97,.08);border-radius:10px}
    #page-profile .pf-actions{display:flex;flex-wrap:wrap;gap:10px;margin-top:14px}
    #page-profile .pf-actions .auth-secondary{border:1px solid var(--line-2);background:transparent;color:var(--ink-2);border-radius:8px;padding:9px 14px;font:inherit;cursor:pointer}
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
  // The sign-in box lives in a dialog now: the profile page keeps the card, and a signed-out
  // visitor on the home page gets the same form as a pop-up instead of being routed away.
  const dialog = document.createElement('dialog');
  dialog.id = 'arcadeAuthDialog';
  dialog.className = 'auth-dialog';
  dialog.setAttribute('aria-labelledby', 'arcadeAuthDialogTitle');
  const dialogBody = document.createElement('div');
  dialogBody.className = 'auth-dialog-body';
  const dialogClose = document.createElement('button');
  dialogClose.type = 'button';
  dialogClose.className = 'auth-dialog-close';
  dialogClose.setAttribute('aria-label', 'ปิดหน้าต่างเข้าสู่ระบบ');
  dialogClose.textContent = 'ปิด';
  dialogClose.addEventListener('click', () => dialog.close());
  dialog.append(dialogClose, dialogBody);
  // Must sit on <body>: a modal dialog inside an inactive .page (display:none) cannot paint.
  document.body.append(dialog);
  // The real panel lives on the profile page (all the wiring below queries it there). The
  // dialog gets a live copy: the sign-in form plus a light sign-up switch, so it can never
  // run against a detached node or show a stale signed-in panel.
  const dialogTitle = panel.querySelector('.auth-title');
  if (dialogTitle) dialogTitle.id = 'arcadeAuthDialogTitle';
  const dialogBox = panel.querySelector('.auth-box').cloneNode(true);
  dialogBox.querySelectorAll('[id]').forEach((node) => node.removeAttribute('id'));
  dialogBox.classList.add('auth-box-dialog');
  // place the panel back on the profile page and put the copy in the dialog
  profileCard.insertAdjacentElement('afterend', panel);
  dialogBody.append(dialogBox);
  // the copy's tabs switch between the two forms it already contains
  // Tabs in the copy switch between 'เข้าสู่ระบบ' and 'สร้างบัญชี' (same fields, different
  // button label); everything is handled by handleDialogSubmit below.
  const dialogTabs = [...dialogBox.querySelectorAll('[data-mode]')];
  let dialogMode = 'signin';
  const dialogModeCopy = {
    signin: { label: 'เข้าสู่ระบบ', note: '' },
    signup: {
      label: 'สร้างบัญชี',
      note: 'สร้างบัญชีแล้วระบบจะส่งอีเมลยืนยันก่อนใช้งาน · รหัสผ่านอย่างน้อย 8 ตัวอักษร',
    },
  };
  function paintDialogMode() {
    dialogTabs.forEach((tab) => tab.setAttribute('aria-pressed', String(tab.dataset.mode === dialogMode)));
    const copy = dialogModeCopy[dialogMode];
    const submit = dialogBox.querySelector('.btn-primary');
    if (submit) submit.textContent = copy.label;
    const note = dialogBox.querySelector('.auth-privacy');
    if (note) { note.textContent = copy.note; note.hidden = !copy.note; }
    const password = dialogBox.querySelector('input[name="password"]');
    if (password) password.setAttribute('autocomplete', dialogMode === 'signup' ? 'new-password' : 'current-password');
  }
  function applyDialogMode(mode) {
    dialogMode = mode === 'signup' ? 'signup' : 'signin';
    paintDialogMode();
  }
  dialogTabs.forEach((tab) => tab.addEventListener('click', () => applyDialogMode(tab.dataset.mode)));
  paintDialogMode();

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

  // ---- sign-in dialog ----------------------------------------------------
  // Opened from the signed-out home page. On the profile page the same panel stays inline.
  const dialogForm = dialogBox.querySelector('form');
  const dialogNote = dialogBox.querySelector('.auth-message') || (() => {
    const line = document.createElement('p');
    line.className = 'auth-message';
    line.setAttribute('role', 'status');
    line.setAttribute('aria-live', 'polite');
    dialogBox.append(line);
    return line;
  })();
  function dialogMessage(text, kind = '') {
    dialogNote.textContent = text || '';
    dialogNote.dataset.kind = kind;
  }
  let dialogBusy = false;
  dialogBox.querySelector('.auth-secondary')?.addEventListener('click', async () => {
    const field = dialogForm?.elements.email;
    const email = String(field?.value || '').trim();
    if (!email) { dialogMessage('กรอกอีเมลที่ใช้สมัครก่อน แล้วกดลืมรหัสผ่านอีกครั้ง', 'error'); field?.focus(); return; }
    if (dialogBusy) return;
    dialogBusy = true;
    dialogMessage('กำลังส่งลิงก์ตั้งรหัสผ่านใหม่…');
    try {
      await request(`/auth/v1/recover?redirect_to=${encodeURIComponent(originPath)}`, { method: 'POST', body: { email } });
      dialogMessage('หากอีเมลนี้มีบัญชี ระบบจะส่งลิงก์ตั้งรหัสผ่านใหม่ให้ โปรดตรวจกล่องจดหมายและโฟลเดอร์สแปม', 'success');
    } catch (error) {
      dialogMessage(friendlyError(error, 'recover'), 'error');
    } finally {
      dialogBusy = false;
    }
  });
  dialogForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (dialogBusy) return;
    const email = String(dialogForm.elements.email?.value || '').trim();
    const password = String(dialogForm.elements.password?.value || '');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { dialogMessage('กรอกอีเมลให้ถูกต้อง', 'error'); return; }
    if (password.length < 8) { dialogMessage('รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร', 'error'); return; }
    dialogBusy = true;
    const submit = dialogForm.querySelector('.btn-primary');
    if (submit) submit.disabled = true;
    dialogMessage('กำลังดำเนินการ…');
    try {
      if (dialogMode === 'signup') {
        const payload = await request('/auth/v1/signup', { method: 'POST', body: { email, password } });
        if (payload?.access_token && payload?.refresh_token) {
          saveSession({ access_token: payload.access_token, refresh_token: payload.refresh_token, expires_at: Date.now() + Number(payload.expires_in || 3600) * 1000, user: payload.user });
          await loadProfile(session);
        } else {
          dialogMessage('สร้างบัญชีแล้ว · โปรดตรวจอีเมลเพื่อยืนยันก่อนเข้าสู่ระบบ', 'success');
        }
      } else {
        const payload = await request('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } });
        if (!payload?.access_token) throw new Error('no-token');
        saveSession({ access_token: payload.access_token, refresh_token: payload.refresh_token, expires_at: Date.now() + Number(payload.expires_in || 3600) * 1000, user: payload.user });
        dialogForm.reset();
        await loadProfile(session);
        closeAuthDialog();
      }
    } catch (error) {
      dialogMessage(friendlyError(error, 'signin'), 'error');
    } finally {
      dialogBusy = false;
      if (submit) submit.disabled = false;
    }
  });

  function openAuthDialog(mode) {
    dialogMessage('');
    if (mode) applyDialogMode(mode);
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
    dialogBox.querySelector('input[name="email"]')?.focus({ preventScroll: true });
  }
  function closeAuthDialog() {
    if (dialog.open) dialog.close(); else dialog.removeAttribute('open');
  }
  document.querySelectorAll('[data-auth-open]').forEach((button) => {
    button.addEventListener('click', (event) => {
      event.preventDefault();
      openAuthDialog(button.dataset.authMode || 'signin');
    });
  });
  dialog.addEventListener('click', (event) => { if (event.target === dialog) closeAuthDialog(); });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && dialog.open) closeAuthDialog();
  });

  // ---- home gate ---------------------------------------------------------
  // The home page shows the hero and the rail only while signed out: the dashboard lives
  // inside #homeSignedIn and a short sign-in card takes its place. Nothing here routes the
  // visitor anywhere — `data-auth` on <html> simply flips the CSS.
  const root = document.documentElement;
  function markAuth(signedIn) {
    root.dataset.auth = signedIn ? 'in' : 'out';
  }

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
    if (walletNote) walletNote.textContent = 'เข้าสู่ระบบเพื่อดูยอดคงเหลือของคุณ';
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
      // Every render lands the same text; the delight layer rolls the number when it changes.
      const balanceText = `${new Intl.NumberFormat('th-TH').format(balance)} CC`;
      if (walletBalance.textContent !== balanceText) walletBalance.textContent = balanceText;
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
  /* The wallet and the avatar unlock rule must agree, so both read the same paged ledger. */
  async function readOwnBalance(current) {
    try {
      const rows = await request(`/rest/v1/coin_transactions?select=delta_cc&player_id=eq.${encodeURIComponent(current.user.id)}`, { token: current.access_token, headers: { Range: '0-4999', 'Range-Unit': 'items' } });
      if (!Array.isArray(rows)) return 0;
      const total = rows.reduce((sum, row) => sum + Number(row.delta_cc || 0), 0);
      return Number.isSafeInteger(total) ? total : 0;
    } catch { return 0; }
  }
  /* ---- quick stats for the profile identity card ---------------------------------------------
     Everything here is derived from the player's OWN rows (RLS-scoped): completed sessions, their
     validated scores, their achievements and their overall board rank. No number is invented and a
     failed read shows a dash instead of a guess. */
  let lastStats = null;
  async function loadQuickStats(current) {
    const id = encodeURIComponent(current.user.id);
    try {
      const [sessions, scores, achievements, unlockedRows, board] = await Promise.all([
        request(`/rest/v1/game_sessions?select=game_id,status&player_id=eq.${id}&status=eq.completed`, { token: current.access_token }),
        request(`/rest/v1/game_scores?select=score,status&player_id=eq.${id}&status=eq.validated`, { token: current.access_token }),
        request('/rest/v1/achievements?select=id&is_enabled=eq.true', { token: current.access_token }),
        request(`/rest/v1/player_achievements?select=achievement_id,unlocked_at&player_id=eq.${id}`, { token: current.access_token }),
        request(`/rest/v1/leaderboard_snapshots?select=rank&player_id=eq.${id}&period_type=eq.overall&period_start=is.null&limit=1`, { token: current.access_token }),
      ]);
      if (session?.access_token !== current.access_token) return null;
      const rounds = Array.isArray(sessions) ? sessions.length : 0;
      const distinctGames = new Set((sessions || []).map(row => row.game_id)).size;
      const totalScore = (scores || []).reduce((sum, row) => sum + Number(row.score || 0), 0);
      const unlocked = (unlockedRows || []).filter(row => row.unlocked_at).map(row => row.achievement_id);
      lastStats = {
        rounds,
        distinctGames,
        totalScore,
        overallRank: Array.isArray(board) && board[0]?.rank ? Number(board[0].rank) : 0,
        achievements: unlocked.length,
        achievementTotal: Array.isArray(achievements) ? achievements.length : 0,
        unlocked,
        achievementTitles: Object.fromEntries((Array.isArray(unlockedRows) ? unlockedRows : []).map(row => [row.achievement_id, ''])),
      };
      return lastStats;
    } catch {
      lastStats = null;
      return null;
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
    historyMessage('กำลังโหลดประวัติ…');
    try {
      const rows = await request(`/rest/v1/game_sessions?select=game_id,status,started_at,completed_at&player_id=eq.${encodeURIComponent(current.user.id)}&order=started_at.desc,id.desc&limit=20`, { token: current.access_token });
      if (session?.access_token !== current.access_token) return;
      if (!Array.isArray(rows)) throw new Error('history-response');
      historyMessage(rows.length ? '20 รายการล่าสุด' : 'ยังไม่มีประวัติการเล่น');
      const labels = { active: 'เริ่มเซสชันแล้ว', completed: 'จบเซสชันแล้ว', expired: 'เซสชันหมดอายุ', abandoned: 'ยกเลิกเซสชัน' };
      const list = make('ul', 'list');
      list.style.cssText = 'list-style:none;padding:0';
      for (const row of rows) {
        const item = make('li', 'list-row');
        item.dataset.gameId = row.game_id;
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
  const leaderboardTabs = leaderboardPage ? [...leaderboardPage.querySelectorAll('.arc-tab[data-tab]')] : [];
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
    const host = document.createElement('div');
    wrap.append(host);
    leaderboardPanel.replaceChildren(wrap);
    // The table itself lives in arcade-ui.js so the markup stays in one place.
    const myId = session?.user?.id ? String(session.user.id) : '';
    if (window.arcadeUi?.renderLeaderboardTable) window.arcadeUi.renderLeaderboardTable(host, rows, cards, myId);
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
        const rows = await request(`/rest/v1/profiles?select=user_id,nickname,avatar,frame&user_id=eq.${encodeURIComponent(current.user.id)}&limit=1`, { token: current.access_token });
        if (Array.isArray(rows) && rows[0]) mine.push({ player_id: rows[0].user_id, nickname: rows[0].nickname, avatar: rows[0].avatar, frame: rows[0].frame });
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
    leaderboardMessage('กำลังโหลดอันดับ…', 'อาจใช้เวลาสักครู่');
    try {
      const rows = await fetchSnapshots(period, current);
      if (session?.access_token !== current.access_token) return;
      if (!Array.isArray(rows)) throw new Error('leaderboard-response');
      if (!rows.length) { leaderboardMessage('ยังไม่มีคะแนนจัดอันดับในรอบนี้', 'กลับมาใหม่อีกครั้งเร็ว ๆ นี้'); return; }
      const ids = [...new Set(rows.map(row => row.player_id))];
      let cards = [];
      try {
        // Public cards expose nickname + avatar only, never emails or profile rows.
        cards = await request('/rest/v1/rpc/arcade_public_player_cards', { method: 'POST', token: current.access_token, body: { p_player_ids: ids } });
        if (!Array.isArray(cards) || !cards.length) cards = await fallbackCards(ids, current);
      } catch { cards = await fallbackCards(ids, current); }
      if (session?.access_token !== current.access_token) return;
      const rawStart = rows[0]?.__periodStart || rows[0]?.period_start;
      const periodLabel = rawStart ? `รอบ: ${new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium', timeZone: 'Asia/Bangkok' }).format(new Date(rawStart))} · อัปเดตหลังจบรอบ` : 'รอบสะสม · อัปเดตหลังจบรอบ';
      renderLeaderboardRows(rows, Array.isArray(cards) ? cards : [], periodLabel);
    } catch {
      if (session?.access_token === current.access_token) leaderboardMessage('โหลดตารางคะแนนไม่ได้', 'อ่านข้อมูลไม่สำเร็จในขณะนี้ หน้านี้จะไม่แสดงตัวเลขหรืออันดับที่เดาจากฝั่งเบราว์เซอร์');
    }
  }
  function resetLeaderboard() { leaderboardMessage('ต้องเข้าสู่ระบบก่อน', 'เข้าสู่ระบบเพื่อดูอันดับของคุณ'); }
  // Period tabs (underline style). "คะแนนเกมเดียว" stays disabled until real per-game data exists.
  leaderboardTabs.forEach((tab) => {
    const period = tab.dataset.tab;
    if (period === 'single') {
      tab.disabled = true;
      tab.setAttribute('aria-disabled', 'true');
      tab.title = 'ต้องมีข้อมูลเกมจริงก่อนจึงจะเปิดใช้ตัวกรองนี้';
      tab.textContent = 'คะแนนเกมเดียว · ยังไม่พร้อม';
      return;
    }
    tab.addEventListener('click', () => loadLeaderboard(session, period));
  });

  // ---- Read-only missions / achievements / rewards / events bindings. Never writes; fail closed. ----
  const missionsPanel = document.getElementById('missionsPanel');
  const achievementList = document.getElementById('achievementList');
  const rewardCatalogPanel = document.getElementById('rewardCatalogPanel');
  const redemptionHistoryPanel = document.getElementById('redemptionHistoryPanel');
  const cafeMenuPanel = document.getElementById('cafeMenuPanel');
  const cafeOrdersPanel = document.getElementById('cafeOrdersPanel');
  // The panel head (title + date range) is static markup; only this body is re-rendered,
  // otherwise every refresh would wipe the date control.
  const cafeOrdersBody = document.getElementById('cafeOrdersBody');
  const serverEventsList = document.getElementById('serverEventsList');
  const bangkokDate = iso => new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium', timeZone: 'Asia/Bangkok' }).format(new Date(iso));
  // YYYY-MM-DD in Bangkok terms, for comparing against the picker's own date strings.
  const bangkokDay = (iso) => {
    const stamp = Date.parse(iso || '');
    if (!Number.isFinite(stamp)) return null;
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(stamp));
  };
  // Committed range from the café picker; null/null = ทุกวัน.
  const cafeRange = { start: null, end: null };
  const cafeRangeControl = document.getElementById('cafeDateRange');
  cafeRangeControl?.addEventListener('arc:range', (event) => {
    cafeRange.start = event.detail?.start || null;
    cafeRange.end = event.detail?.end || null;
    // Re-render the orders list only; the menu and the wallet stay untouched.
    if (typeof loadCafe === 'function') loadCafe(session?.access_token ? session : safeSession()).catch(() => {});
  });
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
      missionsPanel.replaceChildren(signInPrompt('เข้าสู่ระบบเพื่อดูภารกิจของคุณ'));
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
      if (!missions.length) { missionsPanel.replaceChildren(emptyState('compass', 'ยังไม่มีภารกิจ', 'กลับมาใหม่อีกครั้งเร็ว ๆ นี้')); return; }
      const wrap = document.createElement('div');
      wrap.append(make('h3', '', 'ภารกิจในวันนี้'));
      const list = make('ul', 'list'); list.style.cssText = 'list-style:none;padding:0';
      for (const m of missions) {
        const row = progressByMission.get(m.id);
        const item = make('li', 'list-row');
        item.dataset.missionId = m.id;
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
      wrap.append(list, make('p', 'muted', 'ทำสำเร็จแล้วได้ CC เข้ากระเป๋าอัตโนมัติ'));
      missionsPanel.replaceChildren(wrap);
    } catch {
      if (session?.access_token === current.access_token) missionsPanel.replaceChildren(emptyState('alert', 'โหลดภารกิจไม่ได้', 'อ่านข้อมูลไม่สำเร็จในขณะนี้ · ไม่ได้หมายความว่าไม่มีภารกิจ และไม่แสดงข้อมูลสมมติแทน'));
    }
  }
  function resetMissions() { if (missionsPanel) missionsPanel.replaceChildren(signInPrompt('เข้าสู่ระบบเพื่อดูภารกิจของคุณ')); }

  async function loadAchievements(current) {
    if (!achievementList) return;
    if (!current?.access_token || !current.user?.id) { achievementList.replaceChildren(signInPrompt('เข้าสู่ระบบเพื่อดูความสำเร็จของคุณ')); return; }
    try {
      const [achievements, mine] = await Promise.all([
        request(`/rest/v1/achievements?select=id,title_th,description_th,icon,reward_cc,requirement&is_enabled=eq.true&order=created_at.asc&limit=100`, { token: current.access_token }),
        request(`/rest/v1/player_achievements?select=achievement_id,progress,unlocked_at&player_id=eq.${encodeURIComponent(current.user.id)}&limit=200`, { token: current.access_token }),
      ]);
      if (session?.access_token !== current.access_token) return;
      if (!Array.isArray(achievements)) throw new Error('achievements-response');
      const mineMap = new Map(); if (Array.isArray(mine)) for (const row of mine) mineMap.set(row.achievement_id, row);
      if (!achievements.length) { achievementList.replaceChildren(emptyState('medal', 'ยังไม่มีความสำเร็จ', 'กลับมาใหม่อีกครั้งเร็ว ๆ นี้')); return; }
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
      const unlockedCount = achievements.filter(a => Boolean(mineMap.get(a.id)?.unlocked_at)).length;
      setNavCount('achievements', unlockedCount);
      achievementList.replaceChildren(buildAchievementShowcase(unlockedCount, achievements.length), ...nodes);
    } catch {
      if (session?.access_token === current.access_token) achievementList.replaceChildren(emptyState('alert', 'โหลดความสำเร็จไม่ได้', 'อ่านข้อมูลไม่สำเร็จในขณะนี้ · ไม่แสดงข้อมูลสมมติแทน'));
    }
  }
  // A calm trophy shelf built from the same rows the list already renders. No new data source.
  let achievementShowcase = null;
  function buildAchievementShowcase(unlocked, total) {
    const wrap = make('div', 'showcase');
    const pct = total > 0 ? Math.round((unlocked / total) * 100) : 0;
    const head = make('div', 'showcase-head');
    head.append(make('strong', '', 'ตู้โชว์ความสำเร็จ'), make('span', '', `${unlocked}/${total} · ${pct}%`));
    const bar = make('div', 'showcase-bar');
    const fill = make('span', 'showcase-fill');
    fill.style.width = `${pct}%`;
    bar.append(fill);
    const saved = Number(localStorage.getItem('arcadeShowcasePick.v1') || 0);
    const caption = make('small', '', pct >= 100 ? 'เก็บครบทุกความสำเร็จแล้ว' : (unlocked === 0 ? 'เริ่มเก็บความสำเร็จแรกได้เลย' : 'แสดงบนการ์ดโปรไฟล์ของคุณ'));
    wrap.append(head, bar, caption);
    wrap.dataset.unlocked = String(saved);
    achievementShowcase = { unlocked, total, pct };
    return wrap;
  }

  function resetAchievements() { if (achievementList) achievementList.replaceChildren(signInPrompt('เข้าสู่ระบบเพื่อดูความสำเร็จของคุณ')); }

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

  // Shared toast entry point so small modules (the delight layer) can speak with one voice.
  window.arcadeToast = (message) => {
    if (typeof toastLine === 'function') toastLine(message);
  };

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
    confirmEls.title = document.getElementById('redeemConfirmTitle');
    confirmEls.body = document.getElementById('redeemConfirmBody');
    confirmEls.costLabel = document.getElementById('redeemConfirmCostLabel');
    confirmEls.balanceLabel = document.getElementById('redeemConfirmBalanceLabel');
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
  // The confirm dialog is shared by the reward shop and the café; each flow sets its own wording.
  const CONFIRM_COPY = {
    reward: { body: 'เมื่อยืนยัน ระบบจะตัด CC ทันทีและใส่รางวัลเข้ากระเป๋าของคุณ · แลกรางวัลเดิมได้ครั้งเดียว · CC ไม่มีมูลค่าเป็นเงินจริง' },
    cafe: { body: 'เมื่อยืนยัน ระบบจะตัด CC ทันทีและส่งออเดอร์ให้เจ้าของร้านยืนยัน · ถ้าไม่ได้รับอนุมัติ ระบบคืน CC ให้เต็มจำนวน · สั่งเมนูเดิมซ้ำได้ไม่จำกัด · CC ไม่มีมูลค่าเป็นเงินจริง' },
  };

  function askRedeem(reward, balance) {
    const ui = confirmDialog();
    const nf = new Intl.NumberFormat('th-TH');
    const price = Number(reward.coin_price || 0);
    if (!ui.box) return Promise.resolve(false);
    if (ui.title) ui.title.textContent = 'ยืนยันการแลกรางวัล';
    if (ui.body) ui.body.textContent = CONFIRM_COPY.reward.body;
    if (ui.costLabel) ui.costLabel.textContent = 'ใช้คะแนน';
    if (ui.balanceLabel) ui.balanceLabel.textContent = 'คงเหลือหลังแลก';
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
    const price = Number(reward.coin_price || 0);
    // Refuse before the pop-up: asking "confirm?" for something the ledger already says you cannot
    // afford made the dialog feel broken (it always ended in a 402 afterwards).
    if (typeof balance === 'number' && balance < price) {
      toastLine(`CC ไม่พอ · ต้องใช้ ${nf.format(price)} CC แต่มี ${nf.format(balance)} CC · เล่นเกมหรือทำภารกิจเพิ่มเพื่อสะสม`, 'error');
      return;
    }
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
      const done = `แลกสำเร็จ · ${reward.name_th} เข้ากระเป๋าแล้ว${Number.isFinite(balanceAfter) ? ` · คงเหลือ ${nf.format(balanceAfter)} CC` : ''}`;
      toastLine(done, 'ok');
      // Cosmetic celebration only — the server already moved the coins.
      window.arcadePlay?.confetti?.(button || rewardCatalogPanel, 22);
      const reference = payload?.referenceCode ? ` · รหัสอ้างอิง ${payload.referenceCode}` : '';
      // loadProfile() re-renders the wallet, the shop row ("แลกแล้ว") and the prize list from the
      // server; pass the confirmation as its notice so the result stays on screen, not just in a toast.
      await loadProfile(current, `${done}${reference}`);
    } catch {
      toastLine('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาลองใหม่', 'error');
      if (button) button.disabled = false;
      if (ui.box) ui.box.hidden = true;
    }
  }
  async function loadRewards(current) {
    if (!rewardCatalogPanel) return;
    if (!current?.access_token || !current.user?.id) { rewardCatalogPanel.replaceChildren(make('h3', '', 'ร้านรางวัล'), signInPrompt('เข้าสู่ระบบเพื่อดูรางวัลที่แลกได้')); return; }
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
      if (!rewards.length) { rewardCatalogPanel.replaceChildren(make('h3', '', 'ร้านรางวัล'), emptyState('gift', 'ยังไม่มีรางวัล', 'กลับมาใหม่อีกครั้งเร็ว ๆ นี้')); return; }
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
      rewardCatalogPanel.replaceChildren(make('h3', '', 'ร้านรางวัล'), list, make('p', 'muted', 'ยืนยันแล้วจะตัด CC และใส่รางวัลเข้ากระเป๋าทันที'));
    } catch {
      if (session?.access_token === current.access_token) rewardCatalogPanel.replaceChildren(make('h3', '', 'ร้านรางวัล'), emptyState('alert', 'โหลดร้านรางวัลไม่ได้', 'อ่านข้อมูลไม่สำเร็จในขณะนี้ · ไม่แสดงราคาหรือสต็อกสมมติแทน'));
    }
  }
  function resetRewards() { if (rewardCatalogPanel) rewardCatalogPanel.replaceChildren(make('h3', '', 'ร้านรางวัล'), signInPrompt('เข้าสู่ระบบเพื่อดูรางวัลที่แลกได้')); }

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
        item.dataset.rewardId = row.reward_id;
        const copy = make('div', 'list-copy');
        copy.append(make('strong', '', `${rewardName} · ${row.reference_code}`), rr(`ขอบริการเมื่อ ${bangkokDate(row.requested_at)} · ค่าใช้จ่าย ${new Intl.NumberFormat('th-TH').format(row.coin_cost)} CC`));
        item.append(copy, statusBadge(REDEMPTION_LABELS[row.status] || row.status));
        list.append(item);
      }
      redemptionHistoryPanel.replaceChildren(make('h3', '', 'ของรางวัลในกระเป๋า'), list, make('p', 'muted', 'รางวัลที่แลกแล้วจะอยู่ในกระเป๋าทันที'));
    } catch {
      if (session?.access_token === current.access_token) redemptionHistoryPanel.replaceChildren(make('h3', '', 'ของรางวัลในกระเป๋า'), emptyState('alert', 'โหลดรายการรางวัลไม่ได้', 'อ่านข้อมูลไม่สำเร็จในขณะนี้ · ไม่แสดงข้อมูลสมมติแทน'));
    }
  }
  function resetRedemptions() { if (redemptionHistoryPanel) redemptionHistoryPanel.replaceChildren(make('h3', '', 'ของรางวัลในกระเป๋า'), signInPrompt('รายการรางวัลที่คุณแลกจะแสดงหลังเข้าสู่ระบบ')); }

  const EVENT_LABELS = { scheduled: 'เร็ว ๆ นี้', active: 'กำลังจัด · เข้าร่วมผ่านศูนย์เกม', completed: 'จบแล้ว' };
  async function loadEvents(current) {
    if (!serverEventsList) return;
    if (!current?.access_token || !current.user?.id) { serverEventsList.replaceChildren(signInPrompt('เข้าสู่ระบบเพื่อดูอีเวนต์')); return; }
    try {
      const events = await request(`/rest/v1/arcade_events?select=id,title_th,description_th,status,starts_at,ends_at&status=in.(scheduled,active,completed)&order=starts_at.asc&limit=20`, { token: current.access_token });
      if (session?.access_token !== current.access_token) return;
      if (!Array.isArray(events)) throw new Error('events-response');
      if (!events.length) { serverEventsList.replaceChildren(emptyState('bell', 'ยังไม่มีอีเวนต์', 'กลับมาใหม่อีกครั้งเร็ว ๆ นี้')); return; }
      const list = make('ul', 'list'); list.style.cssText = 'list-style:none;padding:0';
      for (const ev of events) {
        const item = make('li', 'list-row');
        item.dataset.eventId = ev.id;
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
  function resetEvents() { if (serverEventsList) serverEventsList.replaceChildren(signInPrompt('เข้าสู่ระบบเพื่อดูอีเวนต์')); }

  /* ---- Café (2026-12-10) ---------------------------------------------------------------------
     Drinks come from arcade_menu_items and every order goes through the arcade-order-drink Edge
     Function, which calls arcade_order_drink: the price, the balance check and the debit all happen
     under a row lock on the server. This code never sends a price and never writes coins. Café
     orders reuse reward_redemptions with kind='cafe', so they are one-per-account exempt. */
  // Icon per drink, keyed by menu slug (the categories are only coffee/tea/cocoa).
  const CAFE_ICONS = {
    'americano': 'cup', 'espresso': 'cup', 'latte': 'latte', 'cappuccino': 'latte',
    'thai-tea': 'tea', 'matcha': 'tea', 'cocoa': 'cocoa', 'lemon-tea': 'tea',
  };
  function cafeIcon(item) {
    const key = CAFE_ICONS[item?.slug] || item?.icon_key || 'cup';
    return window.arcadeIcons?.svg?.(key, 26) || '';
  }
  // "แนะนำวันนี้" is cosmetic only — a date-seeded pick so everyone sees the same cup each day.
  function cafePickOfDay(items) {
    const plain = items.filter(i => !i.is_secret);
    if (!plain.length) return null;
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date());
    let h = 7;
    for (const ch of day + 'barista') h = (h * 31 + ch.charCodeAt(0)) % 100000;
    return plain[h % plain.length];
  }
  const nfTH = new Intl.NumberFormat('th-TH');

  async function cafeStatus(current) {
    const response = await fetch(`${cfg.supabaseUrl}/functions/v1/arcade-order-drink`, {
      method: 'POST', credentials: 'omit', cache: 'no-store',
      headers: { apikey: cfg.publishableKey, Authorization: `Bearer ${current.access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'cafe-status' }),
    });
    if (!response.ok) throw new Error(`status-${response.status}`);
    return response.json();
  }

  function cafeBoard(status) {
    const wrap = make('div', 'cafe-board');
    const streak = Number(status?.streakDays || 0);
    const cupsToday = Number(status?.cupsToday || 0);
    const total = Number(status?.cupsTotal || 0);
    const size = Number(status?.stampThreshold || 10);
    const filled = total > 0 && total % size === 0 ? size : total % size;

    const stats = make('div', 'cafe-stats');
    const stat = (label, value, hint) => {
      const cell = make('div', 'cafe-stat');
      cell.append(make('strong', '', value), make('span', '', label), make('small', '', hint));
      return cell;
    };
    stats.append(
      stat('สตรีคต่อเนื่อง', `${nfTH.format(streak)} วัน`, streak >= 2 ? 'ดื่มต่อเนื่อง รับโบนัสเพิ่ม' : 'ดื่มทุกวันเพื่อสะสมสตรีค'),
      stat('แก้ววันนี้', `${nfTH.format(cupsToday)} แก้ว`, cupsToday === 0 ? 'แก้วแรกของวันมีโบนัสจากบาริสต้า' : 'แก้วถัดไปยังได้ทิปคืน'),
      stat('แก้วสะสม', `${nfTH.format(total)} แก้ว`, `อีก ${nfTH.format(Number(status?.stampsToFree || size))} แก้ว รับฟรี 1 แก้ว`),
    );

    const card = make('div', 'cafe-stampcard');
    const head = make('div', 'cafe-stamphead');
    head.append(make('strong', '', 'บัตรสะสมแก้ว'), make('span', '', `${filled}/${size}`));
    const dots = make('div', 'cafe-stamps');
    for (let i = 0; i < size; i += 1) {
      const dot = make('span', `cafe-stamp${i < filled ? ' is-on' : ''}`, String(i + 1));
      dots.append(dot);
    }
    card.append(head, dots, make('small', '', filled >= size ? 'ครบแล้ว · แก้วถัดไปฟรี' : `อีก ${size - filled} แก้ว ครบ ${size} ฟรี 1 แก้ว`));

    wrap.append(stats, card);
    return wrap;
  }

  async function loadCafe(current) {
    if (!cafeMenuPanel) return;
    if (!current?.access_token || !current.user?.id) {
      cafeMenuPanel.replaceChildren(make('h3', '', 'เมนูเครื่องดื่ม'), signInPrompt('เข้าสู่ระบบเพื่อดูเมนูและราคา'));
      if (cafeOrdersPanel) cafeOrdersBody?.replaceChildren(signInPrompt('เข้าสู่ระบบเพื่อดูออเดอร์และบัตรสะสมแก้วของคุณ'));
      return;
    }
    try {
      const [items, orders, status] = await Promise.all([
        request('/rest/v1/arcade_menu_items?select=id,slug,name_th,description_th,price_cc,category,icon_key,is_secret&is_enabled=eq.true&order=sort_order.asc', { token: current.access_token }),
        request(`/rest/v1/reward_redemptions?select=reference_code,coin_cost,status,requested_at,menu_item_id&player_id=eq.${encodeURIComponent(current.user.id)}&kind=eq.cafe&order=requested_at.desc&limit=20`, { token: current.access_token }).catch(() => []),
        cafeStatus(current).catch(() => null),
      ]);
      if (session?.access_token !== current.access_token) return;
      if (!Array.isArray(items)) throw new Error('menu-response');
      const balance = Number.isFinite(Number(status?.balance)) ? Number(status.balance) : null;
      const pick = cafePickOfDay(items);

      if (!items.length) {
        cafeMenuPanel.replaceChildren(make('h3', '', 'เมนูเครื่องดื่ม'), emptyState('cup', 'ยังไม่มีเมนู', 'กลับมาใหม่อีกครั้งเร็ว ๆ นี้'));
      } else {
        const head = make('div', 'cafe-head');
        head.append(make('p', 'cafe-balance', typeof balance === 'number' ? `คงเหลือ ${nfTH.format(balance)} CC` : 'ยังอ่านยอดคงเหลือไม่ได้'));
        const waiting = Number(status?.pendingOrders || 0);
        if (waiting > 0) {
          head.append(make('p', 'cafe-waiting', `มี ${nfTH.format(waiting)} ออเดอร์รอเจ้าของร้านยืนยัน · ตัด CC แล้ว จะเริ่มนับแก้วเมื่อยืนยัน`));
        }
        const list = make('ul', 'list cafe-list');
        list.style.cssText = 'list-style:none;padding:0';
        for (const item of items) {
          const row = make('li', 'list-row cafe-item');
          row.dataset.menuId = item.id;
          const art = make('span', 'cafe-art');
          art.innerHTML = cafeIcon(item);
          const copy = make('div', 'list-copy');
          const flags = [];
          if (pick && pick.id === item.id) flags.push('แนะนำวันนี้');
          if (item.is_secret) flags.push('เมนูลับ');
          const title = make('strong', '', item.name_th);
          for (const f of flags) {
            const chip = make('span', `cafe-flag${f === 'เมนูลับ' ? ' is-secret' : ''}`, f);
            title.append(chip);
          }
          copy.append(title, rr(`${item.description_th || 'ไม่มีคำอธิบาย'} · ${nfTH.format(item.price_cc)} CC`));
          const action = make('button', 'btn btn-primary', 'สั่งเครื่องดื่ม');
          action.type = 'button';
          action.style.cssText = 'padding:8px 16px;font-size:15px;white-space:nowrap';
          action.addEventListener('click', () => orderDrink(item, action, balance, status));
          row.append(art, copy, action);
          list.append(row);
        }
        const parts = [make('h3', '', 'เมนูเครื่องดื่ม')];
        if (status) parts.push(cafeBoard(status));
        parts.push(head, list,
          make('p', 'muted', 'แก้วแรกของวันรับโบนัสจากบาริสต้า · ทุกแก้วได้ทิปคืน · ครบ 10 แก้วฟรี 1 แก้ว · สั่งซ้ำได้ไม่จำกัด'));
        cafeMenuPanel.replaceChildren(...parts);
      }

      if (cafeOrdersPanel) {
        const mine = Array.isArray(orders) ? orders : [];
        if (!mine.length) {
          cafeOrdersBody?.replaceChildren(emptyState('receipt', 'ยังไม่มีออเดอร์', 'สั่งเครื่องดื่มแล้วรายการจะแสดงที่นี่'));
        } else {
          const nameById = new Map(items.map(i => [i.id, i.name_th]));
          // The date-range control filters the rows already loaded for THIS player — it never
          // hides a server-side fact, it only narrows what the list shows. Rows are local copies.
          const inRange = (row) => {
            const day = bangkokDay(row.requested_at);
            if (!day) return true;
            if (cafeRange.start && day < cafeRange.start) return false;
            if (cafeRange.end && day > cafeRange.end) return false;
            return true;
          };
          const shown = mine.filter(inRange);
          const total = `ดื่มมาแล้ว ${nfTH.format(Number(status?.cupsTotal || mine.length))} แก้ว`;
          if (!shown.length) {
            cafeOrdersBody?.replaceChildren(
              emptyState('receipt', 'ไม่มีออเดอร์ในช่วงนี้', 'เลือก "ทุกวัน" เพื่อดูทั้งหมด'),
              make('p', 'muted', total));
          } else {
            const ol = make('ul', 'list');
            ol.style.cssText = 'list-style:none;padding:0';
            for (const row of shown) {
              const li = make('li', 'list-row');
              const copy = make('div', 'list-copy');
              copy.append(make('strong', '', nameById.get(row.menu_item_id) || 'เครื่องดื่ม'),
                rr(`${row.status === 'cancelled' ? 'ยกเลิกแล้ว ไม่ได้ตัด CC'
                  : row.status === 'pending' ? `ตัด ${nfTH.format(Math.abs(Number(row.coin_cost || 0)))} CC · รอเจ้าของร้านยืนยัน`
                  : row.status === 'rejected' ? 'ไม่อนุมัติ · คืน CC แล้ว'
                  : `ตัด ${nfTH.format(Math.abs(Number(row.coin_cost || 0)))} CC`} · รหัส ${row.reference_code} · ${bangkokDate(row.requested_at)}`));
              li.append(copy, statusBadge(REDEMPTION_LABELS[row.status] || row.status));
              ol.append(li);
            }
            cafeOrdersBody?.replaceChildren(ol,
              make('p', 'muted', cafeRange.start || cafeRange.end
                ? `แสดง ${nfTH.format(shown.length)} จาก ${nfTH.format(mine.length)} ออเดอร์ตามช่วงวันที่ · ${total}`
                : total));
          }
        }
      }
    } catch {
      if (session?.access_token === current.access_token) {
        cafeMenuPanel.replaceChildren(make('h3', '', 'เมนูเครื่องดื่ม'), emptyState('alert', 'โหลดเมนูไม่ได้', 'อ่านข้อมูลไม่สำเร็จในขณะนี้ · ไม่แสดงเมนูหรือราคาสมมติแทน'));
      }
    }
  }

  function askOrder(item, balance) {
    const ui = confirmDialog();
    const price = Number(item.price_cc || 0);
    if (!ui.box) return Promise.resolve(false);
    if (ui.title) ui.title.textContent = 'ยืนยันการสั่งเครื่องดื่ม';
    if (ui.body) ui.body.textContent = CONFIRM_COPY.cafe.body;
    if (ui.costLabel) ui.costLabel.textContent = 'ราคา';
    if (ui.balanceLabel) ui.balanceLabel.textContent = 'คงเหลือหลังสั่ง';
    ui.reward.textContent = item.name_th || 'เครื่องดื่ม';
    ui.cost.textContent = `${nfTH.format(price)} CC`;
    ui.balance.textContent = typeof balance === 'number' ? `${nfTH.format(Math.max(0, balance - price))} CC` : '—';
    ui.note.hidden = true;
    ui.note.textContent = '';
    ui.ok.disabled = false;
    ui.ok.textContent = 'ยืนยันออเดอร์';
    ui.box.hidden = false;
    document.addEventListener('keydown', ui.onKey);
    ui.ok.focus();
    return new Promise((resolve) => { confirmResolve = resolve; });
  }

  async function orderDrink(item, button, balance) {
    if (!item?.id) return;
    const price = Number(item.price_cc || 0);
    if (typeof balance === 'number' && balance < price) {
      toastLine(`CC ไม่พอ · ต้องใช้ ${nfTH.format(price)} CC แต่มี ${nfTH.format(balance)} CC · เล่นเกมหรือทำภารกิจเพิ่มก่อน`, 'error');
      return;
    }
    const ok = await askOrder(item, balance);
    if (!ok) return;
    let current;
    try { current = await validSession(); } catch { toastLine('เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่', 'error'); return; }
    if (button) button.disabled = true;
    const ui = confirmDialog();
    if (ui.ok) { ui.ok.disabled = true; ui.ok.textContent = 'กำลังสั่ง…'; }
    try {
      const response = await fetch(`${cfg.supabaseUrl}/functions/v1/arcade-order-drink`, {
        method: 'POST',
        credentials: 'omit',
        cache: 'no-store',
        headers: {
          apikey: cfg.publishableKey,
          Authorization: `Bearer ${current.access_token}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': `cafe-web-${String(current.user.id).slice(0, 8)}-${Date.now()}`,
        },
        body: JSON.stringify({ menuItemId: item.id }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        toastLine(payload?.error || `สั่งไม่สำเร็จ (HTTP ${response.status})`, 'error');
        if (ui.box) ui.box.hidden = true;
        if (button) button.disabled = false;
        await loadCafe(safeSession());
        return;
      }
      if (ui.box) ui.box.hidden = true;
      const after = Number(payload?.balance ?? NaN);
      const extras = [];
      if (Number(payload?.streakBonus) > 0) extras.push(`บาริสต้าแถม +${nfTH.format(payload.streakBonus)} CC`);
      if (Number(payload?.tipCc) > 0) extras.push(`ทิปคืน +${nfTH.format(payload.tipCc)} CC`);
      if (payload?.stampFull) extras.push('ครบ 10 แก้ว · แก้วนี้ฟรี');
      const done = [
        payload?.status === 'pending'
          ? `ส่งออเดอร์แล้ว · ${payload?.itemName || item.name_th} · รอเจ้าของร้านยืนยัน`
          : `สั่งสำเร็จ · ${payload?.itemName || item.name_th}`,
        Number.isFinite(after) ? `คงเหลือ ${nfTH.format(after)} CC` : '',
        ...extras,
        payload?.referenceCode ? `รหัส ${payload.referenceCode}` : '',
      ].filter(Boolean).join(' · ');
      // Show the receipt straight away, then refresh from the server. allSettled so a hiccup in one
      // panel can never swallow the confirmation or block the other panel from updating.
      toastLine(done, 'ok');
      if (Number.isFinite(after)) {
        const line = cafeMenuPanel?.querySelector('.cafe-balance');
        if (line) line.textContent = `คงเหลือ ${nfTH.format(after)} CC`;
      }
      const fresh = safeSession();
      await Promise.allSettled([loadProfile(fresh), loadCafe(fresh)]);
    } catch {
      toastLine('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาลองใหม่', 'error');
      if (ui.box) ui.box.hidden = true;
      if (button) button.disabled = false;
    }
  }

  /* ---- Fun extras (2026-12-11): trophy shelf on the profile + café stamp card ------------------
     Both read data the page already fetched (achievements, café status). Nothing here writes. */
  const trophyTitles = new Map();
  async function loadTrophyShelf(current) {
    const host = document.getElementById('profileTrophies');
    if (!host) return;
    if (!current?.access_token || !current.user?.id) {
      host.replaceChildren(make('h3', '', 'ตู้โชว์ของฉัน'), signInPrompt('ความสำเร็จที่ปลดล็อกและการ์ดคาเฟ่จะแสดงหลังเข้าสู่ระบบ'));
      return;
    }
    try {
      const [ach, mine, status] = await Promise.all([
        request('/rest/v1/achievements?select=id,title_th&is_enabled=eq.true&limit=100', { token: current.access_token }).catch(() => []),
        request(`/rest/v1/player_achievements?select=achievement_id,unlocked_at&player_id=eq.${encodeURIComponent(current.user.id)}&limit=200`, { token: current.access_token }).catch(() => []),
        cafeStatus(current).catch(() => null),
      ]);
      if (session?.access_token !== current.access_token) return;
      for (const a of Array.isArray(ach) ? ach : []) trophyTitles.set(a.id, a.title_th);
      const unlocked = (Array.isArray(mine) ? mine : []).filter(r => r.unlocked_at).map(r => trophyTitles.get(r.achievement_id)).filter(Boolean);
      const total = Array.isArray(ach) ? ach.length : 0;
      const wrap = make('div', 'profile-shelf');

      const shelf = make('div', 'shelf-block');
      shelf.append(make('strong', '', `ความสำเร็จ ${unlocked.length}/${total}`));
      if (unlocked.length) {
        const chips = make('div', 'shelf-chips');
        for (const title of unlocked.slice(0, 12)) chips.append(make('span', 'shelf-chip', title));
        shelf.append(chips);
      } else {
        shelf.append(make('small', '', 'ยังไม่มีป้าย · เล่นเกมและทำภารกิจเพื่อปลดล็อก'));
      }
      wrap.append(shelf);

      if (status) {
        const size = Number(status.stampThreshold || 10);
        const totalCups = Number(status.cupsTotal || 0);
        const filled = totalCups > 0 && totalCups % size === 0 ? size : totalCups % size;
        const card = make('div', 'shelf-block');
        card.append(make('strong', '', `บัตรคาเฟ่ ${filled}/${size}`));
        const dots = make('div', 'cafe-stamps');
        for (let i = 0; i < size; i += 1) dots.append(make('span', `cafe-stamp${i < filled ? ' is-on' : ''}`, String(i + 1)));
        card.append(dots, make('small', '', `สตรีค ${Number(status.streakDays || 0)} วัน · ดื่มมาแล้ว ${totalCups} แก้ว`));
        wrap.append(card);
      }
      host.replaceChildren(make('h3', '', 'ตู้โชว์ของฉัน'), wrap);
    } catch {
      host.replaceChildren(make('h3', '', 'ตู้โชว์ของฉัน'), emptyState('alert', 'โหลดตู้โชว์ไม่ได้', 'อ่านข้อมูลไม่สำเร็จในขณะนี้'));
    }
  }

  function resetCafe() {
    if (cafeMenuPanel) cafeMenuPanel.replaceChildren(make('h3', '', 'เมนูเครื่องดื่ม'), signInPrompt('เข้าสู่ระบบเพื่อดูเมนูและราคา'));
    if (cafeOrdersPanel) cafeOrdersBody?.replaceChildren(signInPrompt('เข้าสู่ระบบเพื่อดูออเดอร์ของคุณ'));
  }

  function loadReadOnlySections(current) {
    return Promise.allSettled([loadMissions(current), loadAchievements(current), loadRewards(current), loadCafe(current), loadTrophyShelf(current), loadRedemptions(current), loadEvents(current)]);
  }
  function resetReadOnlySections() { resetMissions(); resetAchievements(); resetRewards(); resetCafe(); resetRedemptions(); resetEvents(); }

  /* ---- identity: avatar presets + unlockable frames -------------------------------------------
     The catalogues live in the database (arcade_avatar_presets / arcade_avatar_frames) and the
     unlock rule is enforced by the arcade_profile_cosmetics_guard trigger. This code only decides
     how an option LOOKS (locked / unlocked) so the player knows what to aim for; it never assumes a
     write will succeed. */
  const identity = { presets: [], frames: [], avatar: null, frame: 'none', pickAvatar: null, pickFrame: 'none', menuOpen: false };
  function hashHue(text) {
    let h = 0;
    for (const ch of String(text || '')) h = (h * 31 + ch.codePointAt(0)) % 360;
    return h;
  }
  function presetIcon(key) {
    // profiles.avatar holds an arcade_avatar_presets key, and every key is also an icon name in
    // arcade-icons.js. Asking the icon set directly keeps one catalogue instead of two that can
    // drift apart (a key added to the database used to fall back to the generic account icon).
    const fallback = 'user';
    if (!key) return I(fallback, 22);
    return I(window.arcadeIcons?.names?.includes(key) ? key : fallback, 22);
  }
  function frameRing(frame) {
    const rings = { pine: '#6b8f5e', brass: '#b99a5b', trophy: '#d9b45c', five: '#7fa6c9', champion: '#c98b7f',
      'all-eight': '#8f9fd9', gold: '#e0c071' };
    return rings[frame] || '';
  }
  function lockedReason(item, ctx) {
    if (item.min_cc > 0 && ctx.balance < item.min_cc && !ctx.owned.has(item.achievement_id)) {
      return `ต้องมี ${item.min_cc} CC`;
    }
    if (item.achievement_id && !ctx.owned.has(item.achievement_id)) {
      const title = ctx.achievementTitles[item.achievement_id];
      return title ? `ต้องปลดล็อก ${title}` : 'ยังไม่ปลดล็อก';
    }
    if (item.min_cc > 0 && ctx.balance < item.min_cc) return `ต้องมี ${item.min_cc} CC`;
    return '';
  }
  function isUnlocked(item, ctx) {
    const byAchievement = !item.achievement_id || ctx.owned.has(item.achievement_id);
    const byBalance = !item.min_cc || ctx.balance >= item.min_cc;
    return byAchievement && byBalance;
  }
  async function loadIdentityCatalogues(current) {
    const [presets, frames] = await Promise.all([
      request('/rest/v1/arcade_avatar_presets?select=key,label_th,min_cc,achievement_id,sort_order&order=sort_order', { token: current.access_token }),
      request('/rest/v1/arcade_avatar_frames?select=key,label_th,min_cc,achievement_id,require_rank1,sort_order&order=sort_order', { token: current.access_token }),
    ]);
    identity.presets = Array.isArray(presets) ? presets : [];
    identity.frames = Array.isArray(frames) ? frames : [];
  }
  function identityContext(current, profile) {
    return {
      balance: Number(profile?.__balance ?? 0),
      owned: new Set(profile?.__achievements || []),
      achievementTitles: profile?.__achievementTitles || {},
      self: current.user.id,
    };
  }
  function renderPortrait(frame, avatar) {
    const portrait = make('div', 'pf-portrait');
    portrait.dataset.frame = frame || 'none';
    portrait.dataset.empty = avatar ? 'false' : 'true';
    portrait.innerHTML = avatar ? presetIcon(avatar) : I('user', 22);
    portrait.setAttribute('aria-hidden', 'true');
    return portrait;
  }
  /* The profile header IS the identity card: portrait (avatar + frame), name, and the two
     current choices as pills that scroll to the picker. Reusing .profile-card keeps one header
     instead of stacking a second one underneath it. */
  function renderIdentityCard(profile, current) {
    const card = profileCard;
    card.replaceChildren();
    card.classList.add('pf-identity');
    card.id = 'arcadeIdentityCard';
    // The identity card always shows what the SERVER has, not a pending pick from the picker.
    const avatarKey = profile?.avatar || 'snowflake';
    const frameKey = profile?.frame || 'none';
    const portrait = renderPortrait(frameKey, avatarKey);
    const copy = document.createElement('div');
    copy.append(make('h2', 'pf-name', profile?.nickname || 'ผู้เล่น Arcade'));
    copy.append(make('p', 'pf-meta', 'บัญชีนี้ผูกกับอีเมลของคุณ · ชื่อเล่น ไอคอน และกรอบแสดงต่อผู้เล่นคนอื่นบนตารางคะแนน (ไม่แสดงอีเมล)'));
    const badgeList = make('div', 'pf-badges');
    const presetLabel = identity.presets.find(x => x.key === avatarKey)?.label_th || 'ไอคอนประจำตัว';
    const frameLabel = identity.frames.find(f => f.key === frameKey)?.label_th || 'ไม่มีกรอบ';
    const avatarBtn = make('button', 'pf-badge', 'ไอคอน: ' + presetLabel);
    avatarBtn.type = 'button';
    const frameBtn = make('button', 'pf-badge', 'กรอบ: ' + frameLabel);
    frameBtn.type = 'button';
    const jump = which => {
      const target = document.getElementById('arcadeCosmetics');
      if (!target) return;
      target.scrollIntoView({ block: 'center', behavior: 'smooth' });
      const first = target.querySelector(`.pf-option[data-key]`);
      if (first) first.focus({ preventScroll: true });
    };
    avatarBtn.addEventListener('click', () => jump('avatar'));
    frameBtn.addEventListener('click', () => jump('frame'));
    badgeList.append(avatarBtn, frameBtn);
    copy.append(badgeList);
    card.append(portrait, copy);
    return card;
  }
  function renderCosmeticsPanel(profile, current) {
    const ctx = identityContext(current, profile);
    const panelEl = make('section', 'panel');
    panelEl.id = 'arcadeCosmetics';
    panelEl.append(make('h3', '', 'ไอคอนและกรอบของฉัน'));
    panelEl.append(make('p', 'pf-hint', 'เลือกไอคอนและกรอบที่คุณปลดล็อกแล้ว ทุกอย่างเป็นของประดับ ไม่มีผลต่อคะแนนหรือเหรียญ · เลือกแล้วกด “บันทึกการแสดงตัว”'));

    // avatar picker
    const avatarGroup = make('div', 'pf-picker-group');
    const avatarLabel = make('p', 'pf-picker-label');
    avatarLabel.append(document.createTextNode('ไอคอนประจำตัว'), make('span', '', `${identity.avatar ? 'เลือกแล้ว 1' : 'ยังไม่เลือก'} · ปลดล็อกแล้ว ${identity.presets.filter(p => isUnlocked(p, ctx)).length}/${identity.presets.length}`));
    const avatarOptions = make('div', 'pf-options');
    avatarOptions.setAttribute('role', 'group');
    avatarOptions.setAttribute('aria-label', 'ไอคอนประจำตัว');
    for (const preset of identity.presets) {
      const unlocked = isUnlocked(preset, ctx);
      const btn = make('button', 'pf-option');
      btn.type = 'button';
      btn.dataset.key = preset.key;
      btn.setAttribute('aria-pressed', String((identity.avatar || profile?.avatar) === preset.key));
      btn.disabled = !unlocked;
      const reason = lockedReason(preset, ctx);
      btn.innerHTML = presetIcon(preset.key);
      btn.append(make('small', '', preset.label_th));
      if (!unlocked) btn.append(make('small', '', reason));
      btn.addEventListener('click', () => {
        identity.avatar = preset.key;
        for (const other of avatarOptions.children) other.setAttribute('aria-pressed', String(other.dataset.key === preset.key));
        drawPreview();
      });
      avatarOptions.append(btn);
    }
    avatarGroup.append(avatarLabel, avatarOptions);

    // frame picker
    const frameGroup = make('div', 'pf-picker-group');
    const frameLabelEl = make('p', 'pf-picker-label');
    frameLabelEl.append(document.createTextNode('กรอบโปรไฟล์'), make('span', '', `ปลดล็อกแล้ว ${identity.frames.filter(f => isUnlocked(f, ctx)).length}/${identity.frames.length}`));
    const frameOptions = make('div', 'pf-options');
    frameOptions.setAttribute('role', 'group');
    frameOptions.setAttribute('aria-label', 'กรอบโปรไฟล์');
    for (const frame of identity.frames) {
      const unlocked = isUnlocked(frame, ctx);
      const btn = make('button', 'pf-option');
      btn.type = 'button';
      btn.dataset.key = frame.key;
      btn.setAttribute('aria-pressed', String((identity.frame || profile?.frame) === frame.key));
      btn.disabled = !unlocked;
      const frameIcon = { none: 'frame', pine: 'tree', brass: 'star', trophy: 'trophy', five: 'medal',
        champion: 'trophy', 'all-eight': 'sparkle', gold: 'coin' };
      btn.innerHTML = I(frameIcon[frame.key] || 'frame', 20);
      const ring = frameRing(frame.key);
      if (ring) { btn.style.borderColor = ring; btn.querySelector('svg').style.color = ring; }
      btn.append(make('small', '', frame.label_th));
      if (!unlocked) btn.append(make('small', '', lockedReason(frame, ctx) || 'ยังไม่ปลดล็อก'));
      btn.addEventListener('click', () => {
        identity.frame = frame.key;
        for (const other of frameOptions.children) other.setAttribute('aria-pressed', String(other.dataset.key === frame.key));
        drawPreview();
      });
      frameOptions.append(btn);
    }
    frameGroup.append(frameLabelEl, frameOptions);

    const preview = make('div', 'pf-identity');
    preview.id = 'arcadeIdentityPreview';
    function drawPreview() {
      preview.replaceChildren();
      const portrait = renderPortrait(identity.frame || profile?.frame, identity.avatar || profile?.avatar);
      const copy = document.createElement('div');
      copy.append(make('p', 'pf-name', profile?.nickname || 'ผู้เล่น Arcade'));
      copy.append(make('p', 'pf-meta', 'ตัวอย่างบนตารางคะแนน'));
      preview.append(portrait, copy);
    }
    drawPreview();

    const actions = make('div', 'pf-actions');
    const save = make('button', 'btn btn-primary', 'บันทึกการแสดงตัว');
    save.type = 'button';
    const savedState = () => `${profile?.avatar || ''}|${profile?.frame || 'none'}`;
    let pending = savedState();
    save.addEventListener('click', async () => {
      if (busy) return;
      const next = `${identity.avatar || profile?.avatar}|${identity.frame || profile?.frame}`;
      if (next === savedState()) { setMessage('ไม่มีการเปลี่ยนแปลงให้บันทึก', ''); return; }
      busy = true; save.disabled = true;
      setMessage('กำลังบันทึกการแสดงตัว…');
      try {
        const current = await validSession();
        await request(`/rest/v1/profiles?user_id=eq.${encodeURIComponent(current.user.id)}`, {
          method: 'PATCH', token: current.access_token,
          body: { avatar: identity.avatar || profile?.avatar, frame: identity.frame || profile?.frame },
          headers: { Prefer: 'return=minimal' },
        });
        pending = next;
        await loadProfile(current, 'บันทึกการแสดงตัวแล้ว');
      } catch (error) {
        const code = String(error?.message || '');
        setMessage(code.includes('ปลดล็อก') || code.includes('ไอคอน') || code.includes('กรอบ')
          ? 'ยังไม่เข้าเงื่อนไขปลดล็อก'
          : friendlyError(error, 'profile'), 'error');
      } finally { busy = false; save.disabled = false; }
    });
    const reload = make('button', 'auth-secondary', 'อ่านสถานะล่าสุด');
    reload.type = 'button';
    reload.addEventListener('click', async () => { const current = await validSession(); await loadProfile(current); });
    actions.append(save, reload);

    panelEl.append(avatarGroup, frameGroup, preview, actions);
    void pending;
    return panelEl;
  }
  function renderStats(profile) {
    const box = make('section', 'panel');
    box.id = 'arcadeQuickStats';
    box.append(make('h3', '', 'สรุปของฉัน'));
    const stats = profile?.__stats;
    if (!stats) {
      box.append(make('p', 'muted', 'ยังโหลดสถิติไม่ได้ในขณะนี้'));
      return box;
    }
    const list = make('ul', 'pf-stats');
    const rows = [
      ['ยอด CC', `${new Intl.NumberFormat('th-TH').format(stats.balance)} CC`],
      ['รอบที่เล่นจบ', new Intl.NumberFormat('th-TH').format(stats.rounds)],
      ['เกมที่เคยเล่น', `${stats.distinctGames}/8`],
      ['แต้มรวม', new Intl.NumberFormat('th-TH').format(stats.totalScore)],
      ['อันดับในบอร์ด', stats.overallRank ? `#${stats.overallRank}` : 'ยังไม่อยู่ในบอร์ด'],
      ['ความสำเร็จ', `${stats.achievements}/${stats.achievementTotal}`],
    ];
    for (const [label, value] of rows) {
      const item = make('li', 'pf-stat');
      const dt = make('dt', '', label);
      const dd = make('dd', '', value);
      item.append(dt, dd);
      list.append(item);
    }
    box.append(list);
    return box;
  }
  function clearIdentityPanels() {
    for (const id of ['arcadeIdentityCard', 'arcadeCosmetics', 'arcadeQuickStats']) {
      const el = document.getElementById(id);
      if (el) el.remove();
    }
  }
  function renderSignedOut() {
    markAuth(false);
    clearIdentityPanels();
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
    markAuth(true);
    closeAuthDialog();
    clearIdentityPanels();
    profileCard.replaceChildren();
    const avatarKey = profile?.avatar || 'snowflake';
    const frameKey = profile?.frame || 'none';
    identity.avatar = avatarKey;
    identity.frame = frameKey;
    const avatar = make('div', 'profile-avatar', ''); avatar.innerHTML = presetIcon(avatarKey);
    avatar.dataset.frame = frameKey;
    avatar.style.borderColor = frameRing(frameKey) || '';
    avatar.setAttribute('aria-hidden', 'true');
    const copy = document.createElement('div');
    copy.append(make('h3', '', profile?.nickname || 'ผู้เล่น Arcade'));
    copy.append(make('p', '', profile ? 'เชื่อมต่อโปรไฟล์แล้ว · ชื่อเล่นอาจแสดงต่อผู้เล่นอื่น' : 'เข้าสู่ระบบแล้ว แต่ยังโหลดโปรไฟล์ไม่ได้'));
    profileCard.append(avatar, copy);

    signedIn.replaceChildren();
    if (profile) {
      renderIdentityCard(profile, { user });
      if (!document.getElementById('arcadeQuickStats')) profileCard.insertAdjacentElement('afterend', renderStats(profile));
      try {
        const cosmetics = renderCosmeticsPanel(profile, { user });
        const stats = document.getElementById('arcadeQuickStats');
        if (stats) stats.insertAdjacentElement('afterend', cosmetics);
        else profileCard.insertAdjacentElement('afterend', cosmetics);
      } catch { /* a catalogue failure must not hide sign-in */ }
    }
    signedIn.hidden = false;
    form.hidden = true;
    panel.querySelector('.auth-tabs').hidden = true;
    const editor = make('form', 'auth-edit');
    editor.innerHTML = `
      <h3 class="auth-title">ตั้งค่าโปรไฟล์</h3>
      <label class="auth-field">ชื่อเล่น (2–24 ตัวอักษร)
        <input name="nickname" type="text" minlength="2" maxlength="24" autocomplete="nickname" required>
      </label>
      <p class="pf-hint">ไอคอนและกรอบเลือกได้จากแผง “ไอคอนและกรอบของฉัน” ด้านล่าง · ชื่อเล่นแก้ได้ที่นี่</p>
      <div class="auth-actions"><button class="btn btn-primary" type="submit">บันทึกชื่อเล่น</button><button class="auth-secondary auth-danger" type="button" data-signout>ออกจากระบบ</button></div>`;
    const nickname = editor.elements.nickname;
    nickname.value = profile?.nickname || '';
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
          body: { nickname: nickname.value.trim() },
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
      // Catalogues + stats are needed before the first render so the picker can show locked
      // options with the reason; a catalogue failure still renders the rest of the profile.
      let balance = 0;
      try { await loadIdentityCatalogues(current); } catch { identity.presets = []; identity.frames = []; }
      const stats = await loadQuickStats(current);
      balance = await readOwnBalance(current);
      if (stats) stats.balance = balance;
      profile.__stats = stats || undefined;
      profile.__balance = balance;
      profile.__achievements = stats?.unlocked || [];
      profile.__achievementTitles = stats?.achievementTitles || {};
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
      returnToSignedOutHome();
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
  // Signing out returns the visitor to the signed-out home page at once: no signed-in panel,
  // wallet, history or profile may stay on screen for even a frame.
  function returnToSignedOutHome() {
    closeAuthDialog();
    renderSignedOut();
    const home = document.querySelector('.nav-btn[data-page="home"]');
    if (home) home.click();
    else document.getElementById('main')?.scrollIntoView({ block: 'start' });
    scrollTo({ top: 0, behavior: 'auto' });
    // Belt and braces: drop any leftover signed-in render inside the pages that cache it.
    for (const id of ['arcadeIdentityCard', 'arcadeCosmetics', 'arcadeQuickStats']) {
      document.getElementById(id)?.remove();
    }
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
    returnToSignedOutHome();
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
    /* Shared renderers so the table/leaderboard code does not re-implement avatars or frames. */
    presetIconFor: (key) => presetIcon(key),
    frameRingFor: (frame) => frameRing(frame),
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
    signOut() { return signOut(); },
    openSignIn(mode) { openAuthDialog(mode || 'signin'); },
    getSession() {
      if (!session?.access_token || !session?.user?.id) return null;
      return { access_token: session.access_token, refresh_token: session.refresh_token, expires_at: session.expires_at, user: { id: session.user.id } };
    },
    refresh() { return validSession(); },
  });
  handleAuthCallback().then(handled => { if (!handled) return verifyStoredSession(); }).catch(() => setMessage('ตรวจสอบเซสชันไม่ได้ กรุณาเข้าสู่ระบบใหม่', 'error'));
})();
