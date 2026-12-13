# Night — the video style, and where it went on the site

Source: Google Drive → **Video → Night.mp4** (`19yaeWY5f1FaEkGVyOVCNh05dfcoVJtms`, 720×1280,
17.73 s, 25 fps, HEVC, AAC). The same folder holds `plant.mp4` and `thunder.mp4`; this note is
about `Night.mp4` only.

## What the clip actually does

Analysed by pulling one frame per second (18 frames) and sampling pixel colours.

| | What is on screen | Measured |
|---|---|---|
| Background | flat midnight indigo, no gradient bands, a faint dust of stars | `#060419`, next most common `#08061b` |
| Ornament | one huge soft moon, half off the **top** edge, faintly grainy | `#268495` core, `#67c9d6` highlight |
| Shape 1 | a hard-edged royal-blue plane, corner-clipped, slow scale-in | `#0639c0` |
| On the plane | handwritten white script, left-aligned: “A little wish for you” | `#fff` on `#0639c0` |
| Shape 2 | a five-point star drawn in glowing white lines, bloom-heavy | `#eaf2ff` |
| Shape 3 | a bare white tree; blue fruit pops on one by one, then fades out | blue dots on `#eaf2ff` lines |
| Ground | a single navy trapezoid plate under the tree | `#0a1444`-ish |
| Type | tall condensed **uppercase**, wide tracking: “MAY SOMETHING BEAUTIFUL FIND YOU” | white, ~1px stroke look |
| Sound | continuous pad / chime bed, no transients | RMS 5.4k of 32.7k peak |

Composition rules that hold for the whole clip:

1. **Empty top third.** Sky, moon, nothing else. The message lives in the lower half.
2. **One idea per shot, one light source.** Every frame has exactly one luminous object.
3. **Hard flat fills + soft bloom.** The blue plane has a crisp edge; everything glowing is blurred.
4. **Nothing moves fast.** Only slow fades, a slow scale, and points of light arriving one by one.
5. **Colour is a pair, not a palette**: teal (moon) + royal blue (shapes) on indigo. White for text.

## Where each of those went on the site

| Clip | Site |
|---|---|
| `#060419` sky | `--page`, `--card`, body gradient, `theme-color` |
| Teal moon | hero `radial-gradient` at `84% -18%`, **and** a real drawn moon in `arcade-night.js` |
| Royal-blue plane | `.btn-primary`, `.game-art`, `.nav-btn.active`, the hero's `line-2` underline |
| Handwritten white script | hero `h1` (Sarabun, 600) with a soft `#9ec2ff` glow |
| Glowing star | `.hero::before` star chart, four-point glints in the canvas, `.neon-dot` |
| Blue-fruit tree | the existing office-tree SVG, repainted at night: navy silhouette, blue/teal ornament halos |
| Navy ground plate | `.map-stage` (the grazing diorama) at night, and the tree's contact plate |
| Upper-case condensed type | `.eyebrow`, `.nav-title`, `.map-caption` — tracking raised to `.14–.16em` |
| Slow, light-only motion | one `night-twinkle` on the hero star field; the shooting star in the canvas |

Deliberately **not** copied: the `@LILY_ART617` watermark, the Instagram badge, the clip's
1080-tall phone framing (the site keeps its own responsive grid).

## How it is wired

- `public/arcade-night.css` — a skin, exactly like `arcade-clay.css`: tokens plus the handful of
  components that need repainting. Loaded last, so it wins the tie with the clay layer at the same
  selector depth (`:root[data-theme="night"] body .hero`).
- `public/arcade-night.js` — the hero's night figure: moon disc drawn from a 48×48 grain tile,
  area-scaled star field with twinkle, a shooting star every 5–11 s. Resizes via `ResizeObserver`,
  paints one still frame under `prefers-reduced-motion`, and stops entirely when the theme is not
  `night` (watches `data-theme`).
- `public/arcade-theme.js` — the toggle is now a three-stop cycle **light → dark → night**, and a
  first visit opens on `night`. `aria-label`/`title` name the next stop; the button shows one
  triad glyph instead of two stacked sun/moon icons.
- The clay sheep map and the night sky share the hero's art slot, and only one is ever displayed.

## Contrast (WCAG 2.1, computed)

| Pair | Ratio |
|---|---|
| `--ink #f2f5ff` on `--page #060419` | 18.55 |
| `--ink-2 #c3cae8` on `--page` | 12.45 |
| `--ink-3 #98a2cd` on `--page` | 8.07 |
| `--accent #9ec2ff` on `--card #0b1026` | 10.40 |
| white on `#0639c0` (primary button) | 8.92 |

Blue is a **fill only** — `#0639c0` on the navy sky is ~2:1, so it never carries text there.

## 2026-12-13: โหมดมืดถูกยกเลิก — เหลือ สว่าง ↔ กลางคืน

- `THEMES = ['light', 'night']`; ปุ่มเดียววนสลับสองสถานะ (`โหมดสว่าง` / `โหมดกลางคืน`)
- ผู้ใช้เดิมที่เคยเลือก `dark` ไว้: อ่านค่าแล้ว **ย้ายเป็น `night`** อัตโนมัติ (ทั้งจาก localStorage
  และ `?theme=dark`), ไม่มีใครค้างอยู่บนธีมที่ถูกยกเลิก
- สคริปต์ pre-paint เล็ก ๆ ใน `<head>` ของทั้งสองหน้า ตั้ง `data-theme` ก่อนสไตล์ชีตจะวาด
  เพื่อไม่ให้หน้า HTML ที่ยังแคชอยู่แสดงพาเลตต์มืดเก่าแวบหนึ่งระหว่างรอ `arcade-theme.js`
- พาเลตต์สว่างของเลเยอร์ v2 (ที่เดิมมีแต่ค่าสำหรับธีมมืด) ถูกเติมค่าใน `:root[data-theme="light"]`
  ส่วน `[data-theme="dark"]` ในเลเยอร์ v2 ถูกเปลี่ยนเป็น `[data-theme="night"]`
- **transition ตอนเปลี่ยนธีม**: `arcade-theme.js` ใส่คลาส `.theme-fade` ที่ `<html>` ราว 460 ms
  เฉพาะตอนผู้ใช้กดสลับ (ไม่ใช่ตอนโหลดหน้า) แล้ว CSS ใน `arcade-night.css` (และสำเนาใน `<style>`
  ของทั้งสองหน้า) cross-fade เฉพาะ property ที่เป็นสี: background-color/-image, border-color, color,
  box-shadow, fill, stroke, opacity — 420 ms ด้วย easing เดียวกับระบบ
  ตรวจแล้ว: กลางการเปลี่ยน `body` อยู่ที่ `rgb(48,46,62)` (กำลังไล่จาก `#060419` → `#f6f4ef`) และจบที่
  `rgb(246,244,239)` · `prefers-reduced-motion` ตัด transition ทั้งหมด (สลับทันที)
- ตรวจแล้ว: วนได้ `night → light → night → light`, label/aria ตรงกับปลายทางถัดไป, ไม่มี page error

## 2026-12-13 (ต่อ): สวิตช์ธีมมีลูกเลื่อนจริง

- สวิตช์ทั้งสองจุดเปลี่ยนจาก "ปุ่ม + ไอคอนสลับ" เป็น **track + knob**: ลูกเลื่อนมีไอคอน
  พระอาทิตย์/พระจันทร์ในตัวและไถลไปฝั่งของธีมปัจจุบัน (520 ms, spring cubic-bezier(.34,1.56,.64,1))
- ทุกครั้งที่กด: พัลส์ 340 ms + วงแหวน ripple 620 ms จากลูกเลื่อน แล้วจานสีหน้าเว็บ cross-fade
  ตามมาที่ 300 ms (ใช้ `.theme-fade` เดิม)
- สวิตช์ถูกยกเว้นจาก `.theme-fade` (`transition:none`) เพื่อไม่ให้สีถูก cross-fade ซ้ำหลังจบ gesture
- ไม่ใช้ View Transitions สำหรับสวิตช์: snapshot ตรึงสวิตช์ไว้ โมชันภายในจึงไม่แสดง (ดู
  `docs/PROMPT-theme-toggle-pulse.md` หัวข้อ "บทเรียนจากการลองผิด")
- `prefers-reduced-motion` ยังสลับทันที; `aria-pressed` / `aria-label` / title อัปเดตทุกครั้ง

## 2026-12-13 (แก้บั๊ก): แผนที่แกะในโหมดสว่างหาย

**อาการ**: ฮีโร่โหมดสว่างเห็นเป็นกรอบว่าง มีแค่ป้าย caption "ทุ่งหญ้าของออฟฟิศ" — แคนวาสไม่ถูกวาด

**สาเหตุ** (ทำซ้ำได้ใน Playwright): `arcade-sheep.js` boot ตอนที่ section `page-home` ยังไม่ถูกแสดง
(เข้าเว็บที่ `#games`, reload ขณะอยู่อีกหน้า, หรือ route เปลี่ยนระหว่างไฟล์กำลัง parse) ทำให้
`layout()` ได้กล่องขนาด 0 → retry แค่ 30 เฟรมแล้วเลิก และตอนที่กดกลับหน้าแรก `start()` ก็
`return` ทันทีเพราะมี `raf` ทำงานอยู่แล้ว จึงไม่มีใครวาดลง backing store ใหม่ (ขนาดยังเป็น 300×150
default) → canvas โปร่งใส 100% ส่วน `.night-sky` ของธีมกลางคืนใช้ ResizeObserver วาดใหม่ทุกครั้ง
จึงไม่เจอปัญหานี้

**แก้**: เพิ่ม `repaint()` ตัวเดียว (layout ใหม่ถ้าขนาดเปลี่ยน + วาดทันที) แล้วเรียกจาก
`ResizeObserver` ของ host, `IntersectionObserver` (ตอน hero กลับมาในจอ), `hashchange`, `load`,
`visibilitychange` และคลิกที่ `[data-page]`/`.nav-btn` (60 ms + 400 ms) — ต้นทุนต่ำเพราะ no-op
เมื่อไม่มีอะไรเปลี่ยน; `window.arcadeMap.repaint()` เปิดให้เรียกเองได้

**ตรวจแล้ว**: เข้า `#games` → กลับหน้าแรก, reload ขณะอยู่อีกหน้า, สลับ night→light ไป-กลับ,
มือถือ 390 px, แท็บเล็ต 900 px, reduced-motion, โหลดช้า (หน่วง `arcade-sheep.js` 900 ms) —
ทุกกรณี canvas มีพิกเซลทึบ ~72%
