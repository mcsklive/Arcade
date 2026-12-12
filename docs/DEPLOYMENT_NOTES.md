# Deployment notes

## Cloudflare target

| | |
|---|---|
| ชนิดโปรเจกต์ | **Worker + Static Assets** (ไม่ใช่ Pages) |
| ไฟล์คอนฟิก | `wrangler.toml` → `[assets] directory = "./public"`, `not_found_handling = "single-page-application"` |
| Build command | `npx wrangler deploy` (Workers Builds ใช้ค่านี้เอง) |
| โดเมนจริง | `https://arcade.sankroong-emchai-github.workers.dev` (ตั้งใน Supabase → Auth → Site URL + Redirect URLs แล้ว) |
| ข้อผิดพลาดที่เคยเจอ | `Missing entry-point to Worker script or to assets directory` เกิดจาก `wrangler.toml` มี `pages_build_output_dir` (โหมด Pages) แต่ Cloudflare สั่ง `wrangler deploy` |


## สถาปัตยกรรม

| ชั้น | ที่อยู่ |
|---|---|
| หน้าเว็บ | Cloudflare Pages (static) |
| Auth | Supabase Auth (email/password, ต้องยืนยันอีเมล) |
| ข้อมูล | Supabase Postgres + RLS |
| การเขียนข้อมูล | Edge Functions (Deno) → RPC ด้วย `service_role` |

## Edge Functions ที่ต้องมีบนโปรเจกต์ Supabase

| ฟังก์ชัน | ใช้ทำอะไร |
|---|---|
| `arcade-start-session` | เปิดเซสชันการเล่น |
| `arcade-submit-score` | ส่งคะแนน (เซิร์ฟเวอร์ตรวจและตัดสิน) |
| `arcade-redeem-reward` | แลกรางวัล (ตัด CC ทันที, สถานะ pending) |
| `arcade-refresh-progress` | คำนวณภารกิจ/ความสำเร็จของผู้เล่นคนนั้น |
| `arcade-admin-rewards` | คิวอนุมัติ + ตัดสินใจ (admin เท่านั้น) |
| `arcade-admin-players` | ตั้งบทบาท/สถานะบัญชีจากหน้า “ผู้ดูแล” (admin เท่านั้น, เขียน audit log) |
| `arcade-cafe-owner` | คาเฟ่ของฉัน: ยืนยัน/ปฏิเสธออเดอร์ + จัดการเมนู (cafe_owner และ admin) |
| `arcade-cafe-notify-test` | ตรวจ/ทดสอบอีเมลแจ้งเตือนเจ้าของคาเฟ่ (GET = สถานะ, POST = ส่งทดสอบ) |

Secrets ที่เกี่ยวกับอีเมล: `RESEND_API_KEY`, `ARCADE_OWNER_EMAILS`, `RESEND_ACCOUNT_OWNER`, `TEST_EMAIL_TO` (ใช้ชั่วคราว), `CAFE_OWNER_FROM` / `CAFE_OWNER_FROM_VERIFIED` (หลังยืนยันโดเมน)

## งานอัตโนมัติ (pg_cron, UTC)

| งาน | เวลา | ไทย |
|---|---|---|
| `arcade_refresh_leaderboard` | 03:10 | 10:10 |
| `arcade_expire_sessions` | 03:20 | 10:20 |
| `arcade_expire_redemptions` | 03:30 | 10:30 |

## สิ่งที่ต้องทำทุกครั้งที่ deploy โดเมนใหม่

1. Supabase → Authentication → URL Configuration:
   - Site URL = `https://<โดเมนใหม่>`
   - Redirect URLs += `https://<โดเมนใหม่>/*`
2. ทดสอบลิงก์ยืนยันอีเมล 1 ครั้ง (สมัครบัญชีทดสอบ)
3. ตรวจว่า `public/arcade-config.js` ชี้โปรเจกต์ Supabase ที่ถูกต้อง
4. ทดสอบหัวใจ 5 ข้อ: ล็อกอิน → เปิดเซสชัน → เล่น → ส่งคะแนน → แลกรางวัล

## ข้อควรระวัง

- อย่าใส่ service role key ลงไฟล์ใน `public/` เด็ดขาด
- `public/_headers` มี CSP ที่อนุญาตเฉพาะ `https://vnjkultjmauforpfhjrl.supabase.co` (ต้องอยู่ใน `public/` จึงจะมีผลกับ Workers static assets) — ถ้าย้ายโปรเจกต์ Supabase ต้องแก้ทั้ง CSP และ `arcade-config.js`
- เมลยืนยันใช้ mailer ของ Supabase (~2 ฉบับ/ชม.) ถ้าจะเปิดให้สมัครพร้อมกันเยอะ ต้องตั้ง SMTP ก่อน
