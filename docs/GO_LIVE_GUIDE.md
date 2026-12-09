# Christmas Office Arcade 2026 — คู่มือก่อนเปิดใช้งานจริง

อัปเดต: 9 ธันวาคม 2026 · สถานะ: **พร้อมทดสอบภายใน (staging) / ยังไม่ขึ้นโดเมนจริง**

---

## 1. ระบบนี้คืออะไร

เว็บ Arcade ของออฟฟิศ (ไฟล์เดียว `arcade.html` + JS 5 ไฟล์) ต่อกับ Supabase จริง:
ผู้เล่นเข้าสู่ระบบด้วยอีเมล → เล่นเกม → คะแนนถูกตรวจที่เซิร์ฟเวอร์ → ได้ Christmas Coins (CC) → แลกรางวัล → เจ้าหน้าที่อนุมัติ

**หลักการที่ยึดมาตลอด** (ห้ามละเมิดตอนแก้โค้ดต่อ)

1. เบราว์เซอร์ **ไม่เคยเขียน** คะแนน / เหรียญ / คำขอแลกด้วยตัวเอง — เขียนผ่าน Edge Function + RPC ที่ใช้ `service_role` เท่านั้น
2. เบราว์เซอร์ถือแค่ **publishable key** และเก็บ token ใน `sessionStorage`
3. สถานะ `pending_review` / `pending` **ไม่ใช่รางวัลที่ยืนยันแล้ว** และข้อความบนจอต้องสะท้อนแบบนั้น
4. ไม่มีข้อมูลปลอมบนหน้าจอ — ถ้ายังไม่มีข้อมูลจริง ต้องขึ้น empty state ที่บอกความจริง
5. CC ไม่มีมูลค่าเป็นเงินจริง และเขียนบอกผู้เล่นทุกหน้าที่เกี่ยวข้อง

---

## 2. สถาปัตยกรรมย่อ

| ชั้น | รายละเอียด |
|---|---|
| หน้าเว็บ | `arcade.html` + `arcade-config.js`, `arcade-auth.js`, `arcade-session.js`, `arcade-minigame.js`, `arcade-progress.js`, `arcade-admin.js`, `arcade-connection.js` |
| Auth | Supabase Auth (อีเมล/รหัสผ่าน) · ต้องยืนยันอีเมลก่อนใช้งาน |
| ฐานข้อมูล | ตาราง `profiles, games, game_sessions, game_scores, coin_transactions, missions, mission_progress, achievements, player_achievements, rewards, reward_redemptions, leaderboard_snapshots, arcade_rate_limits, admin_audit_logs` |
| Edge Functions | `arcade-start-session` (v16), `arcade-submit-score` (v12), `arcade-redeem-reward` (v15), `arcade-refresh-progress` (v1), `arcade-admin-rewards` (v1) |
| Scheduler | `pg_cron` 3 งาน (ดูข้อ 6) |

**กฎความปลอดภัยของข้อมูล**
- คะแนน/เหรียญ: เขียนได้เฉพาะ `service_role` ผ่าน RPC
- `coin_transactions` มี trigger ห้ามลบ/แก้ (`arcade_coin_immutable`) — การแก้ยอดต้องใช้รายการชดเชย (`admin_adjustment`, `refund`)
- หน้าตารางคะแนนใช้ชื่อเล่นจาก `arcade_public_player_cards(uuid[])` หรือโปรไฟล์ของตัวเองเท่านั้น — ห้ามอ่านโปรไฟล์คนอื่น

---

## 2.1 เกมที่เล่นได้จริง (8 เกม)

| เกม | รูปแบบการเล่นในหน้าเว็บ | เวลารอบ |
|---|---|---|
| ซานต้าจับของขวัญ | เก็บของขวัญที่ร่วงลงมา (โดน ❄️ ลบ 2 คะแนน) | 20 วิ |
| ทุบเอลฟ์ซุกซน | แตะเอลฟ์ที่ย้ายตำแหน่ง | 20 วิ |
| จับคู่การ์ดคริสต์มาส | เปิดการ์ด 12 ใบ จับคู่ 6 คู่ | 30 วิ |
| สงครามปาหิมะ | ยิงเป้าที่เคลื่อนที่เร็วขึ้นเรื่อย ๆ | 20 วิ |
| ตกแต่งต้นคริสต์มาส | เติมของแต่งให้ครบ 9 ช่อง | 25 วิ |
| วงล้อนำโชคซานต้า | หมุนวงล้อแล้วเลือกเก็บแต้ม | 30 วิ |
| ตอบคำถามคริสต์มาส | 10 ข้อ ข้อละ 10 คะแนน | 40 วิ |
| แข่งกวางเรนเดียร์ | กระโดดเก็บแต้มในเลน | 25 วิ |

ทุกเกมใช้เส้นทางเดียวกัน: เปิดเซสชันจริง → เล่นจริง → รอครบเวลาขั้นต่ำของเกม → ส่งคะแนนจริง → เซิร์ฟเวอร์ตรวจและตัดสิน
(การ์ดเกมมีปุ่ม "เล่นเลย" และยังมีปุ่ม "เริ่มเซสชัน" สำหรับบันทึกเซสชันอย่างเดียว)

## 3. กติกาเหรียญ (CC) ปัจจุบัน

### 3.1 รางวัลจบเกม (จ่ายเมื่อคะแนน `validated` เท่านั้น)

| เกม | CC | เพดานคะแนน | เพดานคะแนน/วินาที |
|---|---|---|---|
| lucky-wheel | 3 | 1,500 | 50 |
| whack-elf | 4 | 2,000 | 40 |
| gift-catcher | 5 | 3,000 | 50 |
| snowball-fight | 5 | 2,500 | 40 |
| xmas-quiz | 5 | 1,200 | 20 |
| memory-match | 6 | 3,000 | 25 |
| reindeer-race | 7 | 5,000 | 60 |
| decorate-tree | 8 | 2,000 | 15 |

กติกาการตรวจ (เซิร์ฟเวอร์ตัดสิน ไม่ใช่เบราว์เซอร์)
- คะแนนต้องอยู่ใน `0 … max_score`
- ต้องเล่นครบ `min_session_seconds` และไม่เกิน `max_session_seconds`
- คะแนน/วินาที ต้องไม่เกินเพดาน (กันการยิงคะแนนรวดเดียว)
- เกินเพดาน → `rejected` (ไม่ได้เหรียญ) · ไม่มีกฎของเกม → `flagged` (รอตรวจ ไม่ได้เหรียญ)

### 3.2 ภารกิจประจำวัน (รีเซ็ตตามวันเวลาไทย)

| ภารกิจ | เงื่อนไข | CC |
|---|---|---|
| เล่นเกมแรกของวัน | 1 รอบ | 10 |
| มาราธอนประจำวัน | 3 รอบ | 25 |
| แชมป์ควิซคริสต์มาส | เล่น `xmas-quiz` 1 รอบ | 15 |

### 3.3 ความสำเร็จ (ตลอดชีพ)

| ความสำเร็จ | เงื่อนไข | CC |
|---|---|---|
| หิมะแรก | 1 รอบ | 10 |
| ผู้ช่วยซานต้า | 5 รอบ | 25 |
| ขาประจำอาร์เคด | 8 เกมต่างกัน | 75 |
| นักล่าของขวัญ | เก็บของขวัญรวม 100 | 50 |
| อัจฉริยะคริสต์มาส | ตอบควิซถูก 10 ครั้ง | 50 |
| ความจำเป็นเลิศ | memory-match ≥90% ของเพดาน | 25 |
| ดาวนำโชค | มีเหรียญจากเกมอย่างน้อย 1 ครั้ง | 100 |
| แชมป์คริสต์มาส | ติดตารางคะแนน overall | 100 |

ทุกอย่างจ่ายด้วยคีย์กันซ้ำ (`mission:<id>:<วัน>`, `achievement:<id>`) — รันซ้ำไม่จ่ายซ้ำ

### 3.4 การแลกรางวัล

- กดแลก → **ตัด CC ทันที** + ออกเลขที่คำขอ → สถานะ `pending` (ยังไม่ใช่รางวัล)
- เจ้าหน้าที่อนุมัติ: `approved` → `ready_for_collection` → `collected`
- ไม่อนุมัติ/ยกเลิก: **คืน CC อัตโนมัติ** + คืนสต็อก (คีย์ `refund:<id>`)
- คำขอค้างเกิน 14 วัน ถูกยกเลิกและคืนเงินอัตโนมัติ (cron)

---

## 4. บทบาทผู้ใช้

| บทบาท | ทำอะไรได้ |
|---|---|
| ผู้เล่น (`profiles.role = 'player'`) | เล่นเกม ส่งคะแนน ดูกระเป๋า/ภารกิจ/ความสำเร็จ/ตารางคะแนน แลกรางวัล |
| เจ้าหน้าที่ (`role = 'admin'`) | ทุกอย่างของผู้เล่น + เมนู "คิวอนุมัติรางวัล" และทุกการตัดสินใจถูกบันทึกใน `admin_audit_logs` |

การตั้งสิทธิ์เจ้าหน้าที่ (ทำใน SQL Editor เท่านั้น):

```sql
update public.profiles set role = 'admin'  where user_id = '<uuid ของพนักงาน>';
update public.profiles set role = 'player' where user_id = '<uuid ที่จะถอดสิทธิ์>';
```

---

## 5. งานประจำวันของเจ้าหน้าที่

1. เปิดเมนู **🛡️ คิวอนุมัติรางวัล** → ตรวจคำขอ
2. เทียบกับของจริงในคลังก่อนกด **อนุมัติ** (อนุมัติ = เปลี่ยนสถานะ ยังไม่จ่ายของ)
3. ของพร้อม → **พร้อมรับของ** → ส่งมอบ → (`collected` ทำผ่าน SQL ถ้าต้องการปิดงาน)
4. ถ้าให้ไม่ได้ → **ไม่อนุมัติ + คืน CC** (ระบบคืนเหรียญให้อัตโนมัติ)
5. ตรวจย้อนหลัง: `select * from public.admin_audit_logs order by created_at desc limit 50;`

---

## 6. งานอัตโนมัติ (pg_cron, เวลา UTC → ไทย)

| งาน | เวลา | ทำอะไร |
|---|---|---|
| `arcade_refresh_leaderboard` | 03:10 UTC = **10:10 ไทย** | เขียน snapshot overall/daily/weekly/single_game + ปลดล็อกป้ายติดตารางคะแนน |
| `arcade_expire_sessions` | 03:20 UTC = **10:20 ไทย** | ปิดเซสชันที่ค้างเกิน 1 ชม. |
| `arcade_expire_redemptions` | 03:30 UTC = **10:30 ไทย** | ยกเลิก+คืน CC คำขอที่ค้างเกิน 14 วัน |

ตรวจสถานะ: `select jobid, jobname, schedule, active from cron.job order by jobid;`

---

## 7. ค่าคอนฟิกที่ตั้งอยู่ตอนนี้

| ค่า | ค่าปัจจุบัน | หมายเหตุ |
|---|---|---|
| `ARCADE_ALLOWED_ORIGIN` | `*` | **คงไว้แบบนี้** เพราะ gateway ของ Supabase ตอบ 401 โดยไม่มี CORS header ทำให้ allow-list แคบใช้งานไม่ได้ · ด่านจริงคือ JWT + โปรไฟล์ active |
| Publisher key | ใน `arcade-config.js` | เปิดเผยได้ตามปกติ |
| Service role key | เก็บเฉพาะใน Edge Function | **ห้ามอยู่ในไฟล์ฝั่งเบราว์เซอร์** |
| Mailer | ค่าเริ่มต้นของ Supabase (~2 ฉบับ/ชม.) | ยังไม่ตั้ง SMTP ตามที่ตกลง |
| โฮสต์ | Arena preview | ยังไม่มีโดเมนถาวร |

---

## 8. เช็กลิสต์ก่อนเปิดให้ออฟฟิศเล่นจริง

- [ ] **ตั้งโดเมน/โฮสต์ถาวร** (ตอนนี้เป็น preview ที่ URL เปลี่ยนได้)
- [ ] ทดสอบกับผู้เล่นจริง 3–5 คน (สมัคร → ยืนยันอีเมล → เล่น → เหรียญขึ้น → แลก → อนุมัติ)
- [ ] ตัดสินใจเรื่อง **อีเมลยืนยัน**: ถ้าคนเยอะ mailer 2 ฉบับ/ชม. จะไม่พอ → ต้องขออนุมัติตั้ง SMTP
- [ ] ตรวจ `rewards` ให้ครบของจริง (ชื่อ/ราคา/สต็อก/ช่วงเวลา) ก่อนประกาศ
- [ ] กำหนดนโยบาย CC: เพดานต่อคน, การรีเซ็ต, การประกาศอันดับ
- [ ] ยืนยันเพดานคะแนนต่อเกมกับเจ้าของเกมแต่ละตัว (ค่าเริ่มต้นอิงเวลารอบและอัตรากดของมนุษย์)
- [ ] ตัดสินใจว่าจะจำกัดการสมัคร (`disable_signup`) หรือปล่อยอีเมลออฟฟิศ
- [ ] สำรองข้อมูลก่อนเปิด: Supabase → Database → Backups
- [ ] ประกาศให้ผู้เล่นรู้ว่า **CC ไม่มีมูลค่าเป็นเงินจริง** และรางวัลต้องรออนุมัติ

---

## 9. คำสั่ง SQL ที่ใช้บ่อย

```sql
-- ยอด CC ของทุกคน
select p.nickname, coalesce(sum(c.delta_cc),0) as cc
  from public.profiles p left join public.coin_transactions c on c.player_id = p.user_id
 group by p.nickname order by cc desc;

-- บัญชีแยกประเภทของคนหนึ่ง
select created_at, transaction_type, delta_cc, description_th, idempotency_key
  from public.coin_transactions where player_id = '<uuid>' order by created_at desc;

-- คิวอนุมัติ
select reference_code, nickname, reward_name, coin_cost, status, requested_at
  from public.arcade_redemption_queue order by requested_at;

-- อนุมัติ/ปฏิเสธด้วย SQL (บันทึก audit ให้อัตโนมัติ)
select public.arcade_admin_resolve_redemption('<admin uuid>','<redemption uuid>','rejected','เหตุผล');

-- ปรับเพดานคะแนนของเกม
update public.games
   set scoring_rules = jsonb_set(jsonb_set(scoring_rules,'{server_validation,max}','2500'::jsonb,true),
                                 '{server_validation,max_points_per_second}','40'::jsonb,true)
 where id = 'whack-elf';

-- ดูผลตรวจคะแนนล่าสุด
select game_id, score, status, validation_notes->'verdict' as verdict, submitted_at
  from public.game_scores order by submitted_at desc limit 20;
```

---

## 10. ข้อจำกัดที่รู้อยู่ (อย่าตกใจถ้าเจอ)

1. **CORS**: ถ้าตั้ง `ARCADE_ALLOWED_ORIGIN` เป็นรายการแคบ เบราว์เซอร์จะขึ้น "Load failed" แม้ origin จะอยู่ในลิสต์ (เพราะ 401 จาก gateway ไม่มี CORS header)
2. **Rate limit**: เริ่มเซสชัน 20/นาที, ส่งคะแนน 30/นาที, แลกรางวัล 5/นาที, รีเฟรชความคืบหน้า 60/นาที
3. **เซสชันเกมหมดอายุตามเวลา** (`max_session_seconds`): ส่งคะแนนช้าเกินจะได้ `Session expired` — เป็นพฤติกรรมที่ถูกต้อง
4. **ตารางคะแนนอัปเดตวันละครั้ง** (10:10) ไม่ใช่ทันที — หลังเล่นเสร็จให้รอรอบถัดไป
5. **มินิเกมในหน้าเว็บ** เป็นตัวทดสอบเส้นทางคะแนนจริง ไม่ใช่เกมเต็มของทั้ง 8 เกม
6. **ลบบัญชีผู้เล่น** จะ cascade ลบ coin ledger ของคนนั้น (ตาม schema) — ควรแจ้งก่อนลบ

---

## 11. โครงสร้างไฟล์ในโปรเจกต์

```
arcade.html                      หน้าเว็บหลัก (SPA)
arcade-config.js                 URL + publishable key
arcade-auth.js                   auth, กระเป๋า, ภารกิจ, ความสำเร็จ, ตารางคะแนน, แลกรางวัล
arcade-session.js                ปุ่ม "บันทึกเซสชัน" (เริ่มเซสชัน)
arcade-minigame.js               มินิเกม + ส่งคะแนนจริง
arcade-progress.js               ขอรีเฟรชความคืบหน้าจากเซิร์ฟเวอร์
arcade-admin.js                  คิวอนุมัติสำหรับเจ้าหน้าที่
arcade-connection.js             ป้ายสถานะการเชื่อมต่อ
supabase/functions/*/index.ts    Edge Functions (bundle เดี่ยว)
supabase/migrations/*.sql        ประวัติ migration (ตรงกับที่ apply แล้ว)
PHASE4_STATUS.md                 บันทึกสถานะ/การตัดสินใจรายเฟส
```
