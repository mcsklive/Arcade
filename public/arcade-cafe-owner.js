/* Christmas Office Arcade 2026 — café owner desk (2026-12-11).
   Two roles can open this page: `cafe_owner` and `admin` (and only while the account is active).
   Everything here goes through arcade-cafe-owner, which re-checks the role on the server; the
   confirm / reject decision and the menu write are both done by SECURITY DEFINER functions in
   Postgres, so this module can never move coins or change a price by itself.
   Pending orders also arrive by email (see arcade-order-drink → notifyNewOrder), so the badge on
   the rail is a reminder, not the only notification. */
(() => {
  'use strict';
  const cfg = window.ARCADE_CONFIG;
  const nav = document.getElementById('cafeOwnerNav');
  const ordersPanel = document.getElementById('cafeOwnerOrdersPanel');
  const menuPanel = document.getElementById('cafeOwnerMenuPanel');
  if (!cfg?.supabaseUrl || !nav || !ordersPanel || !menuPanel) return;

  const STORE = 'christmasArcadeAuth.v1';
  const ENDPOINT = `${cfg.supabaseUrl}/functions/v1/arcade-cafe-owner`;
  const MAIL_ENDPOINT = `${cfg.supabaseUrl}/functions/v1/arcade-cafe-notify-test`;
  const nf = new Intl.NumberFormat('th-TH');
  const STATUS = {
    pending: 'รอยืนยัน',
    approved: 'ยืนยันแล้ว',
    rejected: 'ไม่อนุมัติ · คืน CC แล้ว',
    cancelled: 'ยกเลิก',
    collected: 'รับแล้ว',
    ready_for_collection: 'พร้อมรับ',
  };
  const CATEGORY = { coffee: 'กาแฟ', tea: 'ชา', cocoa: 'โกโก้', other: 'อื่น ๆ' };

  let state = { role: null, orders: [], menu: [], pending: 0, mailState: 'unknown' };
  let loading = false;
  let retryTimer = 0;
  let retryCount = 0;
  let busy = false;
  let pollTimer = 0;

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
  function when(iso) {
    if (!iso) return '';
    return new Intl.DateTimeFormat('th-TH', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Bangkok' }).format(new Date(iso));
  }
  function showNav(show, pending) {
    nav.hidden = !show;
    nav.dataset.pending = String(pending || 0);
    const count = nav.querySelector('.nav-count');
    if (count) {
      count.textContent = String(pending || 0);
      count.hidden = !pending;
    }
    if (!show && document.querySelector('.nav-btn.active') === nav) {
      document.querySelector('.nav-btn[data-page="home"]')?.click();
    }
  }
  function toast(text, kind) {
    const host = document.getElementById('page-cafestaff');
    let node = document.getElementById('cafeOwnerToast');
    if (!node || !node.isConnected) {
      node = el('p', `staff-toast`);
      node.id = 'cafeOwnerToast';
      node.setAttribute('role', 'status');
      node.setAttribute('aria-live', 'polite');
      (host || ordersPanel).append(node);
    }
    node.textContent = text;
    node.dataset.kind = kind || 'info';
    node.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { node.hidden = true; }, kind === 'error' ? 9000 : 6000);
  }

  /* ---- rendering: pending orders ---------------------------------------------------------- */
  function orderRow(order) {
    const li = el('li', 'cafe-order');
    li.dataset.order = order.id;
    const copy = el('div', 'cafe-order-copy');
    const title = el('strong', '', order.itemName || 'เครื่องดื่ม');
    title.append(el('span', `cafe-order-state is-${order.status}`, STATUS[order.status] || order.status));
    copy.append(
      title,
      el('small', '', `${order.playerName} · ${nf.format(Number(order.coinCost || 0))} CC · รหัส ${order.referenceCode} · ${when(order.requestedAt)}`),
    );
    const actions = el('div', 'cafe-order-actions');
    if (order.status === 'pending') {
      const ok = el('button', 'btn btn-primary', 'ยืนยันออเดอร์');
      ok.type = 'button';
      ok.addEventListener('click', () => decide(order, 'confirm', ok));
      const no = el('button', 'btn btn-secondary', 'ไม่อนุมัติ + คืน CC');
      no.type = 'button';
      no.addEventListener('click', () => decide(order, 'reject', no));
      actions.append(ok, no);
    } else {
      actions.append(el('span', 'cafe-order-when', order.resolvedAt ? `จัดการเมื่อ ${when(order.resolvedAt)}` : ''));
    }
    li.append(copy, actions);
    return li;
  }

  function paintOrders() {
    ordersPanel.replaceChildren(el('h3', '', 'ออเดอร์รอยืนยัน'));
    const pending = state.orders.filter((o) => o.status === 'pending');
    const recent = state.orders.filter((o) => o.status !== 'pending').slice(0, 8);
    ordersPanel.append(el('p', 'sub', pending.length
      ? `${nf.format(pending.length)} ออเดอร์รอยืนยัน · กด “ยืนยันออเดอร์” เมื่อทำเครื่องดื่มแล้ว`
      : 'ยังไม่มีออเดอร์รอยืนยัน · ออเดอร์ใหม่จะเด้งที่นี่และส่งอีเมลถึงเจ้าของร้าน'));
    if (pending.length) {
      const ul = el('ul', 'cafe-orders');
      for (const order of pending) ul.append(orderRow(order));
      ordersPanel.append(ul);
    } else {
      const empty = el('div', 'empty-state');
      empty.append(el('div', 'empty-ico'), el('strong', '', 'คิวว่างอยู่'), el('p', '', 'เมื่อผู้เล่นสั่งเครื่องดื่ม ออเดอร์จะรออยู่ที่หน้านี้'));
      ordersPanel.append(empty);
    }
    if (recent.length) {
      ordersPanel.append(el('h4', 'cafe-orders-history', 'จัดการล่าสุด'));
      const ul = el('ul', 'cafe-orders is-history');
      for (const order of recent) ul.append(orderRow(order));
      ordersPanel.append(ul);
    }
    ordersPanel.append(el('p', 'staff-foot', 'ยืนยัน = นับแก้วให้ผู้เล่น · ไม่อนุมัติ = คืน CC เต็มจำนวนให้ผู้เล่นอัตโนมัติ · ทุกครั้งถูกบันทึกในประวัติผู้ดูแล'));

    // Email is optional; say plainly whether it is switched on instead of promising mail that will not come.
    const MAIL_COPY = {
      on: 'อีเมลแจ้งเตือนเปิดอยู่ · ส่งถึงเจ้าของร้านและผู้ดูแลที่ยืนยันอีเมลแล้ว',
      no_recipient: 'อีเมลเปิดอยู่แต่ยังไม่มีผู้รับ · บัญชีเจ้าของร้านต้องยืนยันอีเมลก่อน',
      off: 'อีเมลแจ้งเตือนยังไม่เปิด · ตอนนี้แจ้งเตือนในแอปเท่านั้น',
      unknown: 'กำลังตรวจสอบการแจ้งเตือนทางอีเมล…',
    };
    const mail = el('div', 'cafe-mail');
    mail.append(
      el('span', state.mailState === 'on' ? 'cafe-mail-dot is-on' : 'cafe-mail-dot'),
      el('span', '', MAIL_COPY[state.mailState] || MAIL_COPY.unknown),
    );
    if (state.mailState === 'on') {
      const testBtn = el('button', 'btn btn-secondary cafe-mail-test', 'ส่งอีเมลทดสอบ');
      testBtn.type = 'button';
      testBtn.addEventListener('click', async () => {
        testBtn.disabled = true;
        testBtn.textContent = 'กำลังส่ง…';
        try {
          const live = session();
          const response = await fetch(MAIL_ENDPOINT, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${live?.access_token || ''}` },
            body: '{}',
          });
          const body = await response.json().catch(() => null);
          const map = {
            sent: 'ส่งอีเมลทดสอบแล้ว · เช็กกล่องจดหมายของเจ้าของร้าน',
            no_recipient: 'ไม่พบบัญชีเจ้าของร้านที่ยืนยันอีเมลแล้ว',
            not_configured: 'ยังไม่ได้ตั้งค่า RESEND_API_KEY',
            failed: 'ผู้ให้บริการอีเมลปฏิเสธ · ลองอีกครั้งภายหลัง',
          };
          toast(map[body?.ownerNotify] || body?.error || 'ส่งอีเมลทดสอบไม่สำเร็จ');
        } catch {
          toast('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้');
        } finally {
          testBtn.disabled = false;
          testBtn.textContent = 'ส่งอีเมลทดสอบ';
        }
      });
      mail.append(testBtn);
    }
    ordersPanel.append(mail);
  }

  /* ---- rendering: menu editor ------------------------------------------------------------- */
  function field(label, input) {
    const wrap = el('label', 'cafe-field');
    wrap.append(el('span', '', label), input);
    return wrap;
  }
  function menuEditor(item) {
    const form = el('form', 'cafe-editor');
    form.dataset.item = item?.id || '';
    const isNew = !item;

    const name = el('input', 'staff-select');
    name.name = 'name_th'; name.type = 'text'; name.maxLength = 40; name.required = true;
    name.value = item?.name_th || '';
    name.placeholder = 'เช่น ชาเขียวนม';

    const desc = el('input', 'staff-select');
    desc.name = 'description_th'; desc.type = 'text'; desc.maxLength = 160;
    desc.value = item?.description_th || '';
    desc.placeholder = 'คำอธิบายสั้น ๆ';

    const price = el('input', 'staff-select');
    price.name = 'price_cc'; price.type = 'number'; price.min = '0'; price.max = '999'; price.required = true;
    price.value = String(item?.price_cc ?? 25);

    const category = el('select', 'staff-select');
    category.name = 'category';
    for (const [key, label] of Object.entries(CATEGORY)) {
      const opt = el('option', '', label); opt.value = key; opt.selected = (item?.category || 'coffee') === key; category.append(opt);
    }
    const icon = el('select', 'staff-select');
    icon.name = 'icon_key';
    for (const [key, label] of [['cup', 'แก้วกาแฟ'], ['latte', 'แก้วลาเต้'], ['tea', 'ถ้วยชา'], ['cocoa', 'แก้วโกโก้']]) {
      const opt = el('option', '', label); opt.value = key; opt.selected = (item?.icon_key || 'cup') === key; icon.append(opt);
    }
    const sort = el('input', 'staff-select');
    sort.name = 'sort_order'; sort.type = 'number'; sort.min = '0'; sort.max = '9999';
    sort.value = String(item?.sort_order ?? 100);

    const enabled = el('input');
    enabled.type = 'checkbox'; enabled.name = 'is_enabled';
    enabled.checked = item ? item.is_enabled : true;
    const enabledWrap = el('label', 'cafe-check');
    enabledWrap.append(enabled, el('span', '', 'เปิดขาย'));

    const secret = el('input');
    secret.type = 'checkbox'; secret.name = 'is_secret'; secret.checked = Boolean(item?.is_secret);
    const secretWrap = el('label', 'cafe-check');
    secretWrap.append(secret, el('span', '', 'เมนูลับ'));

    const save = el('button', 'btn btn-primary cafe-save', item ? 'บันทึกการแก้ไข' : 'เพิ่มเมนู');
    save.type = 'submit';
    const cancel = el('button', 'btn btn-secondary cafe-cancel', 'ยกเลิก');
    cancel.type = 'button';
    cancel.addEventListener('click', () => { form.remove(); paintMenu(); });

    // Build these two rows in their own variables: Node.append() returns undefined, so passing
    // `el(...).append(...)` straight into form.append() inserts the text "undefined" instead.
    const checks = el('div', 'cafe-checks');
    checks.append(enabledWrap, secretWrap);
    const actions = el('div', 'cafe-editor-actions');
    actions.append(save, cancel);

    form.append(
      field('ชื่อเมนู', name),
      field('คำอธิบาย', desc),
      field('ราคา (CC)', price),
      field('หมวด', category),
      field('ไอคอน', icon),
      field('ลำดับ', sort),
      checks,
      actions,
    );
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (busy) return;
      const payload = {
        id: item?.id || null,
        name_th: name.value.trim(),
        description_th: desc.value.trim(),
        price_cc: Number(price.value),
        category: category.value,
        icon_key: icon.value,
        sort_order: Number(sort.value),
        is_enabled: enabled.checked,
        is_secret: secret.checked,
        slug: item?.slug || '',
        streak_bonus_cc: item?.streak_bonus_cc ?? 0,
        tip_ratio: item?.tip_ratio ?? 0.1,
      };
      if (payload.name_th.length < 2) { toast('ชื่อเมนูต้องมีอย่างน้อย 2 ตัวอักษร', 'error'); name.focus(); return; }
      saveItem(payload, save, Boolean(isNew));
    });
    return form;
  }

  function paintMenu() {
    menuPanel.replaceChildren(el('h3', '', 'จัดการเมนู'), el('p', 'sub', `${nf.format(state.menu.length)} รายการ · ราคาเป็น CC และตัดจากกระเป๋าผู้เล่นตอนสั่ง`));
    const add = el('button', 'btn btn-primary cafe-add', 'เพิ่มเมนูใหม่');
    add.type = 'button';
    add.addEventListener('click', () => {
      if (menuPanel.querySelector('.cafe-editor')) return;
      const form = menuEditor(null);
      editorSlot.replaceChildren(form);
      form.querySelector('input')?.focus();
      add.disabled = true;
      form.querySelector('.cafe-cancel')?.addEventListener('click', () => { add.disabled = false; });
    });
    menuPanel.append(add);

    // The editor is inserted here (not appended last) so it sits above the list and the add button
    // always re-enables itself once the editor closes, even if the save failed.
    const editorSlot = el('div', 'cafe-editor-slot');
    menuPanel.append(editorSlot);

    const ul = el('ul', 'cafe-menu-admin');
    for (const item of state.menu) {
      const li = el('li', 'cafe-menu-row');
      li.dataset.item = item.id;
      const art = el('span', 'cafe-menu-art');
      art.innerHTML = window.arcadeIcons?.svg?.(item.icon_key || 'cup', 22) || '';
      const copy = el('div', 'cafe-menu-copy');
      const title = el('strong', '', item.name_th);
      if (!item.is_enabled) title.append(el('span', 'cafe-order-state is-off', 'ปิดขาย'));
      if (item.is_secret) title.append(el('span', 'cafe-order-state is-secret', 'เมนูลับ'));
      copy.append(title, el('small', '', `${nf.format(item.price_cc)} CC · ${CATEGORY[item.category] || item.category}${item.description_th ? ` · ${item.description_th}` : ''}`));
      const actions = el('div', 'cafe-menu-actions');
      const edit = el('button', 'btn btn-secondary cafe-edit', 'แก้ไข');
      edit.type = 'button';
      edit.addEventListener('click', () => openEditor(item, edit));
      const toggle = el('button', 'btn btn-secondary cafe-toggle', item.is_enabled ? 'ปิดขาย' : 'เปิดขาย');
      toggle.type = 'button';
      toggle.addEventListener('click', () => saveItem({ ...item, is_enabled: !item.is_enabled }, toggle, false));
      actions.append(edit, toggle);
      li.append(art, copy, actions);
      ul.append(li);
    }
    menuPanel.append(ul);
  }

  function openEditor(item, button) {
    const existing = menuPanel.querySelector('.cafe-editor');
    if (existing) existing.remove();
    const form = menuEditor(item);
    button.closest('.cafe-menu-row').after(form);
    form.querySelector('input')?.focus();
  }

  /* ---- server calls ------------------------------------------------------------------------ */
  async function post(payload) {
    const current = session();
    if (!current) throw new Error('signed-out');
    const response = await fetch(ENDPOINT, {
      method: 'POST',
      credentials: 'omit',
      cache: 'no-store',
      headers: { apikey: cfg.publishableKey, Authorization: `Bearer ${current.access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error(body?.error || `HTTP ${response.status}`);
    return body;
  }

  async function decide(order, decision, button) {
    if (busy) return;
    const verb = decision === 'confirm'
      ? `ยืนยันออเดอร์ ${order.itemName || ''} ของ ${order.playerName}?`
      : `ไม่อนุมัติออเดอร์ ${order.itemName || ''} ของ ${order.playerName}?\n\nระบบจะคืน ${nf.format(Number(order.coinCost || 0))} CC ให้ผู้เล่นทันที`;
    if (!window.confirm(verb)) return;
    busy = true;
    const label = button.textContent;
    button.disabled = true;
    button.textContent = 'กำลังบันทึก…';
    try {
      const result = await post({ action: 'order', orderId: order.id, decision });
      const refunded = Number(result?.result?.refunded_cc || 0);
      toast(decision === 'confirm'
        ? `ยืนยันออเดอร์ ${order.referenceCode} แล้ว`
        : `ไม่อนุมัติ ${order.referenceCode} · คืน ${nf.format(refunded)} CC ให้ผู้เล่นแล้ว`, 'ok');
      await load({ silent: true });
    } catch (error) {
      toast(error.message === 'signed-out' ? 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่' : String(error.message), 'error');
      button.disabled = false;
      button.textContent = label;
    } finally {
      busy = false;
    }
  }

  async function saveItem(item, button, isNew) {
    if (busy) return;
    busy = true;
    const label = button.textContent;
    button.disabled = true;
    button.textContent = 'กำลังบันทึก…';
    try {
      await post({ action: 'item', item });
      toast(isNew ? `เพิ่มเมนู “${item.name_th}” แล้ว` : `บันทึก “${item.name_th}” แล้ว`, 'ok');
      menuPanel.querySelector('.cafe-editor-slot')?.replaceChildren();
      menuPanel.querySelector('.cafe-add')?.removeAttribute('disabled');
      await load({ silent: true });
    } catch (error) {
      toast(error.message === 'signed-out' ? 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่' : String(error.message), 'error');
      button.disabled = false;
      button.textContent = label;
    } finally {
      busy = false;
    }
  }

  async function load(options = {}) {
    if (loading) return;
    const current = session();
    if (!current?.access_token) {
      showNav(false, 0);
      ordersPanel.replaceChildren(el('h3', '', 'ออเดอร์รอยืนยัน'), el('p', 'sub', 'เข้าสู่ระบบด้วยบัญชีเจ้าของคาเฟ่เพื่อจัดการออเดอร์'));
      menuPanel.replaceChildren(el('h3', '', 'จัดการเมนู'), el('p', 'sub', 'เข้าสู่ระบบเพื่อจัดการเมนู'));
      return;
    }
    loading = true;
    if (!options.silent) {
      ordersPanel.replaceChildren(el('h3', '', 'ออเดอร์รอยืนยัน'), el('p', 'sub', 'กำลังโหลดออเดอร์…'));
    }
    try {
      // `apikey` plus `Accept: application/json` keeps the gateway from answering with raw JSON text
      // and makes a rejected token read as 401 instead of an opaque non-JSON error page.
      const response = await fetch(ENDPOINT, {
        method: 'GET', credentials: 'omit', cache: 'no-store',
        headers: {
          apikey: cfg.publishableKey,
          Authorization: `Bearer ${current.access_token}`,
          Accept: 'application/json',
        },
      });
      if (response.status === 401 || response.status === 403) {
        const body = await response.json().catch(() => null);
        showNav(false, 0);
        ordersPanel.replaceChildren(el('h3', '', 'ออเดอร์รอยืนยัน'), el('p', 'sub', body?.error || 'บัญชีนี้ไม่มีสิทธิ์เจ้าของคาเฟ่'));
        menuPanel.replaceChildren(el('h3', '', 'จัดการเมนู'), el('p', 'sub', 'ต้องเข้าสู่ระบบด้วยบัญชีเจ้าของคาเฟ่หรือผู้ดูแลระบบ'));
        return;
      }
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        // A non-JSON body means the edge gateway refused before our code ran (expired or rotated key).
        const reason = body?.error || (body ? `โหลดออเดอร์ไม่สำเร็จ (HTTP ${response.status})`
          : `เซิร์ฟเวอร์ปฏิเสธคำขอ (HTTP ${response.status}) · ลองออกแล้วเข้าสู่ระบบใหม่`);
        const retry = el('button', 'btn btn-secondary cafe-retry', retryCount < 3 ? 'ลองอีกครั้ง' : 'โหลดใหม่');
        retry.type = 'button';
        retry.addEventListener('click', () => { retryCount = 0; load(); });
        ordersPanel.replaceChildren(el('h3', '', 'ออเดอร์รอยืนยัน'), el('p', 'staff-note', reason), retry);
        menuPanel.replaceChildren(el('h3', '', 'จัดการเมนู'), el('p', 'sub', 'โหลดเมนูไม่สำเร็จในรอบนี้'));
        // A 5xx here is usually a brief PostgREST hiccup, so retry quietly a few times before asking.
        if (response.status >= 500 && retryCount < 3) {
          retryCount += 1;
          clearTimeout(retryTimer);
          retryTimer = setTimeout(() => { if (session()?.access_token) load(); }, 5000);
        }
        return;
      }
      state = {
        role: body?.role || null,
        orders: Array.isArray(body?.orders) ? body.orders : [],
        menu: Array.isArray(body?.menu) ? body.menu : [],
        pending: Number(body?.pending || 0),
        mailState: state.mailState,
      };
      retryCount = 0;
      clearTimeout(retryTimer);
      showNav(true, state.pending);
      paintOrders();
      paintMenu();
      refreshMailStatus();
      scheduleNextPoll();
    } catch {
      ordersPanel.replaceChildren(el('h3', '', 'ออเดอร์รอยืนยัน'), el('p', 'staff-note', 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้'));
    } finally {
      loading = false;
    }
  }

  // Ask the mail function whether email is switched on, then repaint the status line if it changed.
  // A failure here is never fatal: the page simply keeps showing the in-app-only wording.
  async function refreshMailStatus() {
    const live = session();
    if (!live?.access_token) return;
    try {
      const response = await fetch(MAIL_ENDPOINT, {
        headers: { Authorization: `Bearer ${live.access_token}` },
      });
      if (!response.ok) return;
      const body = await response.json().catch(() => null);
      if (typeof body?.emailEnabled !== 'boolean') return;
      const next = !body.emailEnabled ? 'off' : (Number(body.recipients || 0) > 0 ? 'on' : 'no_recipient');
      if (next === state.mailState) return;
      state.mailState = next;
      if (document.getElementById('page-cafestaff')?.classList.contains('active')) paintOrders();
    } catch { /* offline: keep the last known state */ }
  }

  // A quiet refresh keeps the queue honest while the owner keeps the tab open. It never touches the
  // panel the owner is typing into (the editor lives outside the two painted lists' inner state).
  function scheduleNextPoll() {
    clearTimeout(pollTimer);
    pollTimer = setTimeout(() => {
      if (document.hidden) { scheduleNextPoll(); return; }
      if (!document.querySelector('.cafe-editor')) load({ silent: true });
      else scheduleNextPoll();
    }, 20000);
  }

  nav.addEventListener('click', () => load());
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !nav.hidden) load({ silent: true });
  });
  let lastAuth = document.documentElement.dataset.auth || '';
  new MutationObserver(() => {
    const next = document.documentElement.dataset.auth || '';
    if (next === lastAuth) return;
    lastAuth = next;
    if (next === 'in') load();
    else { showNav(false, 0); state = { role: null, orders: [], menu: [], pending: 0, mailState: 'unknown' }; }
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-auth'] });
  load();
})();
