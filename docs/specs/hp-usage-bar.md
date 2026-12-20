# Spec: HP bar (5-hour usage) + thin XP bar

## Goal

- The plate reads like a status screen: a big **HP** bar that drains as the 5-hour usage window fills, and the
  XP bar shrunk to a thin blue strip directly under it.
- HP is cosmetic: it changes nothing in the game (no XP, gates, decay or recommendations read it).

## Requirements

### HP bar (replaces the current XP bar's place, name and look)

1. Source: the `five_hour` entry of the session's rate-limit windows (`SessionRateLimit`: `kind`, `percentUsed`
   0–100, `resetsAt`). Read at `session.start` from `$.session.usage().rateLimits` and kept fresh by the
   `session.measure` hook (`e.rateLimits`, which fires when a window moves a whole point).
2. HP = `100 − percentUsed`, clamped 0–100. Fill fraction = HP / 100.
3. Colour by HP left:
   - **green** `#4CAF50` (`GREEN`) when HP > 50
   - **orange** `#E0A030` (`AMBER`) when 10 < HP ≤ 50
   - **red** `#E5534B` (`RED`) when HP ≤ 10
4. No reading (API key / no subscription, or before the first response): full green bar, same as a fresh window.
   The bar's alt text says `5-hour limit usage: no reading`.
5. No HP numbers on the plate. Hovering the bar (desktop) reveals a small dark card under it, the surface's own
   Box `hover` reveal (an SVG `<title>` never shows in the app's image mode), and alt text: `HP 62% · 5-hour limit usage 38% · resets 3:40 PM` (reset time in the
   machine's local time, left out when `resetsAt` is absent).
6. Label `HP` in the bar's tag (where `XP` sits today), amber, same weight.

### XP bar (moves under HP, thinner)

7. Same fraction as today (`p.fraction`: XP into the level / XP needed). Blue `#2D7DD2` at every fill, never
   changes colour.
8. Sits directly under the HP track, inside the same dark shell, about a third of the HP track's height. Small
   `XP` label in the tag column under `HP`.
9. Rows under the bars: `Pending +N XP` · `into/need`, then the milestone row with `!hint` / `dex`, then the
   evolve line. The `into/need` numbers (and `Ready to evolve`) drop bold and take the pending text's style (dim,
   same size), desktop and terminal; desktop keeps tabular digits.

### Desktop (Svg)

10. One SVG, `hpXpBarSvg(hp, xp)` in `view.ts`, replaces `xpBarSvg`: 234 × 22 px. Dark rounded shell
    (`XP_SHELL`, renamed `BAR_SHELL`); tag column 30 px; HP track 10 px tall; 2 px gap; XP track 4 px tall; both
    tracks share the same left/right edges. `hp` undefined → full green.
11. Hosts without `Svg` (mobile Box fallback): HP row = `barRow(hp, hpColor)` height 1; XP row = same Box bar at
    height 0.3 in blue, directly under it.

### Terminal

12. Two rows in the name plate (32 cells), replacing the one XP row:
    - ` HP ` amber on the shell, then 24 shaded blocks (`textBar`) in the HP colour, then one shell cell.
    - ` xp ` dim (4 cells, so both tracks start in the same column), then 24 cells of thin line: `━` blue for the fill, `─` dim for the rest. (A terminal cell cannot
      be shorter; the thin glyph is how it reads as smaller.)

### State

13. `ClawdMonUsage` (types/index.d.ts) gains `fiveHour?: { percentUsed: number; resetsAt?: string }`. Absent = no
    reading. Older stored values without it read as "no reading". Nothing written to `$.store`.

### Release

14. Version 0.10.0 → **0.11.0**. README "Band layout" row for the name plate updated (HP bar + thin XP bar, colour
    thresholds, cosmetic note).

## Acceptance checks

- `hpColor(100)`/`(51)` green, `(50)`/`(11)` orange, `(10)`/`(0)` red.
- `hpXpBarSvg(62, 0.5)`: HP fill 62% of the track in green, XP fill 50% in blue; `hpXpBarSvg(undefined, 0)`: full
  green HP, no XP fill rect.
- Band test: `session.measure` with `rateLimits: [{ kind: 'five_hour', percentUsed: 92 }]` → the plate's HP is red
  (8%); with `rateLimits: []` → full green; with `percentUsed: 60` → orange. Desktop Svg and terminal rows both.
- Terminal plate: an `HP` row and an `xp` row, each fitting 32 cells.
- No engine function reads `fiveHour` (grep in `engine.ts` empty).
- `claude plugin test .` all pass; `claude plugin validate .` passes; `tools/preview.mjs` shows green / orange /
  red / no-reading cards in light and dark.

## Out of scope

- The `seven_day` window, gateway `spend_limit`, toasts or warnings at low HP.
- Any game effect from HP (fainting, XP penalties).
- HP numbers on the plate.

## Open questions (defaults chosen; change before build if wanted)

1. No reading → full green (default) vs. an empty grey track.
2. Labels inside the dark shell (default, matches today's tag and works on both themes) vs. outside it as in the
   sketch.
3. Blue `#2D7DD2` (default, close to the sketch).

## Plan

Branch `feat/hp-usage-bar` (worktree `clawd-mon/repo-hp`, from `main` 7f14f7b). Test first at each step.

1. **View helpers** (`hooks/view.ts`, `tests/view.test.ts`)
   - Add `XP_BLUE`, `hpLeft(fiveHour)`, `hpColor(hp)`, `hpAlt(fiveHour, now)`, `thinBar(fraction, width)`.
   - Replace `xpBarSvg` with `hpXpBarSvg(hp, xp)`; rename `XP_SHELL` → `BAR_SHELL`, `XP_BAR_*` → `BAR_*`.
   - Tests: thresholds at 51/50/11/10, clamping, fill widths, no-reading SVG, alt text with/without `resetsAt`.
2. **State** (`types/index.d.ts`, `hooks/register.tsx`)
   - `ClawdMonUsage.fiveHour?`; `reading(context, rateLimits)` picks `kind === 'five_hour'`.
   - Fill at `session.start` and in `session.measure`. Keep the last reading when a measure carries none for that
     window (don't flash back to full on a reading gap).
3. **Band** (`hooks/register.tsx`, `tests/band.test.ts`)
   - Desktop: swap the `xp-bar` Svg for `hpXpBarSvg`; Box fallback gets two rows.
   - Terminal: HP row + thin xp row in the plate.
   - Tests: red / orange / green / no-reading, desktop and terminal; plate width ≤ 32 cells.
4. **Preview** (`tools/preview.mjs`): same bar in `desktopBand` / `terminalBand`; new cards at HP 100 (no reading),
   62, 40, 8.
5. **Docs + version**: README band row, `plugin.json` 0.11.0, header comment in `register.tsx`.
6. **Check**: `claude plugin test .`, `claude plugin validate .`, `node tools/preview.mjs` visual check light/dark;
   then sync to this session's dev-mod for a live look before commit.
