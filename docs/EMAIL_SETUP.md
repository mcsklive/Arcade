# เปิดอีเมลแจ้งเตือนเจ้าของคาเฟ่ (Resend)

อีเมลเป็น "ของแถม" — ถ้ายังไม่ตั้งค่า ระบบยังทำงานครบ (ออเดอร์เข้าคิวในแอป + ป้ายแดงบนเมนู)
และหน้า “คาเฟ่ของฉัน” จะขึ้นว่า **อีเมลแจ้งเตือนยังไม่เปิด · ตอนนี้แจ้งเตือนในแอปเท่านั้น**

## ขั้นตอน (ทำครั้งเดียว)

1. สมัคร/เข้า https://resend.com แล้วสร้าง **API key** (สิทธิ์ส่งอีเมล)
2. ส่งคีย์มาให้ผู้ช่วยเก็บเป็น secret ของโปรเจกต์ (ไม่ต้องฝังในโค้ด)
   ระบบจะเก็บเป็น Edge Function secret ชื่อ `RESEND_API_KEY`
3. (ไม่บังคับ) ตั้ง `CAFE_OWNER_FROM` ถ้ามีโดเมนที่ยืนยันแล้ว เช่น
   `CAFE_OWNER_FROM = "Christmas Arcade <cafe@yourdomain.com>"`
   ถ้าไม่ตั้ง จะใช้ค่าเริ่มต้น `Christmas Arcade <onboarding@resend.dev>`
4. (ไม่บังคับ) ตั้ง `ARCADE_SITE_URL` ถ้าลิงก์ในอีเมลต้องชี้ที่อื่น
   ค่าเริ่มต้น: `https://arcade.sankroong-emchai-github.workers.dev/arcade`
5. เปิดหน้า **คาเฟ่ของฉัน** → กด **ส่งอีเมลทดสอบ**
   - `sent` = ถึงมือแล้ว
   - `no_recipient` = ยังไม่มีบัญชีเจ้าของร้าน/ผู้ดูแลที่ **ยืนยันอีเมลแล้ว**
   - `failed` = ผู้ให้บริการปฏิเสธ (ดู log ของฟังก์ชัน)

## ข้อจำกัดของโหมดทดลอง (onboarding@resend.dev)

จนกว่าจะยืนยันโดเมนใน Resend ระบบจะส่งได้เฉพาะ **อีเมลของเจ้าของบัญชี Resend** เท่านั้น
ถ้าต้องการส่งถึงทั้งเจ้าของร้านและผู้ดูแล ให้ยืนยันโดเมนแล้วตั้ง `CAFE_OWNER_FROM`

## ผู้รับในระบบตอนนี้ (อีเมลยืนยันแล้ว)

| บัญชี | บทบาท | อีเมล |
| --- | --- | --- |
| mcsk | admin | sankroong.emchai@gmail.com |
| player_test | cafe_owner | doct.1001001@gmail.com |

เปลี่ยนบทบาทได้จากหน้า **ผู้ดูแล** → ช่องสิทธิ์ → `เจ้าของคาเฟ่`

## ฟังก์ชันที่เกี่ยวข้อง

| ฟังก์ชัน | หน้าที่ |
| --- | --- |
| `arcade-order-drink` | ส่งอีเมลอัตโนมัติทุกครั้งที่มีออเดอร์ใหม่ (best effort) |
| `arcade-cafe-notify-test` | `GET` = ดูสถานะ, `POST` = ส่งอีเมลทดสอบ 1 ฉบับ (จำกัด 3 ครั้ง/ชั่วโมง) |
| `arcade-cafe-owner` | คิวออเดอร์ + จัดการเมนู (เจ้าของคาเฟ่และผู้ดูแล) |

## สถานะจริงตอนนี้ (12 ธ.ค. 2026)

| ค่า | สถานะ |
| --- | --- |
| `RESEND_API_KEY` | ตั้งแล้ว (คีย์แบบส่งอีเมลเท่านั้น) |
| ผู้ส่ง | `Christmas Arcade <onboarding@resend.dev>` (ซับโดเมนทดลองของ Resend) |
| โดเมนที่ยืนยันแล้ว | ไม่มี — ส่งได้เฉพาะอีเมลเจ้าของบัญชี Resend |
| ผู้รับที่ส่งถึงได้ | `sankroong.emchai+github@gmail.com` เท่านั้น (คนเดียว) |
| `ARCADE_OWNER_EMAILS` | ตั้งไว้ = เจ้าของคาเฟ่ + ผู้ดูแล (จะเริ่มส่งถึงทุกคนเมื่อมีโดเมน) |
| `TEST_EMAIL_TO` | ใช้ชั่วคราว เพื่อให้ทดสอบจากหน้าเว็บได้ — **ลบออกเมื่อมีโดเมน** |

เพราะยังไม่ยืนยันโดเมน ฟังก์ชันจะกรองผู้รับเหลือเฉพาะอีเมลเจ้าของบัญชี Resend
(`ARCADE_OWNER_EMAILS` / `RESEND_ACCOUNT_OWNER`) เพื่อไม่ให้การส่งล้มด้วย 403
เมื่อยืนยันโดเมนแล้ว: ตั้ง `CAFE_OWNER_FROM` เป็นอีเมลบนโดเมนนั้น, ตั้ง `CAFE_OWNER_FROM_VERIFIED=true`
และ**ลบ `TEST_EMAIL_TO`** ระบบจะส่งถึงทุกคนใน `ARCADE_OWNER_EMAILS`

### ทางเลือกถ้าไม่อยากซื้อโดเมน

1. ยืนยันโดเมนฟรีจาก Cloudflare (ซื้อโดเมนใหม่ ~300–400 บาท/ปี) แล้วชี้ nameserver มาที่ Cloudflare
2. หรือเปลี่ยนผู้ให้บริการอีเมลเป็น SMTP ของ Gmail ที่มีอยู่ (ต้องใช้ App Password)

## ทางเลือกฟรี: Gmail relay (แนะนำถ้าไม่ซื้อโดเมน)

ใช้ Apps Script ในบัญชี Gmail ของคุณเป็นตัวส่ง — ฟรี ไม่ต้องยืนยันโดเมน ส่งถึงใครก็ได้ ~100 เมล/วัน
รายละเอียดอยู่ใน `tools/apps-script/README.md` (ไฟล์ `.gs` พร้อมแปะ)

ลำดับการส่งในโค้ด: **Gmail relay → Resend** ถ้า relay ยังไม่ได้ตั้งค่า ระบบใช้ Resend ตามเดิม
secret ที่ต้องใส่: `ARCADE_MAIL_RELAY_URL`, `ARCADE_MAIL_RELAY_TOKEN`

## สถานะล่าสุด (ใช้งานได้แล้ว)

- Gmail relay ทำงานแล้ว: `{"ok":true,"ready":true,"sender":"sankroong.emchai@gmail.com"}`
- ส่งทดสอบจริงผ่าน relay ไปยัง 2 ผู้รับ (เจ้าของคาเฟ่ + ผู้ดูแล) → `{"ok":true,"sent":2}`
- `ARCADE_MAIL_RELAY_URL` และ `ARCADE_MAIL_RELAY_TOKEN` ตั้งเป็น secret แล้ว
- ลบ `TEST_EMAIL_TO` ออกแล้ว เพื่อให้ส่งถึงทุกคนใน `ARCADE_OWNER_EMAILS`
- Edge Functions: `arcade-order-drink` v11, `arcade-cafe-notify-test` v8 (relay → Resend)

> หมายเหตุด้านเทคนิค: Apps Script ตอบ POST ด้วย 302 ไปที่ `script.googleusercontent.com`
> ซึ่ง `fetch` ใน Deno ติดตามให้อัตโนมัติ ผลลัพธ์ JSON จึงยังอ่านได้ปกติ
