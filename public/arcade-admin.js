/* Christmas Office Arcade 2026 — account access management (phase 11).
   The "ผู้ดูแล" page lets an admin set each account's role ('player' | 'admin') and account status
   ('active' | 'suspended') without opening the dashboard. The server is the gate: the JWT's
   profile must be an active admin, arcade-admin-players re-checks it, and
   arcade_admin_set_player_access() checks a third time inside Postgres, refuses self-changes,
   refuses removing the last active admin, and writes admin_audit_logs for every change.
   This module only paints the list and sends the change; nothing here can grant rights. */
(() => {
  'use strict';
  const cfg = window.ARCADE_CONFIG;
  const panel = document.getElementById('staffPlayersPanel');
  const nav = document.getElementById('staffNav');
  const historyNav = document.getElementById('staffHistoryNav');
  const historyPanel = document.getElementById('staffHistoryPanel');
  if (!cfg?.supabaseUrl || !panel || !nav) return;

  const STORE = 'christmasArcadeAuth.v1';
  const ENDPOINT = `${cfg.supabaseUrl}/functions/v1/arcade-admin-players`;
  const APPROVALS = `${cfg.supabaseUrl}/functions/v1/arcade-admin-approvals`;
  const ROLE_LABEL = { player: 'ผู้เล่น', cafe_owner: 'เจ้าของคาเฟ่', admin: 'ผู้ดูแลระบบ' };
  const STATUS_LABEL = { active: 'ใช้งานได้', suspended: 'ระงับการใช้งาน' };
  let loading = false;
  let busy = false;
  let state = { items: [], mine: null, pending: [], autoApprove: false };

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

  function showNav(show) {
    nav.hidden = !show;
    if (!show) showHistoryNav(false);
    if (!show && document.querySelector('.nav-btn.active') === nav) {
      document.querySelector('.nav-btn[data-page="home"]')?.click();
    }
  }

  function formatter() {
    return new Intl.NumberFormat('th-TH');
  }

  function message(text, kind) {
    const note = el('p', 'staff-note', text);
    note.dataset.kind = kind || 'info';
    return note;
  }

  function row(item) {
    const line = el('li', 'staff-row');
    line.dataset.user = item.userId;

    const who = el('div', 'staff-who');
    // Same portrait as the profile identity card: preset icon inside its frame ring, so the
    // admin sees exactly the avatar + frame the player picked (keys, not emoji).
    const avatar = el('span', 'staff-avatar');
    avatar.innerHTML = window.arcadeAuth?.presetIconFor?.(item.avatar) || window.arcadeIcons?.svg?.('user', 20) || '';
    const ring = window.arcadeAuth?.frameRingFor?.(item.frame);
    if (ring) { avatar.style.borderColor = ring; avatar.style.boxShadow = `0 0 0 3px ${ring}33`; }
    avatar.setAttribute('aria-hidden', 'true');
    const names = el('div', 'staff-names');
    names.append(
      el('strong', '', item.nickname),
      el('small', '', `${formatter().format(item.balance)} CC · เข้าร่วม ${new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium', timeZone: 'Asia/Bangkok' }).format(new Date(item.createdAt))}`),
    );
    if (item.isSelf) names.append(el('span', 'staff-tag', 'บัญชีของคุณ'));
    who.append(avatar, names);

    const controls = el('div', 'staff-controls');

    const roleGroup = el('div', 'staff-field');
    const roleId = `staff-role-${item.userId}`;
    roleGroup.append(el('label', '', 'บทบาท'));
    const roleSelect = el('select', 'staff-select');
    roleSelect.id = roleId;
    roleGroup.firstChild.setAttribute('for', roleId);
    for (const value of ['player', 'cafe_owner', 'admin']) {
      const option = el('option', '', ROLE_LABEL[value]);
      option.value = value;
      option.selected = item.role === value;
      roleSelect.append(option);
    }
    roleGroup.append(roleSelect);

    const statusGroup = el('div', 'staff-field');
    const statusId = `staff-status-${item.userId}`;
    statusGroup.append(el('label', '', 'สถานะบัญชี'));
    const statusSelect = el('select', 'staff-select');
    statusSelect.id = statusId;
    statusGroup.firstChild.setAttribute('for', statusId);
    for (const value of ['active', 'suspended']) {
      const option = el('option', '', STATUS_LABEL[value]);
      option.value = value;
      option.selected = item.accountStatus === value;
      statusSelect.append(option);
    }
    statusGroup.append(statusSelect);

    const apply = el('button', 'btn btn-primary staff-apply', 'บันทึก');
    apply.type = 'button';
    apply.disabled = true;

    const lockNote = el('p', 'staff-lock');
    if (item.isSelf) {
      // Self-changes are refused server-side; make that visible instead of failing on click.
      roleSelect.disabled = true;
      statusSelect.disabled = true;
      lockNote.textContent = 'เปลี่ยนสิทธิ์ของบัญชีตัวเองไม่ได้';
    }

    const markDirty = () => {
      const dirty = roleSelect.value !== item.role || statusSelect.value !== item.accountStatus;
      apply.disabled = !dirty || item.isSelf || busy;
    };
    roleSelect.addEventListener('change', markDirty);
    statusSelect.addEventListener('change', markDirty);
    apply.addEventListener('click', () => save(item, roleSelect, statusSelect, apply, line));

    if (!item.isSelf) controls.append(roleGroup, statusGroup, apply);
    else controls.append(roleGroup, statusGroup);
    if (lockNote.textContent) controls.append(lockNote);

    line.append(who, controls);
    return line;
  }

  function paint() {
    panel.replaceChildren(el('h3', '', 'รายชื่อบัญชี'));
    const items = state.items;
    if (!items.length) {
      const empty = el('div', 'empty-state');
      empty.append(el('div', 'empty-ico'), el('strong', '', 'ยังไม่มีบัญชีในระบบ'), el('p', '', 'บัญชีจะปรากฏที่นี่หลังมีผู้สร้างโปรไฟล์'));
      panel.append(empty);
      return;
    }
    const admins = items.filter(i => i.role === 'admin' && i.accountStatus === 'active').length;
    panel.append(el('p', 'sub', `${items.length} บัญชี · ผู้ดูแลที่ใช้งานได้ ${admins} คน`));

    const list = el('ul', 'staff-list');
    for (const item of items) list.append(row(item));
    panel.append(list, el('p', 'staff-foot', 'ทุกการเปลี่ยนสิทธิ์ถูกบันทึกในประวัติผู้ดูแล (admin_audit_logs) · ระงับบัญชี = ผู้เล่นคนนั้นเข้าใช้งานส่วนที่ต้องล็อกอินไม่ได้อีก · ต้องเหลือผู้ดูแลที่ใช้งานได้อย่างน้อยหนึ่งคนเสมอ'));
  }

  async function save(item, roleSelect, statusSelect, button, line) {
    if (busy) return;
    const nextRole = roleSelect.value;
    const nextStatus = statusSelect.value;
    const changes = [];
    if (nextRole !== item.role) changes.push(`บทบาท ${ROLE_LABEL[item.role]} → ${ROLE_LABEL[nextRole]}`);
    if (nextStatus !== item.accountStatus) changes.push(`สถานะ ${STATUS_LABEL[item.accountStatus]} → ${STATUS_LABEL[nextStatus]}`);
    if (!changes.length) return;
    if (nextStatus === 'suspended' && !window.confirm(`ระงับบัญชี ${item.nickname}?\n\n${changes.join('\n')}\n\nผู้เล่นจะเข้าใช้งานส่วนที่ต้องล็อกอินไม่ได้จนกว่าจะเปิดใช้งานอีกครั้ง`)) {
      roleSelect.value = item.role;
      statusSelect.value = item.accountStatus;
      button.disabled = true;
      return;
    }
    const current = session();
    if (!current) { toast('เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่', 'error'); return; }
    busy = true;
    button.disabled = true;
    button.textContent = 'กำลังบันทึก…';
    const body = { userId: item.userId };
    if (nextRole !== item.role) body.role = nextRole;
    if (nextStatus !== item.accountStatus) body.accountStatus = nextStatus;
    try {
      const response = await fetch(ENDPOINT, {
        method: 'POST',
        credentials: 'omit',
        cache: 'no-store',
        headers: {
          apikey: cfg.publishableKey,
          Authorization: `Bearer ${current.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        toast(payload?.error || `บันทึกไม่สำเร็จ (HTTP ${response.status})`, 'error');
        roleSelect.value = item.role;
        statusSelect.value = item.accountStatus;
        button.textContent = 'บันทึก';
        return;
      }
      const result = payload?.result || {};
      item.role = result.role || nextRole;
      item.accountStatus = result.accountStatus || nextStatus;
      toast(`อัปเดต ${item.nickname} แล้ว · ${result.changed === false ? 'ไม่มีอะไรเปลี่ยน' : changes.join(' · ')}`, 'ok');
      await load({ keepScroll: true, silent: true });
    } catch {
      toast('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้', 'error');
      roleSelect.value = item.role;
      statusSelect.value = item.accountStatus;
      button.textContent = 'บันทึก';
    } finally {
      busy = false;
      if (button.isConnected) { button.textContent = 'บันทึก'; button.disabled = true; }
    }
  }

  let toastTimer = 0;
  function toast(text, kind) {
    // Mounted on the page, not inside the panel: paint() replaces the panel's children, and the
    // confirmation must survive the reload that follows a successful save.
    const host = document.getElementById('page-staff') || panel;
    let node = document.getElementById('staffToast');
    if (!node || !node.isConnected) {
      node = el('p', 'staff-toast');
      node.id = 'staffToast';
      node.setAttribute('role', 'status');
      node.setAttribute('aria-live', 'polite');
      host.append(node);
    }
    node.textContent = text;
    node.dataset.kind = kind || 'info';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { node.textContent = ''; node.hidden = true; }, kind === 'error' ? 9000 : 6000);
    node.hidden = false;
  }

  async function load(options = {}) {
    if (loading) return;
    const current = session();
    if (!current) {
      showNav(false);
      panel.replaceChildren(el('h3', '', 'รายชื่อบัญชี'), el('p', 'sub', 'เข้าสู่ระบบด้วยบัญชีผู้ดูแลเพื่อจัดการสิทธิ์'));
      return;
    }
    loading = true;
    if (!options.silent) {
      panel.replaceChildren(el('h3', '', 'รายชื่อบัญชี'), el('p', 'sub', 'กำลังโหลดรายชื่อผู้เล่น…'));
    }
    try {
      const response = await fetch(ENDPOINT, {
        method: 'GET',
        credentials: 'omit',
        cache: 'no-store',
        headers: { apikey: cfg.publishableKey, Authorization: `Bearer ${current.access_token}` },
      });
      if (response.status === 401 || response.status === 403) {
        const payload = await response.json().catch(() => null);
        showNav(false);
        panel.replaceChildren(
          el('h3', '', 'รายชื่อบัญชี'),
          el('p', 'sub', payload?.error || 'บัญชีนี้ไม่มีสิทธิ์ผู้ดูแล'),
        );
        return;
      }
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        panel.replaceChildren(el('h3', '', 'รายชื่อบัญชี'), message(payload?.error || `โหลดรายชื่อไม่สำเร็จ (HTTP ${response.status})`, 'error'));
        return;
      }
      state = { items: Array.isArray(payload?.items) ? payload.items : [], mine: current.user?.id || null };
      const mine = state.items.find(i => i.isSelf);
      state.soloAdmin = state.items.filter(i => i.role === 'admin' && i.accountStatus === 'active').length <= 1;
      if (!mine || mine.role !== 'admin' || mine.accountStatus !== 'active') {
        // Role changed elsewhere (or the session is stale): stop showing the entry at all.
        showNav(false);
        panel.replaceChildren(el('h3', '', 'รายชื่อบัญชี'), el('p', 'sub', 'บัญชีนี้ไม่มีสิทธิ์ผู้ดูแล'));
        return;
      }
      showNav(true);
      paint();
    } catch {
      panel.replaceChildren(el('h3', '', 'รายชื่อบัญชี'), message('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้', 'error'));
    } finally { loading = false; }
  }

  /* ---- pending signups -------------------------------------------------------------------
     New accounts stay unverified until an admin approves them, so no confirmation email has to
     be clicked. Every approve/deny is audited server-side by arcade-admin-approvals. */
  const approvalPanel = document.getElementById('staffApprovalsPanel');

  function approvalRow(item) {
    const li = el('li', 'staff-row');
    li.dataset.user = item.userId;
    const copy = el('div', 'staff-who');
    const when = item.createdAt
      ? new Date(item.createdAt).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Bangkok' })
      : '—';
    copy.append(
      el('strong', '', item.email || item.nickname || 'บัญชีใหม่'),
      el('small', '', `${item.nickname ? `ชื่อในเกม ${item.nickname} · ` : ''}สมัครเมื่อ ${when}${item.rejectedAt ? ' · ถูกปฏิเสธแล้วแต่ลบบัญชีไม่สำเร็จ' : ''}`),
    );
    const actions = el('div', 'staff-actions');
    const ok = el('button', 'btn btn-primary', 'อนุมัติ');
    ok.type = 'button';
    ok.addEventListener('click', () => decideSignup(item, 'approve', ok));
    const no = el('button', 'btn btn-secondary', 'ไม่อนุมัติ');
    no.type = 'button';
    no.addEventListener('click', () => openDeny(item, li, no));
    actions.append(ok, no);
    li.append(copy, actions);
    return li;
  }

  function paintBadge(count) {
    const badge = nav.querySelector('.nav-count');
    if (!badge) return;
    badge.textContent = String(count);
    badge.hidden = !count;
  }

  function paintApprovals() {
    if (!approvalPanel) return;
    paintBadge(state.pending.length);
    approvalPanel.replaceChildren(el('h3', '', 'อนุมัติบัญชีใหม่'),
      el('p', 'sub', state.pending.length
        ? `${state.pending.length} บัญชีรออนุมัติ · อนุมัติแล้วผู้เล่นเข้าสู่ระบบได้ทันทีโดยไม่ต้องกดยืนยันในอีเมล`
        : 'ไม่มีบัญชีรออนุมัติ · ผู้สมัครใหม่จะมาอยู่ที่นี่ให้กดอนุมัติ'));

    if (state.pending.length) {
      const ul = el('ul', 'staff-list');
      for (const item of state.pending) ul.append(approvalRow(item));
      approvalPanel.append(ul);
    }

    const toggle = el('label', 'cafe-check staff-auto');
    const box = el('input');
    box.type = 'checkbox';
    box.checked = Boolean(state.autoApprove);
    box.addEventListener('change', () => setAutoApprove(box.checked));
    toggle.append(box, el('span', '', 'อนุมัติบัญชีใหม่อัตโนมัติทุกคน (ไม่ต้องกดทีละคน)'));
    if (state.soloAdmin) {
      const warn = el('p', 'staff-note', 'ผู้ดูแลที่ใช้งานได้เหลือคนเดียว — ถ้าบัญชีนี้เข้าไม่ได้ จะไม่มีใครอนุมัติบัญชีใหม่ได้เลย ควรเพิ่มผู้ดูแลสำรอง');
      warn.dataset.kind = 'error';
      approvalPanel.append(warn);
    }
    approvalPanel.append(toggle, el('p', 'staff-foot', 'ปิดไว้ = ปลอดภัยที่สุด ต้องมีผู้ดูแลกดอนุมัติทุกครั้ง · ทุกการอนุมัติ/ปฏิเสธถูกบันทึกในประวัติผู้ดูแล'));
  }

  async function loadApprovals() {
    if (!approvalPanel) return;
    const current = session();
    if (!current) { approvalPanel.hidden = true; return; }
    approvalPanel.hidden = false;
    try {
      const response = await fetch(APPROVALS, {
        method: 'GET', credentials: 'omit', cache: 'no-store',
        headers: { apikey: cfg.publishableKey, Authorization: `Bearer ${current.access_token}`, Accept: 'application/json' },
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        approvalPanel.replaceChildren(el('h3', '', 'อนุมัติบัญชีใหม่'), el('p', 'sub', payload?.error || 'โหลดรายการรออนุมัติไม่สำเร็จ'));
        return;
      }
      state.pending = Array.isArray(payload?.items) ? payload.items : [];
      state.autoApprove = payload?.autoApprove === true;
      paintApprovals();
    } catch {
      approvalPanel.replaceChildren(el('h3', '', 'อนุมัติบัญชีใหม่'), el('p', 'sub', 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้'));
    }
  }

  /* Denying is not cosmetic: the account is deleted so the address can sign up cleanly later.
     The admin gets an explicit choice plus the reason, which lands in the audit trail. */
  function openDeny(item, li, trigger) {
    const existing = li.querySelector('.staff-deny');
    if (existing) { existing.remove(); return; }
    const box = el('div', 'staff-deny');
    const note = el('input', 'staff-deny-note');
    note.type = 'text';
    note.placeholder = 'เหตุผล (ไม่บังคับ) เช่น ไม่ใช่พนักงานในบริษัท';
    note.maxLength = 200;
    const keep = el('label', 'staff-deny-keep');
    const keepBox = el('input');
    keepBox.type = 'checkbox';
    keep.append(keepBox, el('span', '', 'ไม่ต้องลบบัญชี (แค่บันทึกว่าไม่อนุมัติ)'));
    const go = el('button', 'btn btn-secondary', 'ยืนยันไม่อนุมัติ');
    go.type = 'button';
    go.addEventListener('click', async () => {
      go.disabled = true;
      go.textContent = 'กำลังบันทึก…';
      await decideSignup(item, 'deny', go, { note: note.value.trim(), deleteAccount: !keepBox.checked });
      box.remove();
    });
    box.append(note, keep, go);
    li.append(box);
    note.focus();
    trigger.setAttribute('aria-expanded', 'true');
  }

  async function decideSignup(item, decision, button, extra = {}) {
    busy = true;
    const label = button.textContent;
    button.disabled = true;
    button.textContent = decision === 'approve' ? 'กำลังอนุมัติ…' : 'กำลังบันทึก…';
    try {
      const current = session();
      const response = await fetch(APPROVALS, {
        method: 'POST', credentials: 'omit', cache: 'no-store',
        headers: { apikey: cfg.publishableKey, Authorization: `Bearer ${current?.access_token || ''}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: decision, userId: item.userId, ...extra }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error || `ดำเนินการไม่สำเร็จ (HTTP ${response.status})`);
      toast(decision === 'approve'
        ? `อนุมัติ ${item.email} แล้ว · ${payload?.mail === 'sent' ? 'ส่งอีเมลแจ้งผู้เล่นแล้ว' : 'เข้าสู่ระบบได้ทันที'}${payload?.alsoApproved ? ` · อนุมัติเพิ่มอีก ${payload.alsoApproved} บัญชี` : ''}`
        : (payload?.deleted
          ? `ลบบัญชี ${item.email} แล้ว · อีเมลนี้สมัครใหม่ได้ถ้าต้องการ`
          : `บันทึกการไม่อนุมัติ ${item.email} แล้ว (ลบบัญชีไม่สำเร็จ — ยังค้างในรายการ)`), payload?.deleted || decision === 'approve' ? 'ok' : 'error');
      await loadApprovals();
      if (!historyNav?.hidden) await loadHistory();
    } catch (error) {
      toast(String(error.message || 'ดำเนินการไม่สำเร็จ'), 'error');
      button.disabled = false;
      button.textContent = label;
    } finally { busy = false; }
  }

  async function setAutoApprove(next) {
    try {
      const current = session();
      const response = await fetch(APPROVALS, {
        method: 'POST', credentials: 'omit', cache: 'no-store',
        headers: { apikey: cfg.publishableKey, Authorization: `Bearer ${current?.access_token || ''}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'policy', autoApprove: next }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error || 'บันทึกการตั้งค่าไม่สำเร็จ');
      state.autoApprove = payload?.autoApprove === true;
      toast(state.autoApprove ? 'เปิดอนุมัติอัตโนมัติ · บัญชีใหม่ใช้งานได้ทันที' : 'ปิดอนุมัติอัตโนมัติ · ต้องกดอนุมัติเองทุกครั้ง', 'ok');
      paintApprovals();
    } catch (error) {
      toast(String(error.message || 'บันทึกการตั้งค่าไม่สำเร็จ'), 'error');
      paintApprovals();
    }
  }

  nav.addEventListener('click', () => { load(); loadApprovals(); });

  /* ---- approval history -------------------------------------------------------------------
     Every approve / deny / auto-approve flip, newest first, with who did it. Read-only. */
  const HIST_KIND = {
    signup_approved: { kind: 'approve', label: 'อนุมัติ' },
    signup_approval_denied: { kind: 'deny', label: 'ไม่อนุมัติ' },
    signup_auto_approve: { kind: 'policy', label: 'สวิตช์อัตโนมัติ' },
  };
  let histFilter = 'all';
  let histRows = [];

  function showHistoryNav(show) {
    if (!historyNav) return;
    historyNav.hidden = !show;
    if (!show && document.querySelector('.nav-btn.active') === historyNav) {
      document.querySelector('.nav-btn[data-page="home"]')?.click();
    }
  }

  function histWhen(value) {
    if (!value) return '—';
    return new Date(value).toLocaleString('th-TH', {
      dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Bangkok',
    });
  }

  function histRow(item) {
    const meta = HIST_KIND[item.action] || { kind: 'policy', label: item.action };
    const li = el('li', 'hist-row');
    const main = el('div', 'hist-main');
    if (item.action === 'signup_auto_approve') {
      main.append(
        el('div', 'hist-mail', item.autoApprove ? 'เปิดอนุมัติบัญชีใหม่อัตโนมัติ' : 'ปิดอนุมัติบัญชีใหม่อัตโนมัติ'),
        el('div', 'hist-meta', `${histWhen(item.createdAt)}${item.actor ? ` · โดย ${item.actor}` : ''}`),
      );
    } else {
      main.append(
        el('div', 'hist-mail', item.email || 'ไม่ทราบอีเมล'),
        el('div', 'hist-meta', [
          histWhen(item.createdAt),
          item.actor ? `โดย ${item.actor}` : (item.approvedBy ? `โดย ${item.approvedBy}` : null),
          item.via === 'auto_approve_queue' ? 'ผ่านคิวอัตโนมัติ' : null,
          item.note ? `หมายเหตุ: ${item.note}` : null,
        ].filter(Boolean).join(' · ')),
      );
    }
    const tag = el('span', 'hist-tag', meta.label);
    tag.dataset.kind = meta.kind;
    li.append(main, tag);
    return li;
  }

  function paintHistory() {
    if (!historyPanel) return;
    historyPanel.replaceChildren(el('h3', '', 'บันทึกการอนุมัติ'));

    const counts = histRows.reduce((acc, r) => {
      const k = (HIST_KIND[r.action] || {}).kind || 'policy';
      acc[k] = (acc[k] || 0) + 1;
      return acc;
    }, {});
    historyPanel.append(el('p', 'sub', histRows.length
      ? `${histRows.length} รายการ · อนุมัติ ${counts.approve || 0} · ไม่อนุมัติ ${counts.deny || 0} · เปลี่ยนสวิตช์ ${counts.policy || 0}`
      : 'ยังไม่มีประวัติ — เมื่อมีการอนุมัติหรือปฏิเสธบัญชี รายการจะมาแสดงที่นี่'));

    const bar = el('div', 'hist-filters');
    for (const [key, label] of [['all', 'ทั้งหมด'], ['approve', 'อนุมัติ'], ['deny', 'ไม่อนุมัติ'], ['policy', 'สวิตช์อัตโนมัติ']]) {
      const btn = el('button', '', `${label}${key === 'all' ? ` (${histRows.length})` : ` (${counts[key] || 0})`}`);
      btn.type = 'button';
      btn.setAttribute('aria-pressed', String(histFilter === key));
      btn.addEventListener('click', () => { histFilter = key; paintHistory(); });
      bar.append(btn);
    }
    historyPanel.append(bar);

    const shown = histRows.filter((r) => histFilter === 'all' || ((HIST_KIND[r.action] || {}).kind || 'policy') === histFilter);
    if (!shown.length) {
      historyPanel.append(el('p', 'staff-foot', 'ไม่มีรายการในหมวดนี้'));
      return;
    }
    const ul = el('ul', 'hist-list');
    for (const item of shown) ul.append(histRow(item));
    historyPanel.append(ul, el('p', 'staff-foot', 'ประวัตินี้แก้ไขหรือลบจากหน้าเว็บไม่ได้ · เก็บใน admin_audit_logs'));
  }

  async function loadHistory() {
    if (!historyPanel) return;
    const current = session();
    if (!current) {
      showHistoryNav(false);
      historyPanel.replaceChildren(el('h3', '', 'บันทึกการอนุมัติ'), el('p', 'sub', 'เข้าสู่ระบบด้วยบัญชีผู้ดูแลเพื่อดูประวัติ'));
      return;
    }
    historyPanel.replaceChildren(el('h3', '', 'บันทึกการอนุมัติ'), el('p', 'sub', 'กำลังโหลดประวัติ…'));
    try {
      const response = await fetch(`${APPROVALS}?view=history&limit=200`, {
        method: 'GET', credentials: 'omit', cache: 'no-store',
        headers: { apikey: cfg.publishableKey, Authorization: `Bearer ${current.access_token}`, Accept: 'application/json' },
      });
      const payload = await response.json().catch(() => null);
      if (response.status === 401 || response.status === 403) {
        showHistoryNav(false);
        historyPanel.replaceChildren(el('h3', '', 'บันทึกการอนุมัติ'), el('p', 'sub', payload?.error || 'บัญชีนี้ไม่มีสิทธิ์ผู้ดูแล'));
        return;
      }
      if (!response.ok) {
        historyPanel.replaceChildren(el('h3', '', 'บันทึกการอนุมัติ'), message(payload?.error || `โหลดประวัติไม่สำเร็จ (HTTP ${response.status})`, 'error'));
        return;
      }
      histRows = Array.isArray(payload?.items) ? payload.items : [];
      showHistoryNav(true);
      paintHistory();
    } catch {
      historyPanel.replaceChildren(el('h3', '', 'บันทึกการอนุมัติ'), message('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้', 'error'));
    }
  }

  historyNav?.addEventListener('click', () => loadHistory());
  // Paint the entry on load only after the server confirms the role, so a player never sees it.
  load();
  // arcade-auth.js has no auth event, so watch the <html data-auth> flag it flips on sign-in /
  // sign-out. Signing out must hide the entry immediately; signing in re-checks the role.
  let lastAuth = document.documentElement.dataset.auth || '';
  new MutationObserver(() => {
    const next = document.documentElement.dataset.auth || '';
    if (next === lastAuth) return;
    lastAuth = next;
    if (next === 'in') load();
    else { busy = false; showNav(false); state = { items: [], mine: null }; }
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-auth'] });
})();
