# Christmas Office Arcade 2026

เว็บ Arcade ของออฟฟิศ — หน้าเว็บ static ล้วน (HTML/CSS/JS ไม่มี build step) ข้อมูลทั้งหมดอยู่บน Supabase
พร้อม deploy ขึ้น **Cloudflare Pages**

---

## ภาพรวม

```
deploy/
├── public/                 ← ไฟล์ที่ deploy จริง (Cloudflare Pages "build output")
│   ├── index.html          หน้าเว็บหลัก (single page app)
│   ├── arcade.html         สำเนาเดียวกัน (เก็บไว้ให้ลิงก์เดิมใช้ได้)
│   ├── arcade-config.js    Supabase URL + publishable key
│   ├── arcade-auth.js      auth, กระเป๋า, ภารกิจ, ความสำเร็จ, ตารางคะแนน, แลกรางวัล
│   ├── arcade-connection.js ป้ายสถานะการเชื่อมต่อ
│   ├── arcade-session.js   ปุ่มเริ่มเซสชันการเล่น
│   ├── arcade-games.js     เกมทั้ง 8 ที่เล่นได้จริง
│   ├── arcade-minigame.js  มินิเกมทดสอบเส้นทางคะแนน
│   ├── arcade-progress.js  ขอรีเฟรชภารกิจ/ความสำเร็จจากเซิร์ฟเวอร์
│   ├── arcade-admin.js     คิวอนุมัติรางวัล (สำหรับเจ้าหน้าที่)
│   ├── arcade-icons.js     ไอคอนเส้น inline (ไม่มี CDN)
│   ├── _headers            security headers + CSP (ต้องอยู่ใน public/)
│   └── robots.txt

├── _redirects              SPA fallback
├── wrangler.toml           ทางเลือก: deploy ด้วย CLI
└── package.json            สคริปต์ dev/deploy
```

## หลักความปลอดภัยที่ห้ามละเมิด

1. เบราว์เซอร์ถือแค่ **publishable key** — ไม่มี service role key, ไม่มีรหัสผ่านผู้ใช้ในโค้ด
2. คะแนน / เหรียญ / คำขอแลกรางวัล **เขียนจากเซิร์ฟเวอร์เท่านั้น** (Edge Function + RPC ด้วย `service_role`)
3. `pending_review` (คะแนน) และ `pending` (คำขอแลก) **ไม่ใช่รางวัลที่ยืนยันแล้ว** — ข้อความบนจอต้องสื่อแบบนั้น
4. ไม่มีข้อมูลปลอมบนหน้าจอ: ไม่มีข้อมูลจริง = แสดง empty state ที่บอกความจริง
5. CC ไม่มีมูลค่าเป็นเงินจริง และต้องเขียนบอกผู้เล่นทุกจุดที่เกี่ยวข้อง

---

## Deploy ขึ้น Cloudflare Pages

### วิธีที่ 1 — เชื่อมกับ GitHub (แนะนำ)

1. push โฟลเดอร์นี้ขึ้น GitHub (ดูหัวข้อถัดไป)
2. Cloudflare Dashboard → **Workers & Pages → Create → Pages → Connect to Git**
3. เลือก repo แล้วตั้งค่า:
   - **Framework preset:** `None`
   - **Build command:** *(เว้นว่าง)*
   - **Build output directory:** `public`
   - **Root directory:** `/` (ถ้าเอาโฟลเดอร์ `deploy/` ขึ้นเป็น repo เดี่ยว) หรือ `deploy` (ถ้าเอาทั้งโปรเจกต์ขึ้น)
4. กด **Save and Deploy** → ได้ URL `https://<project>.pages.dev`

### วิธีที่ 2 — อัปโหลดตรง (ไม่ต้องใช้ git)

```bash
cd deploy
npx wrangler pages deploy public --project-name christmas-arcade
```

### วิธีที่ 3 — ลากไฟล์ในหน้าเว็บ

Cloudflare Dashboard → Pages → **Upload assets** → ลากทั้งเนื้อหาใน `public/`

---

## push ขึ้น GitHub

```bash
cd deploy                      # โฟลเดอร์นี้คือ repo ที่พร้อมขึ้น GitHub
git init
git add .
git commit -m "Christmas Office Arcade 2026 — frontend for Cloudflare Pages"
git branch -M main
git remote add origin https://github.com/<user>/<repo>.git
git push -u origin main
```

ถ้ามี GitHub CLI: `gh repo create <repo> --public --source=. --push`

> repo นี้ไม่มี secret — ตรวจแล้วว่าไม่มี service role key หรือ token ใด ๆ ในไฟล์ฝั่งเว็บ

---

## หลัง deploy: ตั้งค่า Supabase ให้รับโดเมนใหม่

ทำหลังได้ URL จาก Cloudflare แล้ว (สำคัญ! ไม่งั้นลิงก์ยืนยันอีเมล / รีเซ็ตรหัสผ่านจะพากลับไปโดเมนเก่า)

1. Supabase Dashboard → **Authentication → URL Configuration**
   - **Site URL:** `https://<project>.pages.dev` (หรือโดเมนจริง)
   - **Redirect URLs:** เพิ่ม
     - `https://<project>.pages.dev/*`
     - `https://<โดเมนจริง>/*` (ถ้ามี)
2. Cloudflare → **Custom domain** ถ้าต้องการใช้โดเมนของออฟฟิศ
3. ทดสอบ: สมัคร → ยืนยันอีเมล → ล็อกอิน → เล่นเกม → เหรียญขึ้น → แลกรางวัล → เจ้าหน้าที่อนุมัติ

หมายเหตุ: Edge Functions ตั้ง `ARCADE_ALLOWED_ORIGIN = *` ไว้ **โดยตั้งใจ** เพราะ gateway ของ Supabase
ตอบ 401 โดยไม่มี CORS header ทำให้ allow-list แคบใช้งานไม่ได้ — ด่านจริงคือ JWT + โปรไฟล์ active

---

## รันในเครื่อง

```bash
cd deploy
npm run dev        # เสิร์ฟที่ http://localhost:3000
```

หรือ `python3 -m http.server 3000 --directory public`

---

## กติกาเหรียญและงานประจำวัน

ดูรายละเอียดทั้งหมด (กติกาคะแนน, CC, ภารกิจ, ความสำเร็จ, cron, คิวอนุมัติ, เช็กลิสต์ก่อนเปิดใช้งาน)
ได้ที่ `docs/GO_LIVE_GUIDE.md` ใน repo นี้ หรือไฟล์ `GO_LIVE_GUIDE.md` ในโปรเจกต์ต้นทาง
