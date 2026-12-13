/* Christmas Office Arcade 2026 — "โหมดปรับปรุงแก้ไข" (phase 13).
   Lets an admin rewrite the site's own copy from the page itself.

   How the copy is identified: editable strings in the HTML carry `data-edit="<key>"`. On load this
   module pulls the saved overrides (public read on arcade_site_text) and, for any key that has one,
   replaces the text — so a normal visitor sees the admin's wording immediately.

   Edit mode (admin only):
     * every [data-edit] element gets an outline and becomes contenteditable,
     * every keystroke is captured per key; the sticky bar counts the unsaved changes,
     * บันทึก sends one batch through arcade_save_site_text (the role is re-checked in Postgres),
     * คืนค่าข้อความนี้ restores the wording that shipped in the HTML (deletes the override),
     * Esc leaves edit mode and discards what was not saved.

   Nothing here can write without an admin session: the RPC raises 42501 for anyone else. */
(() => {
  'use strict';
  const cfg = window.ARCADE_CONFIG;
  if (!cfg?.supabaseUrl) return;
  const STORE = 'christmasArcadeAuth.v1';
  const editable = () => [...document.querySelectorAll('[data-edit]')];

  let canEdit = false;
  let editing = false;
  let overrides = new Map();   // key -> saved value (from the DB)
  let saved = new Map();       // key -> value currently applied to the DOM
  const pending = new Map();   // key -> unsaved value
  let bar = null;
  let barCount = null;
  let toolbar = null;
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
    node._timer = setTimeout(() => node.classList.remove('is-in'), 3200);
  }

  /* ------------------------------------------------------- applying overrides --- */
  function applyOverrides() {
    for (const node of editable()) {
      const key = node.dataset.edit;
      const fallback = node.dataset.orig ?? node.textContent;
      if (node.dataset.orig === undefined) node.dataset.orig = fallback;
      const value = overrides.get(key);
      if (value && value !== node.textContent) node.textContent = value;
      saved.set(key, value ?? '');
    }
  }

  async function loadOverrides() {
    try {
      const rows = await rest('/rest/v1/arcade_site_text?select=key,value&limit=500');
      overrides = new Map((rows || []).map((r) => [r.key, r.value]));
    } catch {
      overrides = new Map(); // no overrides: the HTML copy stands
    }
    applyOverrides();
  }

  /* -------------------------------------------------------------- edit session --- */
  function markDirty(node) {
    const key = node.dataset.edit;
    const value = node.textContent.replace(/\s+/g, ' ').trim();
    const original = saved.get(key) || '';
    if (value === original || (value === '' && original === '')) pending.delete(key);
    else pending.set(key, value);
    node.classList.toggle('is-dirty', pending.has(key));
    paintBar();
  }

  function onInput(event) {
    const node = event.target.closest?.('[data-edit]');
    if (node) markDirty(node);
  }

  function onKeyDown(event) {
    if (event.key === 'Escape' && editing) {
      event.preventDefault();
      exitEditing(true);
    }
  }

  function enterEditing() {
    if (editing || !canEdit) return;
    editing = true;
    pending.clear();
    for (const node of editable()) {
      node.setAttribute('contenteditable', 'plaintext-only');
      node.setAttribute('spellcheck', 'false');
      node.classList.add('is-editable');
    }
    document.body.classList.add('is-editing');
    document.addEventListener('input', onInput);
    document.addEventListener('keydown', onKeyDown);
    paintToolbar();
    paintBar();
    toast('โหมดปรับปรุงแก้ไข: คลิกที่ข้อความใดก็ได้แล้วพิมพ์แก้ได้เลย');
  }

  function exitEditing(discard) {
    if (!editing) return;
    editing = false;
    for (const node of editable()) {
      node.removeAttribute('contenteditable');
      node.classList.remove('is-editable', 'is-dirty');
      const key = node.dataset.edit;
      if (discard && pending.has(key)) {
        const applied = saved.get(key);
        node.textContent = applied ? applied : (node.dataset.orig ?? node.textContent);
      }
    }
    pending.clear();
    document.body.classList.remove('is-editing');
    document.removeEventListener('input', onInput);
    document.removeEventListener('keydown', onKeyDown);
    paintToolbar();
    paintBar();
  }

  async function saveAll() {
    if (!pending.size || busy) return;
    busy = true;
    paintBar();
    try {
      const changes = Object.fromEntries(pending);
      const result = await rest('/rest/v1/rpc/arcade_save_site_text', {
        method: 'POST',
        body: { p_changes: changes },
      });
      for (const [key, value] of pending) {
        overrides.set(key, value);
        saved.set(key, value);
      }
      pending.clear();
      for (const node of editable()) node.classList.remove('is-dirty');
      toast(`บันทึกแล้ว ${result?.saved ?? Object.keys(changes).length} จุด · ผู้เล่นเห็นข้อความใหม่ทันที`);
    } catch (error) {
      const message = error.status === 403 || /42501/.test(error.message)
        ? 'บัญชีนี้ไม่มีสิทธิ์แก้ไขข้อความ'
        : (error.message || 'บันทึกไม่สำเร็จ');
      toast(message, true);
    } finally {
      busy = false;
      paintBar();
    }
  }

  async function revertOne() {
    const keys = [...pending.keys()];
    const target = keys.length ? keys : [...saved.entries()].filter(([, v]) => v).map(([k]) => k);
    if (!target.length) {
      toast('ยังไม่มีการแก้ไขให้คืนค่า');
      return;
    }
    const reset = Object.fromEntries(target.map((k) => [k, '']));
    busy = true;
    try {
      await rest('/rest/v1/rpc/arcade_save_site_text', { method: 'POST', body: { p_changes: reset } });
      for (const key of target) {
        overrides.delete(key);
        saved.delete(key);
        pending.delete(key);
        for (const node of editable().filter((n) => n.dataset.edit === key)) {
          if (node.dataset.orig !== undefined) node.textContent = node.dataset.orig;
          node.classList.remove('is-dirty');
        }
      }
      toast('คืนข้อความต้นฉบับแล้ว');
    } catch (error) {
      toast(error.message || 'คืนค่าไม่สำเร็จ', true);
    } finally {
      busy = false;
      paintBar();
    }
  }

  /* ------------------------------------------------------------------- chrome --- */
  function paintToolbar() {
    if (!toolbar) return;
    toolbar.replaceChildren();
    const label = el('span', 'edit-tb-label', editing ? 'กำลังแก้ไขข้อความ' : 'โหมดปรับปรุงแก้ไข');
    const button = el('button', `edit-tb-btn${editing ? ' is-on' : ''}`, editing ? 'ออกจากโหมดแก้ไข' : 'เปิดโหมดแก้ไข');
    button.type = 'button';
    button.addEventListener('click', () => (editing ? exitEditing(false) : enterEditing()));
    toolbar.append(label, button);
    toolbar.dataset.on = String(editing);
  }

  function paintBar() {
    if (!bar) return;
    const count = pending.size;
    bar.hidden = !editing;
    if (!editing) return;
    if (barCount) barCount.textContent = count ? `${count} จุดที่ยังไม่บันทึก` : 'ยังไม่มีการแก้ไข';
    for (const btn of bar.querySelectorAll('button')) btn.disabled = busy;
    const saveBtn = bar.querySelector('[data-act="save"]');
    if (saveBtn) {
      saveBtn.textContent = busy ? 'กำลังบันทึก…' : 'บันทึก';
      saveBtn.disabled = busy || !count;
    }
  }

  function buildChrome() {
    if (toolbar || !canEdit) return;
    toolbar = el('div', 'edit-toolbar');
    toolbar.id = 'editToolbar';
    // There is no top bar in this layout; the toggle sits above the page content.
    const host = document.getElementById('main') || document.body;
    host.insertBefore(toolbar, host.firstChild);
    paintToolbar();

    bar = el('div', 'edit-bar');
    bar.id = 'editBar';
    bar.hidden = true;
    barCount = el('span', 'edit-bar-count', '');
    const actions = el('div', 'edit-bar-actions');
    const save = el('button', 'btn btn-primary edit-btn-save', 'บันทึก');
    save.type = 'button';
    save.dataset.act = 'save';
    save.addEventListener('click', saveAll);
    const reset = el('button', 'edit-btn-ghost', 'คืนค่าข้อความนี้');
    reset.type = 'button';
    reset.addEventListener('click', revertOne);
    const cancel = el('button', 'edit-btn-ghost', 'ยกเลิก');
    cancel.type = 'button';
    cancel.addEventListener('click', () => exitEditing(true));
    actions.append(save, reset, cancel);
    bar.append(barCount, actions);
    document.body.append(bar);
  }

  function removeChrome() {
    exitEditing(true);
    toolbar?.remove();
    bar?.remove();
    toolbar = null;
    bar = null;
    barCount = null;
  }

  async function checkAdmin() {
    const current = session();
    if (!current?.access_token || !current.user?.id) {
      canEdit = false;
      removeChrome();
      return;
    }
    try {
      const rows = await rest(`/rest/v1/profiles?select=role,account_status&user_id=eq.${encodeURIComponent(current.user.id)}&limit=1`);
      const me = rows?.[0];
      canEdit = Boolean(me && me.role === 'admin' && me.account_status === 'active');
    } catch {
      canEdit = false;
    }
    if (canEdit) buildChrome();
    else removeChrome();
  }

  /* -------------------------------------------------------------------- boot --- */
  async function boot() {
    try {
      await loadOverrides();
      await checkAdmin();
    } catch (error) {
      console.error('[editor] boot failed', error);
    }
  }

  new MutationObserver(boot).observe(document.documentElement, { attributes: true, attributeFilter: ['data-auth'] });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
