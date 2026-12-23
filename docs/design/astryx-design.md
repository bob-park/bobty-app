# Design System Based on Astryx

Source: <https://astryx.atmeta.com/docs/tokens> (neutral theme). Values are written as `light` / `dark`;
a single value is the same in both modes. Hue palette, data-visualization, and syntax tokens are not
copied here — read them at the source.

## 1. Visual Theme & Atmosphere

Astryx is a quiet, neutral system: a near-black accent on gray and white surfaces, with color reserved
for status. Pages sit on a light-gray body (`#f1f1f1`) and content lives on white surface cards
(`#ffffff`). Figtree handles every role — headings, body, labels — at semibold or lighter weights.

**Key Characteristics:**

- Neutral accent (`#1b1b1b` / `#f1f1f1`) — no brand color; CTAs are near-black, near-white in dark
- Gray body + white surface cards (`#f1f1f1` + `#ffffff` / `#1b1b1b` + `#262626`)
- Figtree for everything; headings are 600, never 700+ with negative tracking
- 12px radius controls, 16px radius containers
- Hairline translucent borders (`#00000014` / `#ffffff1A`)
- Color only for status: info blue, success green, warning yellow, error red

## 2. Color Palette & Roles

### Accent & Surfaces

| Token                        | Light       | Dark        | Role                          |
| ---------------------------- | ----------- | ----------- | ----------------------------- |
| `--color-accent`             | `#1b1b1b`   | `#f1f1f1`   | Primary CTA, focus ring       |
| `--color-on-accent`          | `#ffffff`   | `#111111`   | Text on accent                |
| `--color-accent-muted`       | `#d4d4d4`   | `#474747`   | Muted accent fill             |
| `--color-background-body`    | `#f1f1f1`   | `#1b1b1b`   | Page background               |
| `--color-background-surface` | `#ffffff`   | `#262626`   | Cards, header, raised content |
| `--color-background-muted`   | `#f1f1f1`   | `#1b1b1b`   | Tracks, code background       |
| `--color-neutral`            | `#0000000F` | `#ffffff1A` | Neutral fill (ghost / hover)  |
| `--color-overlay`            | `#00000080` | `#000000CC` | Modal scrim                   |

### Text & Icon

| Token                    | Light     | Dark      |
| ------------------------ | --------- | --------- |
| `--color-text-primary`   | `#000000` | `#ffffff` |
| `--color-text-secondary` | `#474747` | `#9e9e9e` |
| `--color-text-disabled`  | `#919191` | `#525252` |
| `--color-text-accent`    | `#1b1b1b` | `#f1f1f1` |
| `--color-icon-secondary` | `#6a6a6a` | `#9e9e9e` |

### Border

| Token                       | Light       | Dark        | Role                      |
| --------------------------- | ----------- | ----------- | ------------------------- |
| `--color-border`            | `#00000014` | `#ffffff1A` | Default hairline          |
| `--color-border-emphasized` | `#d4d4d4`   | `#525252`   | Dividers, emphasized edge |
| `--color-border-control`    | `#848484`   | `#777777`   | Field / checkbox edge     |

### Status

| Status  | Fill (`--color-*`)    | On fill               | Muted fill (`-muted`)   | Text (`--color-text-*`) |
| ------- | --------------------- | --------------------- | ----------------------- | ----------------------- |
| info    | `#0074e2` / `#6d9cfe` | `#ffffff` / `#111111` | `#b9d7ff` / `#88bcff3D` | `#0067ce` / `#a1caff`   |
| success | `#198100` / `#64af4c` | `#ffffff` / `#111111` | `#bce0bb` / `#90ca903D` | `#2f7d33` / `#90ca90`   |
| warning | `#ffce2f`             | `#111111`             | `#fae19e` / `#e2b6233D` | `#836700` / `#eec448`   |
| error   | `#c9303a` / `#ff705d` | `#ffffff` / `#111111` | `#ffc4be` / `#ff98903D` | `#c0262c` / `#ffaea7`   |

## 3. Typography Rules

### Font Families

- **Heading / Body**: `Figtree`, fallbacks: `Helvetica Neue, Helvetica, Arial, sans-serif`
- **Code**: `SF Mono`
- Astryx never loads font files, and this template does not bundle Figtree: `--font-sans` in
  `src/app/globals.css` is the fallback stack, so Figtree shows only where it is installed. Figtree has
  no Korean glyphs — 한글은 시스템 폰트로 표시된다.

### Hierarchy

Scale is `round(14 × 1.2^step)` on a 14px base. Weights: 400 / 500 / 600 / 700.

| Role       | Size             | Weight | Line Height |
| ---------- | ---------------- | ------ | ----------- |
| Display 1  | 2.625rem (42px)  | 600    | 1.24        |
| Display 2  | 2.1875rem (35px) | 600    | 1.26        |
| Display 3  | 1.8125rem (29px) | 600    | 1.24        |
| H1         | 1.5rem (24px)    | 600    | 1.33        |
| H2         | 1.25rem (20px)   | 600    | 1.4         |
| H3 / Large | 1.0625rem (17px) | 600    | 1.41        |
| H4         | 0.875rem (14px)  | 600    | 1.43        |
| H5         | 0.75rem (12px)   | 600    | 1.67        |
| H6         | 0.625rem (10px)  | 600    | 1.6         |
| Body       | 0.875rem (14px)  | 400    | 1.43        |
| Label      | 0.875rem (14px)  | 500    | 1.43        |
| Supporting | 0.75rem (12px)   | 400    | 1.67        |

This template is a desktop app with a 13px body (`src/app/globals.css`). It takes only the family,
weights, and "no negative tracking" rule from Astryx, not the size scale.

## 4. Component Stylings

### Buttons

- Height: 28px (sm) / 32px (md) / 36px (lg) — `--size-element-*`
- Radius: 12px (`--radius-element`)
- **Primary**: `--color-accent` background, `--color-on-accent` text
- **Ghost / Secondary**: transparent or `--color-neutral` background, `--color-text-primary` text
- **Destructive**: `--color-error` background, `--color-on-error` text

### Badges

- Muted status fill + matching status text (e.g. success: `#bce0bb` bg, `#00490b` text; dark `#90ca903D` / `#90ca90`)
- Radius: 8px (`--radius-inner`)

### Cards

- `--color-background-surface` on the body background, 16px radius (`--radius-container`), no border needed
- Settings sections (`SettingSection`) are these cards; rows inside are split by the default hairline

### Focus

- `2px solid var(--color-accent)`, offset 3px

## 5. Layout Principles

### Spacing

`--spacing-{n}` = `n × 0.25rem`: 0, 0.5 (2px), 1 (4px), 1.5 (6px), 2 (8px), 3 (12px), 4 (16px), 5 (20px),
6 (24px), 7 (28px), 8 (32px), 9 (36px), 10 (40px), 11 (44px), 12 (48px). Same steps as Tailwind's
spacing scale.

### Border Radius

| Token                | Value  | Use                    |
| -------------------- | ------ | ---------------------- |
| `--radius-inner`     | 8px    | Badges, nested items   |
| `--radius-element`   | 12px   | Buttons, fields        |
| `--radius-container` | 16px   | Cards, menus, dialogs  |
| `--radius-page`      | 32px   | Page-level shells      |
| `--radius-full`      | 9999px | Avatars, pills         |

Content widths: 640px for text and forms, 960px for mixed content.

## 6. Depth & Elevation

Astryx names three levels (`--shadow-low`, `--shadow-med`, `--shadow-high`) but does not publish their
values. This template is flat (daisyUI `--depth: 0`); where a shadow is needed, use:

- Subtle: `rgba(0,0,0,0.03) 0px 4px 24px`
- Micro: `rgba(16,24,40,0.04) 0px 1px 4px`

### Motion

- Duration: fast 175ms, medium 410ms, slow 975ms, exit 175ms
- Easing: standard / entrance / move `cubic-bezier(0.24, 1, 0.4, 1)`, exit `cubic-bezier(0.3, 0, 0.6, 0.6)`

## 7. Do's and Don'ts

### Do

- Use the neutral accent (`primary`) for the one primary action in a window
- Put content on `bg-card` cards over the `bg-base-200` window background
- Apply 12px radius on buttons and fields, 16px on cards
- Use status colors only to convey status

### Don't

- Don't introduce a brand color or colored CTAs
- Don't hard-code hex values in components — use the theme tokens
- Don't use bold (700) with negative tracking for headings — headings are 600
- Don't use pill buttons

## 8. Responsive Behavior

Astryx defines no breakpoint tokens. Windows are resizable, so use Tailwind's defaults
(640 / 768 / 1024 / 1280 / 1536px) when a layout must adapt. Astryx's layout guidance: three regions
above 1024px, two from 768px, one below.

## 9. Agent Prompt Guide

### daisyUI Mapping

The app consumes Astryx through the daisyUI `light` / `dark` themes in `src/app/globals.css`. The last
five rows are the template's own tokens in the `[data-theme]` blocks.

| Theme token                           | Astryx token                           | Light                 | Dark                  |
| ------------------------------------- | -------------------------------------- | --------------------- | --------------------- |
| `base-100` (raised surface)           | `--color-background-surface`           | `#ffffff`             | `#262626`             |
| `base-200` (window background)        | `--color-background-body`              | `#f1f1f1`             | `#1b1b1b`             |
| `base-300` (borders)                  | `--color-border-emphasized`            | `#d4d4d4`             | `#525252`             |
| `base-content`                        | `--color-text-primary`                 | `#000000`             | `#ffffff`             |
| `primary` / `primary-content`         | `--color-accent` / `on-accent`         | `#1b1b1b` / `#ffffff` | `#f1f1f1` / `#111111` |
| `secondary` / `secondary-content`     | `--color-accent-muted`                 | `#d4d4d4` / `#111111` | `#474747` / `#ffffff` |
| `neutral` (secondary text)            | `--color-text-secondary`               | `#474747`             | `#9e9e9e`             |
| `info` / `info-content`               | `--color-info` / `on-info`             | `#0074e2` / `#ffffff` | `#6d9cfe` / `#111111` |
| `success` / `success-content`         | `--color-success` / `on-success`       | `#198100` / `#ffffff` | `#64af4c` / `#111111` |
| `warning` / `warning-content`         | `--color-warning` / `on-warning`       | `#ffce2f` / `#111111` | `#ffce2f` / `#111111` |
| `error` / `error-content`             | `--color-error` / `on-error`           | `#c9303a` / `#ffffff` | `#ff705d` / `#111111` |
| `radius-selector` / `field` / `box`   | `--radius-inner / element / container` | 8 / 12 / 16px         | same                  |
| `card` (section cards)                | `--color-background-surface`           | `#ffffff`             | `#262626`             |
| `divider` (row hairlines)             | `--color-border`                       | `#00000014`           | `#ffffff1A`           |
| `subtle` (ghost / hover fill)         | `--color-neutral`                      | `#0000000F`           | `#ffffff1A`           |
| `muted` (secondary text)              | `--color-text-secondary`               | `#474747`             | `#9e9e9e`             |
| `accent-subtle` (tinted fill)         | `--color-accent-muted`                 | `#d4d4d4`             | `#474747`             |

### Quick Color Reference

- Accent: `#1b1b1b` / `#f1f1f1`
- Text: `#000000` / `#ffffff`
- Secondary text: `#474747` / `#9e9e9e`
- Page background: `#f1f1f1` / `#1b1b1b`
- Surface: `#ffffff` / `#262626`

### Example Component Prompts

- "Create a settings section: `SettingSection` (`bg-card rounded-box`) on the `bg-base-200` window. `SettingRow`s split by `border-divider`, `text-muted` descriptions, a `Segmented` for the choice, one primary `Button` (near-black, 12px radius)."
