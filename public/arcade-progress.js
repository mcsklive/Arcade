/* Christmas Office Arcade 2026 — progress refresh (phase 8).
   Missions and achievements are computed on the server from validated scores. This module only
   asks for a re-check (arcade-refresh-progress) when the player opens a page that shows progress,
   then re-reads their own rows. It cannot create progress, coins, or claims. */
(() => {
  'use strict';
  const cfg = window.ARCADE_CONFIG;
  if (!cfg?.supabaseUrl) return;

  const STORE = 'christmasArcadeAuth.v1';
  const PAGES = new Set(['missions', 'achievements', 'wallet', 'leaderboard']);
  const THROTTLE_MS = 60000;
  let lastRun = 0;
  let inFlight = false;

  function session() {
    const live = window.arcadeAuth?.getSession?.();
    if (live?.access_token) return live;
    try {
      const parsed = JSON.parse(sessionStorage.getItem(STORE) || 'null');
      return parsed?.access_token ? parsed : null;
    } catch { return null; }
  }

  async function refreshProgress(reason) {
    if (inFlight) return null;
    if (!PAGES.has(reason)) return null;
    if (Date.now() - lastRun < THROTTLE_MS) return null;
    const current = session();
    if (!current?.access_token) return null;
    inFlight = true;
    lastRun = Date.now();
    try {
      const response = await fetch(`${cfg.supabaseUrl}/functions/v1/arcade-refresh-progress`, {
        method: 'POST',
        credentials: 'omit',
        cache: 'no-store',
        headers: {
          apikey: cfg.publishableKey,
          Authorization: `Bearer ${current.access_token}`,
          'Content-Type': 'application/json',
        },
        // The server ignores this field beyond a self-check; it never trusts a client player id.
        body: JSON.stringify({ playerId: current.user?.id }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) return null;
      const changed = Number(payload?.result?.cc_awarded || 0) > 0;
      if (changed) {
        await window.arcadeAuth?.reload?.();
        const toast = document.getElementById('toast');
        if (toast) {
          toast.textContent = `ได้รับ CC เพิ่ม ${payload.result.cc_awarded} จากภารกิจ/ความสำเร็จ`;
          toast.classList.add('show');
          clearTimeout(refreshProgress.t);
          refreshProgress.t = setTimeout(() => toast.classList.remove('show'), 3600);
        }
      }
      return payload;
    } catch { return null; }
    finally { inFlight = false; }
  }

  window.arcadeProgress = Object.freeze({ refresh: refreshProgress });

  document.querySelectorAll('.nav-btn[data-page]').forEach(button => {
    if (!PAGES.has(button.dataset.page)) return;
    button.addEventListener('click', () => { refreshProgress(button.dataset.page); });
  });
})();
