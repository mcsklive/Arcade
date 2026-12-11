(() => {
  const cfg = window.ARCADE_CONFIG;
  const status = document.getElementById('connectionState');
  if (!status || !cfg?.supabaseUrl || !cfg?.publishableKey) return;
  // Inside the floating feature bar the wording is hidden and the dot carries the state, so the
  // same text also lands in the tooltip / accessible name.
  const update = (text, mode) => {
    status.classList.add('in-bar');
    status.setAttribute('title', text);
    status.setAttribute('aria-label', `สถานะการเชื่อมต่อ: ${text}`);
    status.innerHTML = '<i></i><span></span>';
    status.lastChild.textContent = text;
    status.dataset.state = mode;
  };
  const headers = { apikey: cfg.publishableKey, Authorization: `Bearer ${cfg.publishableKey}`, Accept: 'application/json' };
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), 7000);
  fetch(`${cfg.supabaseUrl}/auth/v1/health`, { headers, signal: timeout.signal })
    .then(async health => {
      if (!health.ok) throw new Error('auth-health');
      const response = await fetch(`${cfg.supabaseUrl}/rest/v1/profiles?select=user_id&limit=1`, { headers, signal: timeout.signal });
      let payload = {};
      try { payload = await response.json(); } catch {}
      if (response.status === 404 && payload.code === 'PGRST205') {
        update('ฐานข้อมูลออนไลน์ · ยังไม่ได้ติดตั้งตาราง', 'schema-missing');
      } else if (response.ok) {
        update('ฐานข้อมูลออนไลน์', 'api-ready');
      } else if (response.status === 401 || response.status === 403) {
        update('ฐานข้อมูลออนไลน์ · ต้องเข้าสู่ระบบ', 'auth-required');
      } else {
        update('ฐานข้อมูลตอบกลับ แต่ตรวจสถานะไม่ได้', 'api-warning');
      }
    })
    .catch(() => update('เชื่อมต่อฐานข้อมูลไม่ได้', 'offline'))
    .finally(() => clearTimeout(timer));
})();
