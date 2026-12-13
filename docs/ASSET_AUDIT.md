# ไฟล์ที่ "หายไป" — ผลตรวจ 2026-12-13

ตรวจแบบกวาดทุก request จากหน้าเว็บจริง (`https://arcade.sankroong-emchai-github.workers.dev`)
ทั้งตอนล็อกอินและไม่ล็อกอิน เดินครบทุกหน้า (เกม, ภารกิจ, กระเป๋า, รางวัล, คาเฟ่, ความสำเร็จ,
ตารางคะแนน, โปรไฟล์, ของเล่น) แล้วเทียบกับไฟล์ในรีโป

## สรุปสั้น

| ประเภท | ผล |
|---|---|
| ไฟล์ที่ HTML ขอ (js/css) 22 รายการ | **ครบ 100%** — ทุกไฟล์ตอบ `200` |
| ไฟล์ในรีโปที่ไม่มีใครอ้างถึง (orphan) | **ไม่มี** |
| ไฟล์ที่เบราว์เซอร์ขอแต่เซิร์ฟเวอร์ไม่มี | **2 รายการ** (ด้านล่าง) — ไม่กระทบการใช้งาน |
| 401 ตอนทดสอบแบบ "ปลอม token" | ไม่ใช่ไฟล์หาย — เป็นเพราะใช้ token ปลอม |

## 1. ไฟล์ที่ไม่มีจริง (หาย) — แก้แล้วทั้งคู่

| ที่ขอ | สถานะเดิม | ใครขอ | แก้อย่างไร |
|---|---|---|---|
| `https://arcade…workers.dev/favicon.ico` | ไม่มีไฟล์ → SPA fallback คืน `index.html` (200 แต่เป็น HTML) | เบราว์เซอร์ทุกตัวขอเองอัตโนมัติ | เพิ่ม `<link rel="icon">` เป็น SVG inline (ดาวบนพื้นน้ำเงิน `#0639c0`) ในทั้งสองหน้า ไม่ต้องมีไฟล์แยกและไม่กิน request |
| `https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm` | **ถูกบล็อกโดย CSP** (`script-src 'self' 'unsafe-inline'`) → `requestfailed: csp` | `arcade-live.js` (2 จุด) ตอนเปิด Realtime ของ live rail และต้นไม้สำนักงาน | เพิ่ม `https://cdn.jsdelivr.net` ใน `script-src` ของ `public/_headers` |

ผลข้างเคียงของข้อ 2 ที่เจอระหว่างตรวจ: เพราะ CDN ถูกบล็อก realtime จึงไม่เคยทำงาน และโค้ดตกลงไปใช้
polling (`[live] realtime unavailable, polling instead`) — ระบบไม่พัง แต่ "ของใหม่ขึ้นสด" ไม่เคยเกิดขึ้นจริง
หลังแก้ CSP แล้วเส้นทาง realtime จะทำงานตามที่ออกแบบ

## 2. ไม่ใช่ไฟล์หาย (อย่าแก้)

- **`/apple-touch-icon.png`, `/site.webmanifest`** — ไม่มี และไม่ได้อ้างใน HTML; เป็นเบราว์เซอร์/iOS
  ที่เดาเอง ปล่อยไว้ได้ (ถ้าจะทำ PWA ค่อยเพิ่ม)
- **`401` ทั้งชุด** (`arcade_badges`, `arcade_gift_state`, `arcade_live_feed`, `arcade_tree_decorations`,
  `arcade_site_text`, `arcade_site_text_state`, `functions/v1/arcade-*`) — เกิดจากสคริปต์ทดสอบยัด
  token ปลอม `'x'` เข้าไป ไม่ใช่ไฟล์หรือฟังก์ชันขาด (ของจริงตอนไม่ได้ล็อกอิน หน้าเว็บจะไม่ยิง requests พวกนี้)
- **`/arcade.html` → `307`** — Worker redirect ไป `/` ตาม SPA fallback ปกติ
- **`/robots.txt` → 200 `Disallow: /`** — ตั้งใจปิดไม่ให้ search engine เก็บหน้า (อีเวนต์ภายใน)
- **`arcade-theme.js` / `arcade-motion.js`** — มีจริงและโหลด 200 (ชื่อไฟล์อาจทำให้เข้าใจผิดว่าซ้ำกับ
  `arcade-theme.css` แต่คนละหน้าที: `.css` = พาเลตต์สว่าง, `.js` = สวิตช์ธีม 3 สถานะ)

## 3. ตรวจฝั่งเซิร์ฟเวอร์ (Supabase)

- Edge Functions ที่ deploy จริง **10 ตัว**: `arcade-start-session`, `arcade-submit-score`,
  `arcade-redeem-reward`, `arcade-refresh-progress`, `arcade-admin-rewards`, `arcade-admin-players`,
  `arcade-admin-approvals`, `arcade-order-drink`, `arcade-cafe-owner`, `arcade-cafe-notify-test`
- ในรีโปมีครบทั้ง 10 (`supabase/functions/*`) — **ไม่มีฟังก์ชันที่ deploy แล้วแต่ไม่มีโค้ดในรีโป**
- Migration ในรีโป 22 ไฟล์ ตรงกับที่ apply บนโปรเจกต์
- ตัวเรียก HTTP จากฐานข้อมูล (`pg_net`) มีจุดเดียว: `20261213150000_admin_signup_alert.sql` (`net.http_post`)
  — ไฟล์นี้มาจาก migration ที่ apply แล้ว ไม่ได้อยู่ในรีโปตอนตรวจครั้งก่อน **จึงคัดลอกกลับเข้า repo แล้ว**

## วิธีตรวจซ้ำ

```bash
# 1) ไฟล์ที่ HTML อ้าง ต้องได้ 200 ครบ
node --input-type=module -e "$(cat <<'JS'
import fs from 'node:fs';
const html = fs.readFileSync('public/index.html','utf8');
for (const m of html.matchAll(/(?:src|href)="((?:\.\/|\/)arcade-[\w.-]+\.(?:js|css))[^"]*"/g)) {
  const f = 'public/' + m[1].replace(/^\.?\//,'');
  console.log(fs.existsSync(f) ? 'ok  ' : 'MISS', m[1]);
}
JS
)"
# 2) กวาด request จริงบน production (ต้องมี Playwright)
node /tmp/missing.mjs
```

## 4. แก้แล้วในรอบนี้ (commit `6d444b6`, `52d83b7`)

1. **CSP** — เพิ่ม `https://cdn.jsdelivr.net` (script-src) และ `wss://vnjkultjmauforpfhjrl.supabase.co`,
   `wss://*.supabase.co` (connect-src) ใน `public/_headers`
2. **favicon** — `<link rel="icon">` เป็น SVG inline ในทั้งสองหน้า (ไม่ต้องมีไฟล์แยก)
3. **`arcadeT`** — ประกาศ `_defaults`/`_original` ทุกครั้งที่โหลด (เดิมถูกกำหนดเฉพาะตอนยังไม่มีตัวเดิม
   ทำให้ dropdown ในโหมดแก้ไขที่ต้องอ่าน `_defaults` อาจว่าง) + เพิ่ม `window.arcadeLive.retranslate()`
   ให้หน้าเว็บวาดข้อความจากระบบใหม่ได้หลังเปลี่ยนภาษา
4. **กู้คืนไฟล์ที่หายจากรีโป** — `supabase/migrations/20261213150000_admin_signup_alert.sql`
   (ตัวที่ apply ไปแล้วแต่ไม่เคย commit; คัดลอก `pg_get_functiondef()` จากโปรเจกต์จริงกลับมาแบบ idempotent)

ยืนยันหลัง deploy (`41d23f52` / `4289f5a5`): หน้าเว็บเปิด websocket
`wss://vnjkultjmauforpfhjrl.supabase.co/realtime/v1/websocket` **2 เส้น** (rail + ต้นไม้) ไม่มี CSP error,
ไฟล์ที่ HTML อ้าง 22/22 ตอบ 200
