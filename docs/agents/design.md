---
title: Design
scope: src/**/*.{tsx,css}
applies_to: any UI work — new screen, component, color, spacing
related:
  - ./libs/tailwind-daisyui.md
  - ./libs/theme.md
  - ./conventions/react-sections.md
---

# Design

> **Read [`docs/design/`](../design/) before building or changing any UI.** Colors exist only in `src/app/globals.css`. Components use semantic classes. Check every change in light **and** dark.

## Sources of truth

1. [`docs/design/`](../design/) — the app's design system (currently `astryx-design.md`: neutral near-black accent, gray window + white cards, color only for status, 12px controls / 16px cards).
2. The existing skeleton UI, which follows vee-app's look: settings tab bar, bordered section cards, label-left/control-right rows, segmented radio groups, switches, tinted buttons, Helvetica Neue at 13px.

When the two disagree, ask the user. Do not invent a third style.

## Rules

- **Colors live only in `src/app/globals.css`.**
  - The `light`/`dark` daisyUI theme blocks hold the core colors.
  - Tokens daisyUI has no slot for live in the `[data-theme]` blocks: `card`, `divider`, `subtle`, `muted`, `accent-subtle`, `control`. The terminal's 16 colors are the `--term-*` variables there; `useTerminal` reads them.
  - Never write a hex/rgb value in a component.
- **Use semantic classes:**
  - surfaces: `bg-base-100`, `bg-card`, `bg-subtle`
  - text: `text-base-content`, `text-muted`, `text-primary`
  - borders: `border-base-300`, `border-divider`; the edge of a form control `border-control` (Astryx `--color-border-control`, ≥ 3:1)
- A new token must get a value in **both** the light and dark blocks.
- **Reuse the settings building blocks** in `src/shared/components/settings/` before writing new ones:
  - `SettingSection`, `SettingRow`
  - `Segmented`: for a pick-one choice of 2–4 options, use this instead of a `<select>`
  - `Switch`: for on/off
  - `Button`
- **Icons on buttons:** a button with a clear meaning gets an icon before its text (`icon` prop): add `plus`, delete `trash`, edit `edit`, copy `copy`, import `import`, reconnect and reset `redo`. Cancel and Save stay text only. One action uses one icon everywhere. Icons are inline SVG paths in `src/shared/components/icons/Icon.tsx`; don't add an icon library. An icon-only button is an `IconButton`, whose `label` is both its name and its tooltip (`TooltipLayer` shows any `data-tip`). `title` is only for the full text of something cut off.
- **Dropdowns:** `SearchSelect` for choosing from a list, with a search field above it (the key picker, `KeySelect`); `Popover` for anything else that opens under a control. No native `<select>`, `<datalist>` or daisyUI `dropdown`: a panel would cut it off.
- **Actions on an item** of a list go in `Menu` (`src/shared/components/Menu.tsx`): the most used three as tiles, the rest as rows, delete last. A right-click and a `...` button on the item open the same menu.
- **Tool panels** use `ToolPanel` for the header, loading, "not connected" and errors. An error after the first answer stays above the old content.
- Forms use `src/shared/components/form/*`, questions use `ConfirmDialog` (or `Modal` for more than two answers), never a system alert.
- **Transfers** are toast cards (`TransferToasts`) at the bottom right of every tab. What succeeded leaves after 5 s; failures, questions and skipped links stay.
- **Motion** lives in `globals.css`:
  - `button`, `summary`, `[role='option']` and `[data-hover]` fade their hover, press and selection styles. Put `data-hover` on any other element with a `hover:` style.
  - Something that appears uses `enter-fade`, `enter-left` or `enter-right`; a screen that stays mounted uses `screen-fade`. Things leave at once.
  - `prefers-reduced-motion` switches all of it off in one place.
- A focus outline follows the element's corners: a focusable area gets `rounded-xl` like the controls.
- Every string comes from `useI18n().t` ([i18n](./libs/i18n.md)).
- **Accessibility:**
  - Keep the roles the building blocks use: `radiogroup`/`radio`, `switch`, `tablist`/`tab`.
  - Keep the `:focus-visible` ring.
  - Icon-only controls need an `aria-label`.
- **Check before you finish:**
  - Look at the screen in Light and Dark (Settings → Theme).
  - Look at it in 한국어 and English; Korean strings are often longer.
