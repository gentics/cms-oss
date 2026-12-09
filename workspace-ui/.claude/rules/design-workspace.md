---
paths:
  - "apps/workspace-ui/**/*.{tsx,css}"
---

# Workspace UI: layout and building blocks

Extends `design.md` (the shared design system) with what exists only in the Workspace UI. The section numbers follow `design.md`.

---

## 11. Layout patterns

- **Shell:** top bar (48 px, `--bg-surface`, line at the bottom) → work area with fixed heights.
- **Three columns with splitters:** sessions (292 px) · chat (at least 320 px, flexible) · preview (46 %). Below 1180 px: 228 px / 280 px / 42 %. Below 900 px: 200 px / 240 px / 40 %. Columns get narrower but never become an overlay.
- **Preview only when needed:** Until the page is touched, the preview column stays away and the chat has the full width (content max. 760 px, centred).
- **Chat:** messages max. 740 px wide. Agent on the left, own message on the right. The composer floats at the bottom over the history, with a gradient to `--bg-canvas` behind it; the release bar sits directly above it.
- **Dashboard:** one input, nothing else. Anchored at the top (top spacing `min(28vh, 280px)`), max. 660 px wide. The input has **no box**: text on the surface, on focus a soft fill `rgba(interactive,.07)`. Open to-dos from 1360 px as a card at the top right (330 px), below that in the column.
- **Review:** on the left the preview (flexible, on `--bg-preview-stage`), on the right a 400 px panel (340 px below 1180 px) with the checklist and the publish actions at the bottom.
- **Preview stage:** The page lies as a white sheet (`--bg-surface`, border `rgba(fg-primary,.15)`, `--corner-xl`, `--elevation-1`) on `--bg-preview-stage`, 12 px margin. Mobile: 390 px wide, 6 px frame `rgba(fg-primary,.34)`, radius 22 px.

---

## 12. Building blocks

**Send / microphone:** 30 px with `--corner-md`, on the dashboard 34 px with `--corner-lg`. Send: `--interactive-fill`, white arrow icon. Microphone: border `--border-strong`; while listening fill `--interactive` + pulse, next to it wave bars (3 px, `--interactive`) and the time in `tabular-nums`.

**`@` token / reference:** `rgba(interactive,.13)`, border `rgba(interactive,.30)`, `--corner-sm`, 12 px, 500, icon 13 px `--interactive`, max. 270 px with ellipsis. **Verbatim** = the same token with a **dashed** border; verbatim text passage: `rgba(interactive,.14)` + 1 px underline `--interactive`. Verbatim block in messages: `rgba(interactive,.11)`, 2 px left edge `--interactive`, right side `--corner-md`.

**Chat bubbles:** Agent: `--agent-message-bg`, border `--agent-message-border`, `--corner-2xl`, bottom-left corner 5 px. Own: `--bg-solid`, white text, bottom-right corner 5 px; tokens inside `rgba(255,255,255,.20)`. Sender line: overline in `--fg-muted`. Avatar 26 px round.

**Chat card (part):** `--bg-surface`, border `--border-subtle`, `--corner-xl`. Header: `--bg-subtle`, overline in `--fg-primary`, icon `--interactive`, line below. Footer: line on top, caption on the left in `--fg-muted`, actions on the right. Applies to tree view, selection list, properties, image grid, table, plan, checklist.

**Image grid:** 3 columns, 8 px gap, tiles 16:10, `--corner-lg`. Selected: 2 px `--interactive` + round checkmark badge at the top right. Locked: desaturated + lock badge. Upload tile: dashed `--border-strong` on `--bg-subtle`.

**Plan steps:** number 18 px round in `rgba(interactive,.13)`; done `--success-bg`/`--success`; running `--interactive-fill` + pulse. Editing directly in the row (border `--border-strong`, focus like a text field).

**Checklist / guidelines:** One group per guideline (`--border-subtle`, `--corner-xl`) with a header (name 500, status on the right in the status colour). Items with a status icon; unmet items in `--fg-primary`/500 with a fix button on the right; met items collapsible.

**KPI tile:** border `--border-subtle`, `--corner-lg`, value 23 px/500 `tabular-nums`, label 11 px `--fg-muted`.

**Elements in the preview:** hover 1.5 px dashed `rgba(interactive,.55)`, offset 2 px (innermost element only). Selected 2 px `--interactive`. Target of the chat 2 px `--interactive` + halo `6px rgba(interactive,.12)`. Changed: fill `rgba(success,.07)` (buttons: ring `3px rgba(success,.28)`). Error 2 px `--error`. Being edited 2 px `--interactive-fill`. Locked: hover frame in `rgba(warning,.55)`. Running: skeleton over the element. Element label: 10 px, 500, fill `--fg-primary`, text `--bg-surface`, `--corner-xs`, top left. Unaffected parts in focus mode: opacity .24, saturation .3.

**Success after publishing:** mark 72 px, radius 24 px, `--success-bg`/`--success`, ring `8px rgba(success,.06)`; heading `--font-size-2xl`; below it the input for a new session.
