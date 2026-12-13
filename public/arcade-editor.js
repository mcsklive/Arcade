/* Christmas Office Arcade 2026 — "โหมดปรับปรุงแก้ไข" (phase 13, v2).
   Lets an admin rewrite the site's own copy from the page itself.

   How copy is identified:
     * `data-edit="<key>"`            on an element whose text is editable
     * `data-edit-attr="placeholder title aria-label"` on an element whose attributes are editable
     * text built by JS goes through window.arcadeT(key, default), which this module swaps once the
       published values have loaded

   What the admin gets:
     * a toggle above the page content (admin only),
     * edit outlines, a running count of unsaved changes,
     * a searchable list of every editable string, including ones on hidden pages/tabs,
     * attribute editing (placeholder / title / aria-label) in the same panel,
     * บันทึก (publish now) and บันทึกเป็นฉบับร่าง (publish later from the history drawer),
     * ประวัติการแก้ไข with one-click rollback per version,
     * คืนค่าข้อความนี้ to fall back to the wording that shipped in the HTML.

   Writes only ever go through SECURITY DEFINER RPCs that re-check the admin role in Postgres. */
(() => {
  'use strict';
  const cfg = window.ARCADE_CONFIG;
  if (!cfg?.supabaseUrl) return;
  const STORE = 'christmasArcadeAuth.v1';
  const ATTRS = ['placeholder', 'title', 'aria-label'];
  const LABEL = {
    'hero.line1': 'หน้าแรก · พาดหัวบรรทัดแรก',
    'hero.line2': 'หน้าแรก · พาดหัวบรรทัดที่สอง',
    'hero.sub': 'หน้าแรก · คำโปรย',
  };

  let canEdit = false;
  let editing = false;
  let liveOverrides = new Map();
  let draftOverrides = new Map();
  const saved = new Map();     // key -> value currently applied (live)
  const pending = new Map();   // key -> unsaved editor value
  let bar = null;
  let barCount = null;
  let toolbar = null;
  let drawer = null;
  let busy = false;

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
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
    const text = await response.text();
    let payload = null;
    try { payload = text ? JSON.parse(text) : null; } catch { payload = null; }
    if (!response.ok) {
      const error = new Error(payload?.message || payload?.error || `HTTP ${response.status}`);
      error.status = response.status;
      throw error;
    }
    return payload;
  }

  function toast(text, isError) {
    let node = document.getElementById('editToast');
    if (!node) {
      node = el('div', 'edit-toast');
      node.id = 'editToast';
      node.setAttribute('role', 'status');
      document.body.append(node);
    }
    node.textContent = text;
    node.dataset.kind = isError ? 'error' : 'ok';
    node.classList.add('is-in');
    clearTimeout(node._timer);
    node._timer = setTimeout(() => node.classList.remove('is-in'), 3600);
  }

  /* ------------------------------------------------------------- what is editable --- */
  function textNodes() {
    return [...document.querySelectorAll('[data-edit]')];
  }

  function attrNodes() {
    return [...document.querySelectorAll('[data-edit-attr]')].flatMap((node) =>
      (node.dataset.editAttr || '').split(/\s+/).filter(Boolean).map((attr) => ({ node, attr })));
  }

  const attrKey = (node, attr) => `attr:${node.dataset.edit}\u0001${attr}`;

  // The key the override table uses. Attributes get the `attr:` namespace so they cannot collide.
  function keyOf(node, attr) {
    if (attr) return `attr:${node.dataset.edit}:${attr}`;
    return node.dataset.edit;
  }

  function pageOf(node) {
    const page = node.closest('.page');
    if (!page) return 'ทั้งเว็บ';
    const title = page.querySelector('.page-title');
    return (title?.textContent || page.id.replace('page-', '')).trim();
  }

  function labelOf(node, attr) {
    if (attr) return `${node.dataset.edit} · ${attr === 'aria-label' ? 'คำอธิบายสำหรับอ่านหน้าจอ' : attr === 'title' ? 'ข้อความเมื่อชี้เมาส์' : 'ข้อความตัวอย่างในช่อง'} `;
    const key = node.dataset.edit;
    if (LABEL[key]) return LABEL[key];
    const text = (node.dataset.orig ?? node.textContent).trim().replace(/\s+/g, ' ');
    return text.length > 44 ? `${text.slice(0, 44)}…` : text;
  }

  function currentValue(node, attr) {
    return attr ? (node.getAttribute(attr) || '') : node.textContent.replace(/\s+/g, ' ').trim();
  }

  /* ------------------------------------------------------------ applying overrides --- */
  function applyOverrides() {
    for (const node of textNodes()) {
      const key = node.dataset.edit;
      if (node.dataset.orig === undefined) node.dataset.orig = node.textContent;
      const value = liveOverrides.get(key) ?? pending.get(key);
      if (value !== undefined && value !== '' && node.textContent !== value) node.textContent = value;
      saved.set(key, liveOverrides.get(key) ?? '');
    }
    for (const { node, attr } of attrNodes()) {
      const key = keyOf(node, attr);
      if (node.dataset[`orig${attr.replace(/-/g, '')}`] === undefined) {
        node.dataset[`orig${attr.replace(/-/g, '')}`] = node.getAttribute(attr) || '';
      }
      const value = liveOverrides.get(key) ?? pending.get(key);
      if (value !== undefined && value !== '') node.setAttribute(attr, value);
      saved.set(key, liveOverrides.get(key) ?? '');
    }
    publishLookup();
  }

  /* JS-built copy resolves through window.arcadeT; swap in the published values. */
  const DEFAULTS = { ...(window.arcadeT?._defaults || {}) };
  function publishLookup() {
    const fallback = window.arcadeT?._defaults || DEFAULTS;
    window.arcadeT = (key, def) => {
      if (key && liveOverrides.has(key)) return liveOverrides.get(key);
      if (key && draftOverrides.has(key) && canEdit) return draftOverrides.get(key);
      if (key && Object.prototype.hasOwnProperty.call(fallback, key)) return fallback[key];
      return def ?? key;
    };
    window.arcadeT._defaults = fallback;
  }

  async function loadState() {
    const current = session();
    try {
      const state = await rest('/rest/v1/rpc/arcade_site_text_state', { method: 'POST', body: {} });
      liveOverrides = new Map(Object.entries(state?.live || {}));
      draftOverrides = new Map(Object.entries(state?.draft || {}));
      canEdit = Boolean(state?.isAdmin) || Boolean(current?.access_token && (await isAdminProfile(current)));
    } catch {
      // Fallback for a signed-in admin whose RPC is unavailable: plain public read of live values.
      try {
        const rows = await rest('/rest/v1/arcade_site_text?select=key,value&status=eq.live&limit=500');
        liveOverrides = new Map((rows || []).map((r) => [r.key, r.value]));
      } catch { liveOverrides = new Map(); }
      canEdit = Boolean(current?.access_token) && await isAdminProfile(current);
    }
    applyOverrides();
  }

  async function isAdminProfile(current) {
    if (!current?.user?.id) return false;
    try {
      const rows = await rest(`/rest/v1/profiles?select=role,account_status&user_id=eq.${encodeURIComponent(current.user.id)}&limit=1`);
      const me = rows?.[0];
      return Boolean(me && me.role === 'admin' && me.account_status === 'active');
    } catch { return false; }
  }

  /* --------------------------------------------------------------- edit session --- */
  function markDirty(node, attr) {
    const key = keyOf(node, attr);
    const value = currentValue(node, attr);
    const original = saved.get(key) || '';
    if (value === original || (value === '' && original === '')) pending.delete(key);
    else pending.set(key, value);
    node.classList.toggle('is-dirty', Boolean(pending.get(node.dataset.edit)) ||
      [...pending.keys()].some((k) => k.startsWith(`attr:${node.dataset.edit}:`)));
    paintBar();
    if (drawer && !drawer.hidden) paintDrawer();
  }

  function onInput(event) {
    const node = event.target.closest?.('[data-edit]');
    if (node && node.isContentEditable) markDirty(node);
  }

  function onKeyDown(event) {
    if (event.key === 'Escape' && editing) {
      event.preventDefault();
      // Escape closes the drawer first, then leaves edit mode.
      if (drawer && !drawer.hidden) { closeDrawer(); return; }
      exitEditing(true);
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's' && editing) {
      event.preventDefault();
      saveAll('live');
    }
  }

  function enterEditing() {
    if (editing || !canEdit) return;
    editing = true;
    pending.clear();
    for (const node of textNodes()) {
      node.setAttribute('contenteditable', 'plaintext-only');
      node.setAttribute('spellcheck', 'false');
      node.classList.add('is-editable');
    }
    document.body.classList.add('is-editing');
    document.addEventListener('input', onInput);
    document.addEventListener('keydown', onKeyDown);
    paintToolbar();
    paintBar();
    toast('โหมดปรับปรุงแก้ไข: คลิกข้อความแล้วพิมพ์ได้เลย · กด Ctrl+S เพื่อบันทึก');
  }

  function exitEditing(discard) {
    if (!editing) return;
    editing = false;
    for (const node of textNodes()) {
      node.removeAttribute('contenteditable');
      node.classList.remove('is-editable', 'is-dirty');
      const key = node.dataset.edit;
      if (discard && pending.has(key)) node.textContent = saved.get(key) || node.dataset.orig || node.textContent;
    }
    for (const { node, attr } of attrNodes()) {
      const key = keyOf(node, attr);
      if (discard && pending.has(key)) node.setAttribute(attr, saved.get(key) || '');
      const stored = node.dataset[`orig${attr.replace(/-/g, '')}`];
      if (discard && !saved.get(key) && stored !== undefined) node.setAttribute(attr, stored);
    }
    pending.clear();
    closeDrawer();
    document.body.classList.remove('is-editing');
    document.removeEventListener('input', onInput);
    document.removeEventListener('keydown', onKeyDown);
    paintToolbar();
    paintBar();
  }

  async function saveAll(status) {
    if (!pending.size || busy) return;
    busy = true;
    paintBar();
    try {
      const changes = Object.fromEntries(pending);
      const result = await rest('/rest/v1/rpc/arcade_save_site_text_v2', {
        method: 'POST',
        body: { p_changes: changes, p_status: status },
      });
      for (const [key, value] of pending) {
        (status === 'draft' ? draftOverrides : liveOverrides).set(key, value);
        if (status === 'live') saved.set(key, value);
      }
      const count = result?.saved ?? Object.keys(changes).length;
      pending.clear();
      for (const node of textNodes()) node.classList.remove('is-dirty');
      if (status === 'live') {
        publishLookup();
        toast(`เผยแพร่แล้ว ${count} จุด · ผู้เล่นเห็นข้อความใหม่ทันที`);
      } else {
        toast(`บันทึกฉบับร่าง ${count} จุด · ยังไม่แสดงกับผู้เล่น (กดเผยแพร่จากแผงประวัติ)`);
      }
      if (drawer && !drawer.hidden) await paintHistory();
    } catch (error) {
      toast(error.status === 403 || /42501/.test(error.message) ? 'บัญชีนี้ไม่มีสิทธิ์แก้ไขข้อความ' : (error.message || 'บันทึกไม่สำเร็จ'), true);
    } finally {
      busy = false;
      paintBar();
    }
  }

  async function publishDrafts() {
    if (busy) return;
    busy = true;
    try {
      const result = await rest('/rest/v1/rpc/arcade_publish_site_text', { method: 'POST', body: {} });
      const published = result?.published ?? 0;
      liveOverrides = new Map([...liveOverrides, ...draftOverrides]);
      draftOverrides = new Map();
      applyOverrides();
      toast(published ? `เผยแพร่ฉบับร่าง ${published} จุดแล้ว` : 'ไม่มีฉบับร่างให้เผยแพร่');
      if (drawer && !drawer.hidden) await paintHistory();
    } catch (error) {
      toast(error.message || 'เผยแพร่ไม่สำเร็จ', true);
    } finally {
      busy = false;
      paintBar();
    }
  }

  async function revertAll() {
    const changed = new Set([...pending.keys(), ...[...liveOverrides.keys()]]);
    const target = [...pending.keys()].length ? [...pending.keys()] : [...liveOverrides.keys()];
    if (!target.length) { toast('ยังไม่มีการแก้ไขให้คืนค่า'); return; }
    busy = true;
    try {
      await rest('/rest/v1/rpc/arcade_save_site_text_v2', {
        method: 'POST',
        body: { p_changes: Object.fromEntries(target.map((k) => [k, ''])), p_status: 'live' },
      });
      for (const key of target) {
        liveOverrides.delete(key);
        draftOverrides.delete(key);
        pending.delete(key);
      }
      for (const node of textNodes()) {
        const key = node.dataset.edit;
        node.classList.remove('is-dirty');
        if (!liveOverrides.has(key) && node.dataset.orig !== undefined) node.textContent = node.dataset.orig;
      }
      for (const { node, attr } of attrNodes()) {
        const key = keyOf(node, attr);
        const stored = node.dataset[`orig${attr.replace(/-/g, '')}`];
        if (!liveOverrides.has(key) && stored !== undefined) node.setAttribute(attr, stored);
      }
      publishLookup();
      toast('คืนข้อความต้นฉบับแล้ว');
      if (drawer && !drawer.hidden) await paintHistory();
    } catch (error) {
      toast(error.message || 'คืนค่าไม่สำเร็จ', true);
    } finally {
      busy = false;
      paintBar();
    }
  }

  async function restoreVersion(id) {
    busy = true;
    try {
      const result = await rest('/rest/v1/rpc/arcade_restore_site_text', { method: 'POST', body: { p_history_id: id } });
      if (result?.value === null || result?.value === undefined) liveOverrides.delete(result.key);
      else liveOverrides.set(result.key, result.value);
      applyOverrides();
      toast('ย้อนกลับเป็นเวอร์ชันนั้นแล้ว');
      await paintHistory();
    } catch (error) {
      toast(error.message || 'ย้อนกลับไม่สำเร็จ', true);
    } finally {
      busy = false;
      paintBar();
    }
  }

  /* ------------------------------------------------------------------- drawer --- */
  function ensureDrawer() {
    if (drawer) return drawer;
    drawer = el('aside', 'edit-drawer');
    drawer.id = 'editDrawer';
    drawer.hidden = true;
    drawer.setAttribute('aria-label', 'แผงแก้ไขข้อความ');
    document.body.append(drawer);
    return drawer;
  }

  function closeDrawer() {
    if (!drawer) return;
    drawer.hidden = true;
    document.body.classList.remove('drawer-open');
  }

  function openDrawer(tab) {
    const host = ensureDrawer();
    host.hidden = false;
    document.body.classList.add('drawer-open');
    host.dataset.tab = tab || host.dataset.tab || 'find';
    paintDrawer();
  }

  function paintDrawer() {
    if (!drawer || drawer.hidden) return;
    const tab = drawer.dataset.tab || 'find';
    const head = el('div', 'edit-drawer-head');
    const title = el('strong', '', tab === 'find' ? 'ค้นหา / ทุกจุดที่แก้ได้' : 'ประวัติการแก้ไข');
    const close = el('button', 'edit-drawer-close', '✕');
    close.type = 'button';
    close.setAttribute('aria-label', 'ปิดแผง');
    close.addEventListener('click', closeDrawer);
    head.append(title, close);

    const tabs = el('div', 'edit-drawer-tabs');
    for (const [key, label] of [['find', 'ค้นหา'], ['history', 'ประวัติ']]) {
      const button = el('button', 'edit-tab', label);
      button.type = 'button';
      button.setAttribute('aria-pressed', String(tab === key));
      button.addEventListener('click', () => { drawer.dataset.tab = key; paintDrawer(); });
      tabs.append(button);
    }

    const body = el('div', 'edit-drawer-body');
    drawer.replaceChildren(head, tabs, body);
    if (tab === 'find') paintFinder(body);
    else paintHistory(body);
  }

  function paintFinder(body) {
    const search = el('input', 'edit-search');
    search.type = 'search';
    search.placeholder = 'พิมพ์คำที่ต้องการหา…';
    search.value = drawer.dataset.q || '';
    const list = el('div', 'edit-list');
    body.append(search, list);

    const render = () => {
      const q = (search.value || '').trim().toLowerCase();
      const entries = [];
      for (const node of textNodes()) {
        entries.push({ key: node.dataset.edit, node, attr: null, page: pageOf(node), value: currentValue(node), hidden: !node.offsetParent && !node.closest('.page.active') });
      }
      for (const { node, attr } of attrNodes()) {
        entries.push({ key: keyOf(node, attr), node, attr, page: pageOf(node), value: currentValue(node, attr), hidden: false });
      }
      // Strings the JS builds (window.arcadeT) have no DOM node: list them so they are still editable.
      for (const key of Object.keys(window.arcadeT?._defaults || {})) {
        entries.push({
          key,
          node: null,
          attr: null,
          page: 'ข้อความจากระบบ',
          value: window.arcadeT(key),
          hidden: false,
        });
      }
      const shown = entries
        .filter((e) => !q || e.value.toLowerCase().includes(q) || e.key.toLowerCase().includes(q) || e.page.toLowerCase().includes(q))
        .slice(0, 80);
      list.replaceChildren();
      if (!shown.length) {
        list.append(el('p', 'edit-empty', 'ไม่พบข้อความที่ตรงกับคำค้น'));
        return;
      }
      for (const entry of shown) {
        const row = el('button', 'edit-row');
        row.type = 'button';
        row.dataset.key = entry.key;
        const meta = el('span', 'edit-row-page', `${entry.page}${entry.hidden ? ' · หน้าที่ยังไม่เปิด' : ''}`);
        const text = el('span', 'edit-row-text', entry.value || '(ว่าง)');
        row.append(meta, text);
        if (pending.has(entry.key)) row.classList.add('is-dirty');
        row.addEventListener('click', () => jumpTo(entry));
        list.append(row);
      }
      drawer.dataset.q = search.value || '';
    };

    search.addEventListener('input', render);
    render();

    if (draftOverrides.size) {
      const publish = el('button', 'edit-publish', `เผยแพร่ฉบับร่าง (${draftOverrides.size} จุด)`);
      publish.type = 'button';
      publish.addEventListener('click', publishDrafts);
      body.append(publish);
    }
  }

  function jumpTo(entry) {
    if (!entry.node) {
      // A window.arcadeT string: edit it in place in the drawer.
      const old = drawer.querySelector('.edit-attr-editor');
      if (old) old.remove();
      const editor = el('div', 'edit-attr-editor');
      const input = el('input', 'edit-attr-input');
      input.value = entry.value || '';
      const save = el('button', 'btn btn-primary edit-btn-save', 'ใช้ค่านี้');
      save.type = 'button';
      save.addEventListener('click', () => {
        pending.set(entry.key, input.value);
        paintBar();
        paintFinder(drawer.querySelector('.edit-drawer-body'));
        editor.remove();
      });
      editor.append(el('div', 'edit-attr-label', entry.key), input, save);
      drawer.querySelector('.edit-drawer-body').append(editor);
      input.focus();
      return;
    }
    const page = entry.node.closest('.page');
    if (page && !page.classList.contains('active')) {
      const name = page.id.replace('page-', '');
      document.querySelector(`.nav-btn[data-page="${name}"]`)?.click();
    }
    if (!entry.attr) {
      entry.node.classList.add('is-flash');
      setTimeout(() => entry.node.classList.remove('is-flash'), 1400);
      entry.node.scrollIntoView({ block: 'center', behavior: 'smooth' });
      if (entry.node.isContentEditable) entry.node.focus();
      return;
    }
    const input = el('input', 'edit-attr-input');
    input.value = currentValue(entry.node, entry.attr) || '';
    const old = drawer.querySelector('.edit-attr-editor');
    if (old) old.remove();
    const editor = el('div', 'edit-attr-editor');
    const save = el('button', 'btn btn-primary edit-btn-save', 'ใช้ค่านี้');
    save.type = 'button';
    save.addEventListener('click', () => {
      entry.node.setAttribute(entry.attr, input.value);
      markDirty(entry.node, entry.attr);
      editor.remove();
    });
    editor.append(el('div', 'edit-attr-label', `${entry.key}`), input, save);
    drawer.querySelector('.edit-drawer-body').append(editor);
    input.focus();
  }

  async function paintHistory(body) {
    if (!body) body = drawer?.querySelector('.edit-drawer-body');
    if (!body) return;
    const list = el('div', 'edit-history');
    body.replaceChildren(list);
    list.append(el('p', 'edit-empty', 'กำลังโหลดประวัติ…'));
    try {
      const rows = await rest('/rest/v1/rpc/arcade_site_text_history', { method: 'POST', body: { p_limit: 60 } });
      list.replaceChildren();
      if (!rows?.length) { list.append(el('p', 'edit-empty', 'ยังไม่มีการแก้ไขข้อความ')); return; }
      for (const row of rows) {
        const item = el('div', 'edit-hist');
        const when = new Date(row.created_at).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Bangkok' });
        const badge = row.action === 'restore' ? 'ย้อนกลับ' : row.action === 'publish' ? 'เผยแพร่' : row.action === 'reset' ? 'คืนค่า' : row.status === 'draft' ? 'ฉบับร่าง' : 'บันทึก';
        item.append(
          el('div', 'edit-hist-key', row.key),
          el('div', 'edit-hist-meta', `${badge} · ${row.actor} · ${when}`),
          el('div', 'edit-hist-val', row.new_value ? `ใหม่: ${row.new_value}` : 'ใหม่: (ค่าต้นฉบับ)'),
          el('div', 'edit-hist-val is-old', row.old_value ? `เดิม: ${row.old_value}` : 'เดิม: (ค่าต้นฉบับ)'),
        );
        const back = el('button', 'edit-hist-btn', 'ย้อนกลับเป็นค่านี้');
        back.type = 'button';
        back.addEventListener('click', () => restoreVersion(row.id));
        item.append(back);
        list.append(item);
      }
      if (draftOverrides.size) {
        const publish = el('button', 'edit-publish', `เผยแพร่ฉบับร่าง (${draftOverrides.size} จุด)`);
        publish.type = 'button';
        publish.addEventListener('click', publishDrafts);
        list.prepend(publish);
      }
    } catch (error) {
      list.replaceChildren(el('p', 'edit-empty', error.message || 'โหลดประวัติไม่สำเร็จ'));
    }
  }

  /* ------------------------------------------------------------------- chrome --- */
  function paintToolbar() {
    if (!toolbar) return;
    toolbar.replaceChildren();
    toolbar.append(el('span', 'edit-tb-label', editing ? 'กำลังแก้ไขข้อความ' : 'โหมดปรับปรุงแก้ไข'));
    const toggle = el('button', `edit-tb-btn${editing ? ' is-on' : ''}`, editing ? 'ออกจากโหมดแก้ไข' : 'เปิดโหมดแก้ไข');
    toggle.type = 'button';
    toggle.addEventListener('click', () => (editing ? exitEditing(false) : enterEditing()));
    toolbar.append(toggle);
    if (editing) {
      const find = el('button', 'edit-tb-btn', 'ค้นหา / ทุกจุด');
      find.type = 'button';
      find.addEventListener('click', () => openDrawer('find'));
      const history = el('button', 'edit-tb-btn', 'ประวัติ');
      history.type = 'button';
      history.addEventListener('click', () => openDrawer('history'));
      toolbar.append(find, history);
    }
    toolbar.dataset.on = String(editing);
  }

  function paintBar() {
    if (!bar) return;
    bar.hidden = !editing;
    if (!editing) return;
    if (barCount) {
      barCount.textContent = pending.size ? `${pending.size} จุดที่ยังไม่บันทึก` : 'ยังไม่มีการแก้ไข';
    }
    for (const button of bar.querySelectorAll('button')) button.disabled = busy;
    for (const button of bar.querySelectorAll('[data-act="save"],[data-act="draft"]')) {
      button.disabled = busy || !pending.size;
    }
  }

  function buildChrome() {
    if (toolbar || !canEdit) return;
    toolbar = el('div', 'edit-toolbar');
    toolbar.id = 'editToolbar';
    const host = document.getElementById('main') || document.body;
    host.insertBefore(toolbar, host.firstChild);
    paintToolbar();

    bar = el('div', 'edit-bar');
    bar.id = 'editBar';
    bar.hidden = true;
    barCount = el('span', 'edit-bar-count', '');
    const actions = el('div', 'edit-bar-actions');
    const save = el('button', 'btn btn-primary edit-btn-save', 'เผยแพร่ทันที');
    save.type = 'button';
    save.dataset.act = 'save';
    save.addEventListener('click', () => saveAll('live'));
    const draft = el('button', 'edit-btn-ghost', 'บันทึกเป็นฉบับร่าง');
    draft.type = 'button';
    draft.dataset.act = 'draft';
    draft.addEventListener('click', () => saveAll('draft'));
    const restore = el('button', 'edit-btn-ghost', 'คืนค่าข้อความนี้');
    restore.type = 'button';
    restore.addEventListener('click', revertAll);
    const cancel = el('button', 'edit-btn-ghost', 'ยกเลิก');
    cancel.type = 'button';
    cancel.addEventListener('click', () => exitEditing(true));
    actions.append(save, draft, restore, cancel);
    bar.append(barCount, actions);
    document.body.append(bar);
  }

  function removeChrome() {
    exitEditing(true);
    toolbar?.remove();
    bar?.remove();
    drawer?.remove();
    toolbar = null;
    bar = null;
    barCount = null;
    drawer = null;
  }

  async function boot() {
    try {
      await loadState();
      if (canEdit) buildChrome();
      else removeChrome();
      // Keep the toggle in step with the role shown on the ผู้ดูแล page.
      if (canEdit) {
        new MutationObserver(() => {
          const stillAdmin = Boolean(session()?.access_token);
          if (!stillAdmin) removeChrome();
        }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-auth'] });
      }
    } catch (error) {
      console.error('[editor] boot failed', error);
    }
  }

  new MutationObserver(boot).observe(document.documentElement, { attributes: true, attributeFilter: ['data-auth'] });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
