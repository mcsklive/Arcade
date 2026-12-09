(() => {
  const cfg = window.ARCADE_CONFIG;
  const status = document.getElementById('connectionState');
  if (!status || !cfg?.supabaseUrl || !cfg?.publishableKey) return;
  const update = (text, mode) => {
    status.innerHTML = `<i></i> ${text}`;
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
        update('Supabase ออนไลน์ · ยังไม่ได้ติดตั้งตาราง Arcade', 'schema-missing');
      } else if (response.ok) {
        update('Supabase ออนไลน์ · ตารางโปรไฟล์พร้อม', 'api-ready');
      } else if (response.status === 401 || response.status === 403) {
        update('Supabase ออนไลน์ · ต้องเข้าสู่ระบบเพื่อตรวจข้อมูล', 'auth-required');
      } else {
        update('Supabase ตอบกลับ แต่ตรวจสถานะ Arcade ไม่สำเร็จ', 'api-warning');
      }
    })
    .catch(() => update('เชื่อมต่อ Supabase ไม่ได้ในขณะนี้', 'offline'))
    .finally(() => clearTimeout(timer));
})();
