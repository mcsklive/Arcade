# 🎄 Christmas Office Arcade 2026

เว็บ Arcade ของออฟฟิศ — หน้าเว็บ static (HTML/CSS/JS ไม่มี build step) + ฐานข้อมูล Supabase
พร้อม deploy ขึ้น **Cloudflare Pages**

---

## ภาพรวมระบบ

| ชั้น | รายละเอียด |
|---|---|
| หน้าเว็บ | `public/` — single page app (8 เกมเล่นได้จริงในหน้าเดียว) |
| Auth | Supabase Auth (อีเมล/รหัสผ่าน + ยืนยันอีเมล) |
| ข้อมูล | Supabase Postgres + RLS |
| การเขียนข้อมูล | Edge Functions → RPC ด้วย `service_role` (เบราว์เซอร์เขียนไม่ได้) |
| งานอัตโนมัติ | `pg_cron` 3 งาน (ตารางคะแนน / ปิดเซสชันค้าง / ยกเลิกคำขอแลกที่ค้าง) |

```
public/                 ไฟล์ที่ Cloudflare Pages เสิร์ฟ
  index.html            หน้าเว็บหลัก (เหมือน arcade.html ทุกไบต์)
  arcade-*.js           auth, เกม 8 เกม, มินิเกม, progress, admin
supabase/
  migrations/           ประวัติ schema + RPC ทั้งหมด (ตรงกับที่ apply บนโปรเจกต์จริง)
  functions/            Edge Functions 5 ตัว
docs/
  GO_LIVE_GUIDE.md      กติกา CC / ภารกิจ / ความสำเร็จ / งานเจ้าหน้าที่ / เช็กลิสต์ก่อนเปิด
  DEPLOYMENT_NOTES.md   สถาปัตยกรรม + สิ่งที่ต้องทำเมื่อเปลี่ยนโดเมน
  STATUS.md             บันทึกสถานะการพัฒนาและการตัดสินใจ
_headers                CSP + security headers
_redirects              SPA fallback
wrangler.toml           ทางเลือก deploy ด้วย CLI
```

## หลักความปลอดภัยที่ห้ามละเมิด

1. เบราว์เซอร์ถือแค่ **publishable key** — ห้ามมี service role key หรือรหัสผ่านในโค้ดฝั่งเว็บ
2. คะแนน / เหรียญ / คำขอแลกรางวัล **เขียนจากเซิร์ฟเวอร์เท่านั้น**
3. `pending_review` (คะแนน) และ `pending` (คำขอแลก) **ไม่ใช่รางวัลที่ยืนยันแล้ว**
4. ไม่มีข้อมูลปลอมบนหน้าจอ — ไม่มีข้อมูลจริงให้แสดง empty state ที่บอกความจริง
5. CC ไม่มีมูลค่าเป็นเงินจริง

## Deploy

Cloudflare Pages → Connect to Git → เลือก repo นี้

- Framework preset: **None**
- Build command: **(เว้นว่าง)**
- Build output directory: **`public`**
- Root directory: **`/`**

หรือ CLI: `npx wrangler pages deploy public --project-name christmas-arcade`
หรือลากโฟลเดอร์ `public/` ขึ้นหน้า Dashboard

หลังได้โดเมนแล้ว **ต้อง** ตั้ง Supabase → Authentication → URL Configuration
(Site URL + Redirect URLs = โดเมนใหม่) ไม่งั้นลิงก์ยืนยันอีเมลจะพากลับไปโดเมนเก่า

## รันในเครื่อง

```bash
npm run dev     # http://localhost:3000
```

## เอกสารเพิ่มเติม

- กติกาเหรียญ/ภารกิจ/ความสำเร็จ และคู่มือเจ้าหน้าที่ → [`docs/GO_LIVE_GUIDE.md`](docs/GO_LIVE_GUIDE.md)
- สถาปัตยกรรมและขั้นตอน deploy → [`docs/DEPLOYMENT_NOTES.md`](docs/DEPLOYMENT_NOTES.md)
- บันทึกสถานะการพัฒนา → [`docs/STATUS.md`](docs/STATUS.md)
