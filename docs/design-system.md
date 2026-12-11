# Tibia100 design system

How the site looks and why, so a new page or component comes out looking like the rest.

- **Tokens**: the top of [`apps/web/src/styles.css`](../apps/web/src/styles.css). The only place a raw
  colour, size or duration is written.
- **Living reference**: the `/styleguide` page ([`Styleguide.tsx`](../apps/web/src/pages/Styleguide.tsx)),
  every token and shared component drawn with the real classes, in both themes. Not in the nav.
- **Lint**: [`apps/web/src/styles.test.ts`](../apps/web/src/styles.test.ts) runs with `bun run test`
  and in CI. It fails on a raw colour, font size, weight, radius, off-scale spacing, an unnamed
  layer, a new breakpoint, an unknown token, or inline spacing/type/colour in a component.

## Principles

1. **Tokens, not numbers.** If no token fits, either the design is off-system or the system needs a
   new token. Decide which; don't write the number.
2. **Flat, layered, bordered.** Depth is a step in surface tone plus a 1px border. Only layers that
   float over the page (dialogs, menus, popovers, toasts) cast a shadow.
3. **One accent, used sparingly.** Orange means the primary action, the current selection, progress
   or a link. Status colours mean state. Rarity colours mean rarity. Nothing is coloured for looks.
4. **Square is static, round is a toggle.** Tags, badges and tiles have small square corners. Pills
   are chips: filters you switch on, off or remove (and the portrait chips that pick a character).
5. **One row, one height.** Controls that share a row share a size.
6. **The game's art stays the game's.** Sprites are pixel art (`image-rendering: pixelated`) at whole
   multiples, in slots like the game's containers. The map keeps the game's colours in both themes.

## Colour

Semantic names only; both themes define the same ones. The light theme is keyed on
`:root[data-theme='light']`, which `index.html` sets before first paint (saved choice, else the
system's).

| Group | Tokens | Use |
|---|---|---|
| Surfaces | `--bg` · `--surface` · `--surface-2` · `--surface-3` | Page · cards, dialogs, inputs · insets, hovers, default buttons · pressed, selected rows, meter tracks |
| Lines | `--border` · `--border-strong` | Hairlines and card edges · control edges and floating layers |
| Text | `--text` · `--text-2` · `--muted` | Primary · secondary · captions, hints, placeholders (never something you must read to act) |
| Accent | `--accent` · `--accent-strong` · `--accent-ink` | Action, selection, progress, links · its hover · text on it |
| Status | `--ok` · `--warn` · `--danger` · `--info` | Done/owned · needs attention/to do · error/destructive · the second character in a comparison |
| Tints | `--{accent,ok,warn,danger}-soft` · `-border` | The fill and edge of something tinted. Derived with `color-mix`, so they follow the theme |
| Rarity | `--t-mythic` … `--t-common` | Tier badges, slots and rarity figures. Set `--tier` with a `.tier-*` class |
| Floating | `--shadow-float` · `--backdrop` | The one shadow · behind a dialog |
| Over pictures | `--scrim` · `--on-scrim` · `--map-*` | Text over sprites and the map; the same in both themes |

Raw `rgba(0, 0, 0, a)` is allowed for shading only (drop shadows on sprites, vignettes).

## Type

System sans (`--font`) for everything. The brand serif (`--font-brand`) only for the logo and the
big score numerals. Mono (`--mono`, or the `.code` class) for tokens, links and pasted logs.

| Token | px | Use |
|---|---|---|
| `--fs-display` | 48–72 | The score |
| `--fs-hero` | 24–34 | A character's name |
| `--fs-4xl` | 28 | Page titles (`.page-head h1`) |
| `--fs-3xl` | 24 | Stat numerals, titles inside a card |
| `--fs-2xl` | 20 | Prose headings |
| `--fs-xl` | 18 | Section titles (`.section-title`) |
| `--fs-lg` | 16 | Card titles |
| `--fs-base` | 15 | Body |
| `--fs-md` | 14 | Controls, row titles, dense body |
| `--fs-sm` | 13 | Secondary text, small controls (`.small`) |
| `--fs-xs` | 12 | Captions, hints |
| `--fs-2xs` | 11 | Tags, counters, uppercase labels |

- Weights: `--fw-regular` 400, `--fw-medium` 500, `--fw-semibold` 600, `--fw-bold` 700. Nothing between.
- Line height: `--lh-tight` 1.2 headings and numerals, `--lh-snug` 1.35 multi-line labels,
  `--lh-body` 1.5, `--lh-prose` 1.65 long-form.
- Uppercase labels are always `--fs-2xs`, semibold, `--ls-wide`. Headings use `--ls-tight`.
- Counts and percentages use tabular figures (`.num`).

## Space, shape, size

- **Space**: a 4px grid with half steps, `--space-0-5` (2px) to `--space-14` (56px); the number × 4
  is the px. Gaps, paddings and margins take these (0 and 1px aside). A sum that isn't on the scale
  is written as a `calc()` that names its parts. Helpers (`.gap-8`, `.mt-12`, `.mb-20`…) are named by
  px and sit on the same scale.
- **Radius**: `--radius-xs` 2 meters and swatches · `--radius-sm` 3 tags and menu rows · `--radius` 4
  controls and tiles · `--radius-lg` 6 cards, dialogs, popovers · `--radius-pill` chips and counters ·
  `--radius-round` dots and portraits.
- **Control heights**: `--control-md` 40 by default (buttons, inputs, selects, segmented) ·
  `--control-sm` 32 in dense places (top bar, dialog heads, the map's side panel; `.btn-sm`,
  `.input-sm`, `.select-sm`) · `--control-lg` 48 for a page's one call to action · `--control-xs` 28 chips.
- **Icons**: 16px beside text (`--icon`), 14px in small controls, 18px in banners; 12px inside tags.
  Stroke icons from `components/icons.tsx`, inheriting `currentColor`.
- **Layout**: `--container` 1120px; page gutters 16px, 24px from 720px. `--topbar-h`, `--bottom-nav-h`.
- **Breakpoints**: 560 · 720 (phone ↔ desktop: the nav moves to the bottom) · 900 · 1100. No others.
- **Layers**: `--z-float` < `--z-sticky` < `--z-dropdown` < `--z-bar` < `--z-nav` < `--z-toast`.
  Plain 1 and 2 only order siblings inside one component. Dialogs use the browser's top layer.
- **Motion**: `--dur-fast` 0.1s presses and row hovers · `--dur` 0.15s colour, border, opacity ·
  `--dur-slow` 0.3s size and progress · `--dur-pulse` 1.4s a looping "live" pulse (`.live-dot`). Everything stops under `prefers-reduced-motion`.

## Looks (outfits, mounts, creatures, NPCs)

Every look is drawn by `LookSprite` and sized by one rule, `.look-canvas`. Game tiles are 32px:

- A look is drawn on a grid of at least 2×2 tiles (`--look`, 64px), at its own pixels. A one-tile
  creature sits in that same 64px box, so it stays smaller than a two-tile one, as in the game.
- It only grows by a whole `--look-scale` (2 = 128px: the character header, the outfit editor's
  preview). Never a fraction, never below 1.
- No page sizes a look: no `width`, `max-width` or `transform: scale` on `.look-canvas` or a
  `canvas`. `styles.test.ts` fails on it.
- The box around a look is at least `--look` square (`.slot` at 64, `.avatar`, `.small-sprite`,
  `.plan-sprite`). The one exception is `.avatar-sm`, which is too small for a whole look and
  shows the middle of a full-size one.

## Focus and states

- One focus ring everywhere: `2px solid var(--accent)`, 2px away. Rows that fill their list draw it
  inside (`outline-offset: -2px`). Text inputs show the accent border and a soft ring instead.
- Hover steps the surface up one tone or the border to `--border-strong`; selected is the accent
  border with `--accent-soft`; disabled is 50–55% opacity with `cursor: not-allowed`.

## Components

Use these before writing a new class. The styleguide shows each one.

| Need | Use |
|---|---|
| An action | `.btn` + `.btn-primary` (one per view) / `.btn-accent` / `.btn-ghost` / `.btn-danger`; sizes `.btn-sm` `.btn-lg`; `.btn-icon` with an `aria-label`. A quiet text action is `.linkish` |
| A form field | `.field` > `.field-label` + `.input` / `.select` / `.textarea` + `.field-hint`. Search is `.search` > icon + `.input`. Suggestions: `<Combobox>`, `<SearchCombo>` |
| A few exclusive views | `<Segmented>` (`.seg`) |
| Sections of a page | `.tabs` |
| Filters that toggle | `.chip` (`aria-pressed`); an active filter is `.list-chip` |
| A small static label | `.tag` + `.tag-ok` / `.tag-accent` / `.tag-warn` / `.tag-danger`; `.tag-outline` for quiet metadata; `.tag-caps` |
| Rarity | `<TierBadge>`, `<Slot>` |
| "I have this" | `<CheckButton>` / `<Check>`; native checkboxes in a `.toggle` |
| A surface | `.card` (+ `.card-pad`); tiles inside are `--surface-2` with `--radius` |
| A message | `.banner` (+ `-accent`, `-danger`); inline `.text-danger` / `.text-ok`; `useToast()` for what just happened |
| A list | `.list` of `<ListRow>`; with sort, filters and search from `<ListBar>` / `useListView` |
| Progress | `.meter` and friends (4, 6 or 8px, square ends, green when complete); `<StepBar>` |
| Floating | `<Menu>`, `<Popover>` / `<InfoTip>`, `<Dialog>` |
| Nothing there / loading | `.empty`, `.skeleton` |

## Adding to the system

- **A new component**: build it from tokens and the classes above; put its rules in `styles.css`
  under a comment that says what it is and where it's used; add a specimen to the styleguide when
  it's shared by more than one page.
- **A new token**: only when a value has a meaning the scale lacks. Add it to `:root` with a comment
  on its use (and to the light theme if it's a colour), to the table here, and to the styleguide.
- **One-off geometry** (a sprite's box, a grid's column width) can be a plain px size. Spacing,
  type, colour, radius and motion cannot.
