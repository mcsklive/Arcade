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
