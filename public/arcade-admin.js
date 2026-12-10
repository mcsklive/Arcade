/* Christmas Office Arcade 2026 — staff redemption queue (phase 10).
   Visible only to accounts whose profile role is admin; the server enforces that too, this module
   just hides the panel. Decisions go through arcade-admin-rewards, which writes the audit log.
   Coins were already debited when the request was created, so "reject" refunds via the server. */
(() => {
  'use strict';
  const cfg = window.ARCADE_CONFIG;
  const panel = document.getElementById('staffQueuePanel');
  if (!cfg?.supabaseUrl || !panel) return;

  const STORE = 'christmasArcadeAuth.v1';
  let loading = false;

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

  function render(message, kind) {
    panel.replaceChildren(el('h3', '', 'คำขอที่รออนุมัติ'));
    if (message) {
      const note = el('p', kind === 'error' ? 'session-note' : 'sub', message);
      if (kind) note.dataset.kind = kind;
      panel.append(note);
    }
  }

  const LABELS = {
    pending: 'รออนุมัติ',
    approved: 'อนุมัติแล้ว',
    ready_for_collection: 'พร้อมรับของ',
    collected: 'รับของแล้ว',
    rejected: 'ไม่อนุมัติ (คืน CC แล้ว)',
    cancelled: 'ยกเลิก (คืน CC แล้ว)',
  };

  function row(item) {
    const li = el('li', 'list-row');
    li.style.flexWrap = 'wrap';
    const icon = el('span', 'list-icon'); icon.innerHTML = window.arcadeIcons ? window.arcadeIcons.svg('user', 18) : '';
    const copy = el('div', 'list-copy');
    copy.append(
      el('strong', '', `${item.reward_name} · ${item.reference_code}`),
      el('small', '', `${item.nickname} · ${new Intl.NumberFormat('th-TH').format(Number(item.coin_cost))} CC · ขอเมื่อ ${new Intl.DateTimeFormat('th-TH', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Bangkok' }).format(new Date(item.requested_at))}`),
    );
    const badge = el('span', 'locked', LABELS[item.status] || item.status);
    const actions = el('div');
    actions.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;margin-left:auto';
    if (item.status === 'pending' || item.status === 'approved') {
      const next = item.status === 'pending' ? 'approved' : 'ready_for_collection';
      const nextLabel = item.status === 'pending' ? 'อนุมัติ' : 'พร้อมรับของ';
      const ok = el('button', 'btn btn-primary', nextLabel);
      ok.type = 'button';
      ok.addEventListener('click', () => decide(item, next, ok));
      actions.append(ok);
    }
    if (item.status !== 'cancelled' && item.status !== 'rejected') {
      const no = el('button', 'btn btn-secondary', 'ไม่อนุมัติ + คืน CC');
      no.type = 'button';
      no.addEventListener('click', () => decide(item, 'rejected', no));
      actions.append(no);
    }
    li.append(icon, copy, badge, actions);
    return li;
  }

  async function decide(item, decision, button) {
    const verb = decision === 'rejected' ? 'ไม่อนุมัติและคืน CC ให้ผู้เล่น' : `ตั้งสถานะเป็น “${LABELS[decision]}”`;
    if (!window.confirm(`${verb}\n\n${item.reward_name} · ${item.nickname} · ${item.reference_code}`)) return;
    const current = session();
    if (!current) { render('เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่', 'error'); return; }
    button.disabled = true;
    try {
      const response = await fetch(`${cfg.supabaseUrl}/functions/v1/arcade-admin-rewards`, {
        method: 'POST',
        credentials: 'omit',
        cache: 'no-store',
        headers: {
          apikey: cfg.publishableKey,
          Authorization: `Bearer ${current.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ redemptionId: item.id, decision }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        render(payload?.error || `อัปเดตไม่สำเร็จ (HTTP ${response.status})`, 'error');
        setTimeout(load, 1200);
        return;
      }
      await load();
    } catch {
      render('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้', 'error');
      button.disabled = false;
    }
  }

  async function load() {
    if (loading) return;
    const current = session();
    if (!current) { render('ต้องเข้าสู่ระบบก่อน · หน้านี้สำหรับเจ้าหน้าที่เท่านั้น'); return; }
    loading = true;
    try {
      const response = await fetch(`${cfg.supabaseUrl}/functions/v1/arcade-admin-rewards`, {
        method: 'GET',
        credentials: 'omit',
        cache: 'no-store',
        headers: { apikey: cfg.publishableKey, Authorization: `Bearer ${current.access_token}` },
      });
      if (response.status === 403) {
        const nav = document.getElementById('staffNav');
        if (nav) nav.hidden = true;
        render('บัญชีนี้ไม่มีสิทธิ์เจ้าหน้าที่ จึงไม่แสดงคิว');
        return;
      }
      const payload = await response.json().catch(() => null);
      if (!response.ok) { render(payload?.error || `อ่านคิวไม่สำเร็จ (HTTP ${response.status})`, 'error'); return; }
      const items = Array.isArray(payload?.items) ? payload.items : [];
      const nav = document.getElementById('staffNav');
      if (nav) { nav.hidden = false; const pending = items.filter(i => i.status === 'pending').length; nav.dataset.pending = String(pending); }
      panel.replaceChildren(el('h3', '', 'คำขอที่รออนุมัติ'));
      if (!items.length) {
        const empty = el('div', 'empty-state');
        empty.append(el('div', 'empty-ico'), el('strong', '', 'ไม่มีคำขอค้างอยู่ในคิว'), el('p', '', 'คำขอใหม่จะปรากฏที่นี่ · CC ถูกตัดตอนผู้เล่นกดแลก และคืนอัตโนมัติถ้าไม่อนุมัติ'));
        panel.append(empty);
        return;
      }
      const list = el('ul', 'list');
      list.style.cssText = 'list-style:none;padding:0';
      for (const item of items) list.append(row(item));
      panel.append(list, el('p', 'muted', 'อนุมัติ = เปลี่ยนสถานะเท่านั้น · ไม่อนุมัติ = คืน CC และคืนสต็อกอัตโนมัติ · ทุกครั้งถูกบันทึกใน admin_audit_logs'));
    } catch {
      render('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้', 'error');
    } finally { loading = false; }
  }

  // Show the nav entry only for staff: try once, then when the page is opened.
  document.querySelectorAll('.nav-btn[data-page="staff"]').forEach(button => {
    button.addEventListener('click', load);
  });
  load();
})();
