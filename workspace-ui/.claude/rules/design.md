---
paths:
  - "**/*.{tsx,css}"
---

# Gentics GenAIx UI: Design System

This document describes the shared design language of the Workspace UI and the Design Studio: colours, type, spacing, shapes, shadows, icons, motion, states and the building blocks of the shared component layer. The token values live as CSS custom properties in the global styles of `libs/shared`; this document says what each token is for.

Layout and building blocks that exist only in the Workspace UI: `design-workspace.md` (§11, §12).

---

## 1. Ground rules

1. **Tokens only.** Every colour, radius, shadow, duration and font size comes from a token. No other hex or alpha values.
2. **If a value is missing,** the nearest token applies.
3. **Both themes.** Every building block works in light and dark. Colours always go through tokens; switching the theme changes only the colour block of the tokens.
4. **Accessibility comes before branding** (WCAG 2.2 AA), with two defined exceptions (§4.1, §4.2).

---

## 2. Look & feel

- **A calm tool, not a marketing page.** The interface feels like an IDE: fixed columns, clear 1 px lines, dense but airy lists. The colourful area is the **preview of the website**, not the work surface around it.
- **White carries.** Work areas, chat, panels, cards and forms are white (`--bg-surface`). Tinted areas (`--bg-subtle`) appear only in small doses: hover, chips, headers of chat cards, footer bars.
- **Blue means: interactive.** Azure/accent marks only action, selection, focus and references. Blue is never decoration and never body text.
- **Hierarchy through size and colour, not weight** (§5).
- **One thing at a time.** One step is visible, the rest waits. No explanation or hint lines under building blocks: labels and states speak for themselves.
- **Motion is short and has a direction.** Things rise slightly or appear in place. Nothing jumps or bounces (exception: the success checkmark).

---

## 3. Colours

### 3.1 Tokens

Every colour that is needed with transparency has an `-rgb` variant (`rgba(var(--interactive-rgb), .10)`). Only the colour block changes between themes.

| Token | Role |
|---|---|
| `--fg-primary` | Primary text, headings, values, strong labels |
| `--fg-primary-rgb` | Base for lines, scrollbar, skeletons |
| `--fg-secondary` | Secondary text, descriptions, table headers |
| `--fg-secondary-rgb` | Base for field borders, chevrons and the like |
| `--fg-muted` | Meta text, counters, overlines, placeholders |
| `--interactive` | Active state, focus, selection border, icon accent, links |
| `--interactive-fill` | Fill of primary buttons, send, checkbox boxes |
| `--interactive-rgb` | Base of all blue hover/selection areas (§3.2) |
| `--bg-surface` | Panels, cards, chat cards, popovers, inputs |
| `--bg-canvas` | Area behind the chat and the columns |
| `--bg-subtle` | Small fills: row hover, chips, header/footer bars |
| `--bg-preview-stage` | Only the stage behind the page preview |
| `--bg-solid` / `--fg-on-solid` | Dark area and the text on it: own chat message, toast, selection bar, primary button on dark areas |
| `--agent-message-bg` / `--agent-message-border` | Background and border of the agent message |
| `--border-subtle` | Default divider, card border |
| `--border-strong` | Stronger border: buttons, popovers, composer |
| `--border-field` | Border of input fields (§4.2) |
| `--shadow-tone-rgb` | Colour of all shadows and backdrops |
| `--error` / `--error-bg` | Error, blocking check, delete |
| `--warning` / `--warning-bg` | Warning, locked element, new tag type |
| `--success` / `--success-bg` | Success, passed check, changed spot |

### 3.2 Blue state areas (alpha of `--interactive-rgb` on `--bg-surface`)

| Purpose | Value | Examples |
|---|---|---|
| Light hover | `.05`–`.07` | Menu items, to-do rows, secondary button (`.06`) |
| Icon/ghost hover | `.10` | Icon buttons, ghost buttons, logo mark in the top bar |
| Selected | Fill `.09` + border `.26` | Active session, current page, selected table row |
| Pressed / on | `.14`–`.16` | Toggle icon button, active viewport, active tab (`.12` + border `.28`), secondary and ghost button while pressed (`.14`) |
| Reference / chip | Fill `.13` + border `.30` | `@` token, reference chip |
| Focus halo (fields) | `0 0 0 3px rgba(interactive, .16)` | Inputs, search field, textarea |
| Match highlight | `.26`–`.30` | `<mark>` in search results |

Row hover in lists (sessions, tables, selection lists) uses `--bg-subtle` instead of blue.

### 3.3 Status colours

- Never show status through colour alone: always **icon + text** (e.g. `circle-alert` + “2 missing”).
- Status chip: text `--error|--warning|--success` on `--error-bg|--warning-bg|--success-bg`.
- Check row with an error: border `rgba(error, .30)` plus a **3 px** left edge in `--error`; warning: 3 px left edge in `--warning`.
- Invalid field: border `rgba(error, .55)`, fill `--error-bg`, required asterisk in `--error`.
- “New tag type” / locked by the template: warning family (`--warning-bg`, border `rgba(warning, .45)`).

---

## 4. Contrast

Thresholds per WCAG 2.2 AA: **1.4.3** text ≥ 4.5:1 (large text ≥ 3:1; large means ≥ 24 px regular or ≥ 18.66 px bold, medium 500 does not count as bold); **1.4.11** UI boundaries and focus ≥ 3:1. The text and surface pairs of the tokens meet this; exceptions exist only in §4.1 and §4.2.

**Meta text:** Text that carries information is never lighter than `--fg-muted`. Disabled elements and purely decorative icons are exempt.

### 4.1 Exception: brand blue as fill and link colour

Primary buttons, send, checked checkboxes and plan steps use `--interactive-fill` with white content, hover `--interactive`. Text links and text buttons (e.g. “Show all”, “Add step”) use `--interactive`. These pairs are at 2.35–3.06:1 and thus below WCAG 1.4.3. This is a deliberate decision.

- Applies **only** to the places named.
- No body text, meta text or status text in `--interactive` or `--interactive-fill`.
- White text on `--interactive-fill`/`--interactive` always in weight 500, at least 12 px, short (1–3 words), with an icon where possible.
- Links in `--interactive` are underlined on hover and focus (`text-underline-offset: 2px`).

### 4.2 Exception: border of input fields

The resting border of inputs, selects and textareas (`--border-field`) is at ≈ 2:1 and thus below WCAG 1.4.11. This is a deliberate decision.

- Applies only to the resting border. Focus (`--interactive` + halo) and invalid (§3.3) stay unchanged.
- Every field has a visible label above it.

---

## 5. Typography

- **Font:** `--font-sans`. **Mono:** `--font-mono`, only for code, IDs, file names.
- **Only two weights:** 400 for text, data and meta; 500 for headings, buttons, labels, names in lists, active tabs.
- **Numbers** in tables, counters, KPIs and times: `font-variant-numeric: tabular-nums`.

### 5.1 Sizes

| Token | Weight | Colour | Use |
|---|---|---|---|
| `--font-size-overline` | 500 | `--fg-muted` | `uppercase`, letter spacing `.07em`–`.08em`: section headers, header of chat cards (there `--fg-primary`), table headers, field keys |
| `--font-size-xs` | 400 | `--fg-muted` | Meta, times, counters, status in the header bar |
| `--font-size-sm` | 400/500 | `--fg-secondary` | Secondary text, small buttons, tables, chips |
| `--font-size-base` | 400/500 | `--fg-primary` | Body text, buttons, list names, inputs, panel titles |
| `--font-size-md` | 500 | `--fg-primary` | Titles of dialog and drawer, emphasis on the review page |
| `--font-size-lg` | 400 | `--fg-primary` | Input on the dashboard |
| `--font-size-xl` | 500 | `--fg-muted` | Letter spacing `-.01em`: greeting on the dashboard; KPI value in `--fg-primary` |
| `--font-size-2xl` | 500 | `--fg-primary` | Letter spacing `-.015em`: success heading after publishing |

Badges: `--font-size-overline`, 500, `uppercase`, letter spacing `.06em`. Labels of form fields: `--font-size-sm`, 500, `--fg-primary`, above the field.

---

## 6. Shape: radius, lines, shadows

### 6.1 Radius

| Token | Use |
|---|---|
| `--corner-xs` | Checkbox, `kbd`, mini close buttons, text highlights, element labels |
| `--corner-sm` | Badges, `@` tokens, status chips |
| `--corner-md` | Small buttons, icon buttons, inputs, selects, menu and popover items, tabs |
| `--corner-lg` | Buttons, list rows, check rows, attachments, KPI tiles, toast |
| `--corner-xl` | Chat cards (parts), popovers, menus, floating bars, preview page |
| `--corner-2xl` | Cards, chat bubbles, composer |
| `--corner-3xl` | Modal dialogs |
| `--corner-full` | Avatars, pills, icon chips, step numbers |

### 6.2 Lines

- Zones are separated by **1 px lines** in `--border-subtle`, not by shadows or colour fills.
- `--border-strong` for borders that outline a control (buttons, composer, popover, dialog).
- Splitter: hit area 9 px, visible 1 px `--border-subtle`; on hover/drag 2 px `--interactive` plus grip (4 × 30 px → 46 px, colour from `rgba(fg-primary,.22)` to `--interactive`).

### 6.3 Shadows

The default is **flat**. Only what floats above the content gets a shadow. Values in parentheses are variants of the token; their colour is always `rgba(var(--shadow-tone-rgb), a)`.

| Token | Use |
|---|---|
| `--elevation-1` | Composer at rest, preview page (`0 1px 3px .07`), active segment button (`.10`) |
| `--elevation-float` | Floating composer; release bar `0 4px 16px .10` |
| `--elevation-pop` | Popovers, menus, hover card (`.20`), element menu (`0 14px 38px .22`) |
| `--elevation-sheet` | Page settings that drop over the preview |
| `--elevation-modal` | Modal dialogs; drawer `0 0 40px .22` |
| `--elevation-toast` | Toast, selection bar (`0 8px 22px .30`) |

Backdrop behind drawer/dialog: `rgba(var(--shadow-tone-rgb), .28)`.

---

## 7. Spacing & density

The interface is **compact**. Scale in px: `2 · 4 · 6 · 8 · 10 · 12 · 14 · 16 · 20 · 24 · 28`.

| Element | Padding / size |
|---|---|
| Button | 8 × 12 px; small 4 × 10 px; icon–text gap 6 px |
| Icon button | 28 × 28 px, icon 16–20 px |
| Input / search field | Height 32 px, 6 × 8 px |
| List row | 8 × 8 px, gap between rows 2 px |
| Chat card (part) | Header 8 × 10 px, body 10 × 10 px, footer 8 × 10 px |
| Chat bubble | 10 × 12 px, gap between messages 12 px |
| Card / panel content | 12–16 px |
| Top bar | Height 48 px, sides 12 px |
| Panel header | Height at least 44 px |
| Tab bar (preview) | Height 40 px |

---

## 8. States & focus

| State | Appearance |
|---|---|
| **Focus (keyboard)** | Every interactive element: `box-shadow: 0 0 0 2px var(--bg-surface), 0 0 0 4px var(--interactive)` on `:focus-visible`. |
| **Focus (text field)** | Border `--interactive` + halo `0 0 0 3px rgba(interactive,.16)` instead of the ring. |
| **Hover** | See §3.2. Transition `--duration-state` on `background`, `color`, `border-color`, `opacity`. |
| **Pressed (button)** | While the button is pressed (`:active`): scale `--press-scale`, transition `--duration-state` (§10). Secondary and ghost additionally fill `rgba(interactive,.14)` (§3.2). Not on disabled buttons. |
| **Selected** | `rgba(interactive,.09)` + border `rgba(interactive,.26)`; on tiles 2 px `--interactive` + checkmark badge. |
| **Disabled** | `opacity: .42`, `cursor: not-allowed`, no hover. |
| **Read-only** | Fill `--bg-subtle`, text `--fg-secondary`, border `--border-subtle` (dashed on property fields). |
| **Invalid** | See §3.3. |
| **Loading** | Skeleton: gradient `rgba(fg-primary,.05 → .11 → .05)`, 200 % wide, `--duration-skeleton` linear infinite. “Thinking”: three 5 px dots in `--interactive-fill`, 1 s, staggered by 0.14 s, 3 px lift. Streaming: no cursor, the text grows in place (decision GPU-2725). |
| **Empty** | Centred text 12–13 px in `--fg-muted`, 26 px top/bottom. No illustration. |
| **Attention** | Pulse ring `0 → 12px`, `rgba(interactive,.45 → 0)`, `--duration-attention`, at most twice. |

---

## 9. Icons

- **Library:** Lucide. No icon font.
- **Stroke width:** 1.7; `stroke-linecap` and `stroke-linejoin`: `round`.
- **Sizes:** 14 · 16 · 18 (default) · 20 · 22 px. Inline in chips 11–13 px.
- **Colour:** `currentColor`. Subtle icons in `--fg-muted`/`--fg-secondary`, icons that carry meaning (card header, reference, active action) in `--interactive`, status icons in their status colour.
- **Icon chip** (round background `rgba(interactive,.11)`, 28 px): only for the sender avatar, highlighted main actions and entry types in the `@` menu.
- **Logo:** Gentics logomark as a mask in `currentColor` = `--interactive`, aspect ratio 218:256, in the top bar 20 × 24 px.

**Icon mapping**

| Meaning | Icon | Meaning | Icon |
|---|---|---|---|
| Confirm | `check` | Close | `x` |
| Expand | `chevron-down` | Next | `chevron-right` |
| Send | `arrow-up` | Back | `arrow-left` |
| Add | `plus` | Search | `search` |
| Sessions / chat | `messages-square` | `@` reference | `at-sign` |
| Attach file | `paperclip` | Add image | `image-plus` |
| Voice input | `mic` | Stop | `square` |
| Verbatim | `quote` | Release | `rocket` |
| Success | `circle-check` | Error | `circle-alert` |
| Cancelled | `circle-x` | Info | `info` |
| Help | `circle-question-mark` | Checked | `badge-check` |
| Locked / unlocked | `lock` / `lock-open` | View | `eye` |
| Edit | `pencil` | Edit note | `notebook-pen` |
| Delete | `trash` | Undo | `undo-2` |
| Refresh | `refresh-cw` | History | `rotate-ccw-clock` |
| Save | `save` | Settings | `sliders-horizontal` |
| Page / document | `file-text` | Folder | `folder` |
| Image | `image` | Image selection | `images` |
| Upload | `upload` | Link | `link` |
| Open externally | `external-link` | Maximise / minimise | `maximize-2` / `minimize-2` |
| Desktop | `monitor` | Mobile | `smartphone` |
| Open / close sidebar | `panel-left-open` / `panel-left-close` | Dark / light | `moon` / `sun` |
| Tree view | `list-tree` | Table | `rows-3` |
| Checklist | `list-checks` | All done | `check-check` |
| Layers | `layers` | AI / auto-improve | `sparkles` / `wand-sparkles` |
| Bold / italic / list | `bold` / `italic` / `list` | Text | `type` |
| Swap | `arrow-left-right` | Play | `play` |
| Blocked | `ban` | Quick action | `zap` |
| Accessibility | `accessibility` | Flow | `route` |
| Person | `user` | Data source | `database` |

For meanings missing here, the nearest Lucide icon applies.

---

## 10. Motion

- **Curve:** `--easing` for everything that appears or moves.
- **Duration:** state change `--duration-state` · popover/menu `--duration-popover` · message/card `--duration-card` · dashboard entry 340 ms, staggered by 30–40 ms each · preview column slide in/out 420 ms.
- **Patterns:** `rise` (7 px up + fade in) for messages and lists, `pop` (5 px + scale .985) for popovers and cards, `drop` (−8 px) for sheets that drop from the top, and toasts. Drawer: 24 px from the left.
- **Press:** Buttons scale to `--press-scale` when pressed and back on release, `--duration-state` with `--easing`. No bounce.
- **Success:** The checkmark scales from .6 to 1 (`--easing-success`, `--duration-success`). The only bouncing motion.
- **`prefers-reduced-motion: reduce`:** all animations and transitions at practically 0 ms.

---

## 11. Layout patterns

- Only designated zones scroll, never the whole page.
- **Overlays:** drawer left 380 px · dialog max. 720 × 600 px · popover 350–410 px · toast top right, max. 520 px.
- **Customer page in the preview:** has its own styles (including weight 600, gradients). They do **not** apply to the UI.
- Layout of the Workspace UI (shell, columns, chat, dashboard, review, preview stage): `design-workspace.md` §11.

---

## 12. Building blocks (shared component layer)

**Buttons**
- *Primary:* fill `--interactive-fill`, text white, border same as fill; hover `--interactive` (§4.1).
- *Secondary:* `--bg-surface`, border `--border-strong`; hover border `--interactive` + fill `rgba(interactive,.06)`.
- *Ghost:* transparent; hover `rgba(interactive,.10)`.
- *Danger:* text `--error`, border `rgba(error,.30)`; hover `--error-bg` + border `--error`.
- *On dark areas* (hover card, toast): primary = `--bg-solid` with white text; toast action `rgba(255,255,255,.14)`, hover `.26`.
- All: weight 500, `--corner-lg` (small `--corner-md`), icon on the left.

**Input fields:** fill `--bg-surface`, border `--border-field`, `--corner-md`, 32 px high, label above. Select with its own chevron (two 5 px triangles), no native appearance. Textarea resizable vertically.

**Checkbox / radio:** 16–18 px, border 1.5 px `--border-strong` (or `rgba(fg-secondary,.45)`), `--corner-xs`. On: fill `--interactive-fill`/`--interactive`, white checkmark. Radio on: 4 px ring `--interactive`.

**Badge:** `--font-size-overline`, `uppercase`, `--corner-sm`, 2 × 8 px. Default `rgba(interactive,.12)` + `--fg-primary`; status variants see §3.3; “flat” without fill in `--fg-muted`.

**List row:** `--corner-lg`, name 13 px/500 with ellipsis, meta 11 px `--fg-muted`. Hover `--bg-subtle`; current = selected style (§8). The delete button appears on hover/focus, hover `--error-bg`/`--error`.

**Table:** 12 px; header as overline with line `--border-strong`; rows 6 × 8 px with line `--border-subtle`; numbers `tabular-nums` in `--fg-secondary`. Status dot 7 px (ok / warn / offline = `rgba(fg-secondary,.40)`).

**Tabs / segments:** Tab: 12 px, `--corner-md`, active `rgba(interactive,.12)` + border `.28` + 500. Segment switch: track `--bg-subtle`, active segment `--bg-surface` + `--elevation-1`.

**Popover / menu:** `--bg-surface`, border `--border-strong`, `--corner-xl`, `--elevation-pop`. Group headers as overline. Item: `--corner-md`, hover `rgba(interactive,.07)`, keyboard selection `rgba(interactive,.15)` + inner ring `rgba(interactive,.55)`. Header and footer rows `--bg-subtle`.

**Dialog / drawer:** `--bg-surface`, border `--border-strong`; dialog `--corner-3xl` + `--elevation-modal`; drawer without radius, `--elevation-modal` variant. Header with title 14 px/500, footer `--bg-subtle` with a line on top.

**Toast:** `--bg-solid`, white text, `--corner-lg`, `--elevation-toast`, icon `#7FC7EA` (4.90:1 on light `--bg-solid`), optionally one action (e.g. “Undo”). At most 3 at a time; older ones reappear as soon as a newer one is closed.
**Error toast:** fill `--error-bg`, border `rgba(error,.30)` plus a **3 px** left edge in `--error` (like the check row with an error, §3.3), `--corner-lg`, `--elevation-toast`. Icon `circle-alert` and title (500) in `--error`, detail 12 px in `--fg-secondary`. Close in `--error`, hover `rgba(error,.10)`; action like the danger button. Stays until it is closed.

Building blocks that exist only in the Workspace UI (send/microphone, `@` token, chat, plan, preview, success): `design-workspace.md` §12.

---

## 13. Copy (tone)

- Short, active, sentence case (“Review & release”, “Find a session”, “What should happen?”).
- No explanation lines under fields, cards or buttons. Help text only where it is required (page settings).
- Two languages (EN/DE).
- Status says what is (“3 published, 1 sent to review”), not what the system is doing.

---

## 14. Never

- **Never** body text or large text blocks in azure or accent.
- **Never** blue on blue with low contrast (e.g. `--interactive` on `--bg-preview-stage`).
- **Never** weight 600 or 700 in the UI.
- **Never** hide focus without replacing it.
- **Never** information-carrying text lighter than `--fg-muted`.
- **Never** status through colour alone.
- **Never** large tinted areas as the background of work areas; `--bg-subtle` only small, `--bg-preview-stage` only behind the preview.
- **Never** shadows to separate zones; shadows only for floating layers.
- **Never** colours, radii or shadows outside the tokens.
