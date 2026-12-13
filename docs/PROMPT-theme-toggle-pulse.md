# พรอมต์ปรับใหม่: shot "blinkit light/dark mode toggle pulse" → หน้าเว็บ Arcade

> ใช้พรอมต์นี้แทนพรอมต์ต้นฉบับ (ที่อ้าง SwiftUI/@Preview) เวลาส่งให้ agent ในโปรเจกต์นี้

---

**PROMPT (copy ทั้งบล็อก)**

Use 60fps to look at the shot **blinkit-light-dark-mode-toggle-pulse-animation**: its details and
motion breakdown (frame-by-frame: what actually moves, what the pulse is made of, where the light
travels, and the exact timing/easing/spring values).

Context — the project you are working in:
`/home/user/Arcade` → static site in `public/` (no build step, no CDN dependencies), Thai UI,
Supabase backend, deployed to Cloudflare Workers.

The element this motion has to live in is **our existing theme switch**, not a new component:

- `#themeCta` in the signed-out hero, and `#themeToggle` inside the signed-in `.feature-bar`
  (`public/arcade.html` **and** `public/index.html` — the two entry points must stay in sync;
  `scripts/deploy.mjs` fails the deploy if they drift).
- Both buttons are marked `[data-theme-cycle]`; one click runs `apply()` in `public/arcade-theme.js`.
- **Two themes only:** `light` (clay diorama) ↔ `night` (the night-sky skin). `dark` was retired.
- Theme colours are pure CSS tokens (`--page`, `--card`, `--accent`, `--ink*`, `rgba(180,200,255,…)`
  for night glass) defined in `public/arcade-night.css`, `public/arcade-clay.css` and the inline
  `<style>` of the two HTML files. Never hard-code a hex that duplicates a token.
- A cross-fade already exists: `.theme-fade` on `<html>` for ~460 ms, 420 ms colour transitions.
  The new motion must layer on top of it, not fight it.
- `prefers-reduced-motion: reduce` must switch instantly — no pulse, no travel, no scale.

Then ask me what I want:

1. **Build it as a standalone web demo** — one self-contained `.html` file (inline CSS/JS, no deps,
   no CDN) that runs in the workspace preview and shows the toggle at three sizes
   (40px, 96px, 160px) with a replay button. Name it `public/theme-toggle-pulse-demo.html` and
   tell me how to open it.
2. **Apply this motion to our screen** — put it on `#themeCta` + `#themeToggle` in both HTML entry
   points, driven from `arcade-theme.js`, using the project's tokens, keeping the Thai labels
   (`โหมดสว่าง` / `โหมดกลางคืน`) and the existing aria attributes, then test with Playwright
   (light→night→light, reduced-motion, no page errors) and deploy.
3. **Explain the motion as a spec** — trigger, states, timing, easing, springs, and why it works,
   written for a web implementation (CSS custom properties + Web Animations API), ready to paste
   into `docs/`.

If you cannot ask, do 3 briefly, then 1.
If you do not have the 60fps tools, stop and tell me to connect 60fps MCP at
https://60fps.design/mcp?utm_source=shot-prompt&utm_medium=agent&utm_content=blinkit-light-dark-mode-toggle-pulse-animation

---

## สิ่งที่เปลี่ยนจากพรอมต์เดิม (ทำไม)

| ต้นฉบับ | ปรับเป็น | เหตุผล |
|---|---|---|
| SwiftUI view + `#Preview` | ไฟล์ `.html` เดี่ยวใน `public/` (ไม่มี build/CDN) | โปรเจกต์นี้เป็น static site ไม่มี Xcode/Swift ทั้งระบบ |
| "the screen I'm working on" | ระบุชัด `#themeCta` / `#themeToggle` ในสองไฟล์ HTML | หน้านี้มีสวิตช์ธีมอยู่แล้ว 2 จุด และมี deploy guard บังคับให้ทั้งสองหน้าตรงกัน |
| light/dark toggle | light ↔ night (ตัด dark ออกแล้ว) | ธีมปัจจุบันเหลือสองสถานะ |
| ไม่ระบุข้อจำกัด | เพิ่ม tokens, `.theme-fade` เดิม, `prefers-reduced-motion`, Thai labels, Playwright + deploy | กันงานที่ได้หลุดดีไซน์เดิมหรือทำ accessibility/จอเสีย |
| ตัวเลือก 1 = แล็บ SwiftUI | ตัวเลือก 1 = demo HTML เดี่ยวที่ preview ได้ทันที | ให้ผลลัพธ์ที่ดูได้จริงในเครื่องมือนี้ |

---

## สถานะ: ข้อ 1 ทำแล้ว (2026-12-13)

ไฟล์: **`public/theme-toggle-pulse-demo.html`** (ไฟล์เดียว, inline CSS/JS, ไม่มี request ออกนอก)

- สวิตช์ 3 ขนาด (40 / 96 / 160 px) ตามที่พรอมต์กำหนด + mini UI สองธีมในแต่ละ stage
- โมชัน: สีไหลออกจากลูกเลื่อนด้วย `clip-path: circle()` (620 ms), ลูกเลื่อนไถลแบบสปริง
  `cubic-bezier(.34,1.56,.64,1)` (520 ms), พัลส์ `scale 1 → 1.14 → 1` (340 ms), วงแหวน ripple
  (620 ms), ไอคอนหมุน ±70° + สเกล (380 ms)
- ปุ่ม “เล่นซ้ำทั้งหมด” / “สลับธีมทั้งหน้า” และ checkbox จำลอง `prefers-reduced-motion`
- ตรวจด้วย Playwright: 3 สวิตช์, ไม่มี page error, ไม่มี external request, `aria-pressed` สลับถูก,
  กลางการไหล clip-path อยู่ที่ `circle(252px …)` และจบที่ `circle(388px …)`, reduced-motion = สลับทันที

**เปิดดู**: `http://<host>/theme-toggle-pulse-demo.html` · ในเครื่อง
`python3 -m http.server 8033 --directory public` แล้วเปิด
`http://127.0.0.1:8033/theme-toggle-pulse-demo.html`

ขั้นถัดไปที่เป็นไปได้: ข้อ 2 (ย้ายโมชันนี้ไปที่ `#themeCta` / `#themeToggle` ของเว็บจริง)
หรือข้อ 3 (เขียนสเปกให้ทีม implement)

---

## สถานะ: ข้อ 2 ทำแล้ว (2026-12-13)

ย้ายโมชันจากหน้าเดโมไปที่สวิตช์จริงของเว็บ — **`#themeCta`** (ฮีโร่, ผู้ใช้ที่ยังไม่เข้าระบบ) และ
**`#themeToggle`** (แถบลอยล่าง, ผู้ใช้ที่เข้าระบบแล้ว) ทั้ง `arcade.html` และ `index.html`

### สิ่งที่เปลี่ยน

| ส่วน | ก่อน | หลัง |
|---|---|---|
| รูปสวิตช์ | ปุ่มแคปซูล + ไอคอนเดียวที่ถูกสลับด้วย `innerHTML` | ปุ่มมี **ราง (track)** + **ลูกเลื่อน (knob)** ที่มีทั้งไอคอนพระอาทิตย์และพระจันทร์อยู่ในตัว |
| โมชัน | `.theme-fade` cross-fade เฉย ๆ | ลูกเลื่อนไถล 520 ms (`cubic-bezier(.34,1.56,.64,1)`), พัลส์ `scale 1 → 1.16 → 1` 340 ms, วงแหวน ripple 620 ms — จากนั้นจานสีหน้าจอค่อย cross-fade ตามที่ 300 ms |
| ป้ายข้อความ | ชื่อสถานะถัดไป | คงเดิม (`โหมดสว่าง` / `โหมดกลางคืน` = ปลายทางถัดไป) แต่ตอนนี้อยู่ฝั่งตรงข้ามกับลูกเลื่อน |
| แถบลอยล่าง | ปุ่มกลม 38 px | ปุ่มมีราง 62×34 px (สูงเท่าเดิม, กว้างขึ้น) ลูกเลื่อนเลื่อนซ้าย–ขวาได้จริง |
| `prefers-reduced-motion` | สลับทันที | คงเดิม: ข้ามทั้งข้อ 1 ของโมชันและ cross-fade |
| `aria` | `aria-pressed` + label | คงเดิม และ label ยังบอกปลายทางถัดไปทุกครั้ง |

### บทเรียนจากการลองผิด (บันทึกไว้เพื่อไม่ให้ทำซ้ำ)

- ลองใช้ **View Transitions API** ให้หน้าจอทั้งหน้าถูกเผยด้วย `clip-path: circle()` จากลูกเลื่อน
  (`::view-transition-new(root)`) — ภาพสวยและ "เหมือนเดโม" ที่สุด แต่ **สวิตช์ถูกตรึงอยู่ใน snapshot**
  ของหน้า โมชันภายในสวิตช์จึงไม่เคยแสดงและ `getBoundingClientRect()` ของลูกเลื่อนค้างที่ค่าเดิม
  จึงเปลี่ยนมาเล่นโมชันที่ตัวสวิตช์จริงแทน
- ลองใช้ **เลเยอร์สีทึบเต็มจอ** (`position:fixed; background: สีหน้าใหม่; clip-path: circle()`) —
  ระหว่าง 620 ms ผู้ใช้เห็นแค่สีเรียบ ไม่เห็นเนื้อหา จึงไม่เหมาะกับเว็บที่มีคนอ่านเนื้อหา
- ถ้าใส่ `.theme-fade` ครอบสวิตช์ด้วย สีของลูกเลื่อน/รางจะถูก cross-fade **ซ้ำ** หลัง gesture จบ
  (ลูกเลื่อนเหมือนไถลกลับช้า ๆ) จึงยกเว้นสวิตช์ออกจาก`.theme-fade` โดยตรง

### ตรวจแล้ว (Playwright, localhost)

- ทั้งสองหน้า: สลับ `night → light → night`, label/`aria-pressed` ตรง, ไม่มี page error
- ระหว่างกด: เห็นลูกเลื่อนเริ่มไถลในเฟรมแรก, พัลส์ + วงแหวนทำงาน, จานสีหน้าเปลี่ยนตามที่ ~300 ms
  (ตัวอย่างเฟรม: `/home/user/pill-motion-frames.png`, `/home/user/bar-motion-frames.png`)
- `prefers-reduced-motion: reduce` → สลับทันที ไม่มี fade ไม่มีพัลส์, `localStorage` ยังถูกบันทึก
- ค่าเก่า `dark` ใน localStorage → กลายเป็น `night` และลูกเลื่อนอยู่ฝั่งกลางคืนถูกต้อง
- มือถือ 390 px: ปุ่มฮีโร่กว้างเต็มคอลัมน์ รางชิดขวา ไม่ล้นจอ; แถบลอยล่างยังอยู่ในการ์ด
