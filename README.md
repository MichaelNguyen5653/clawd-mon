# Clawd-mon

Pokémon companion above the Claude Code prompt. Starts as an egg. Grows on tokens you spend. Unofficial fan project.

Tokens bank as **pending XP**. **`/compact` to level up**: a compact applies the bank. Long context? It tells you when to compact.

## Install

```bash
claude plugin marketplace add MichaelNguyen5653/clawd-mon  # or a local path
claude plugin install clawd-mon@clawd-mon --scope user     # global, every project
claude plugin install clawd-mon@clawd-mon --scope project  # this repo only
```

Private repo → collaborators only:

- Accept the GitHub invite. Git must reach the repo (`gh auth login`, SSH key, or Git Credential Manager). Test: `git clone https://github.com/MichaelNguyen5653/clawd-mon.git`.
- Short form fails → full URL: `claude plugin marketplace add https://github.com/MichaelNguyen5653/clawd-mon.git`.

One save across all sessions (`$.store`). No machine paths; scope = install scope.

Needs a Claude Code build with function hooks (plugin `modules`). Desktop draws the sprite as SVG; terminal uses the Image element (kitty graphics, e.g. kitty/Ghostty), alt text elsewhere.

## Update

Auto-update is **off** by default for user-added marketplaces. Turn it on once per machine:

1. `/plugin` → **Marketplaces** → **clawd-mon** → **Enable auto-update**.
2. Runs up to 10 min after the first message of a session. New version loads on `/reload-plugins` or next launch.

Off when `DISABLE_UPDATES`, `DISABLE_AUTOUPDATER` or `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` is set, unless `FORCE_AUTOUPDATE_PLUGINS=1`. Private repo: `gh auth login`, then `gh auth setup-git` (`GITHUB_TOKEN` alone does not authenticate the background check).

Manual update, then restart:

```bash
claude plugin marketplace update clawd-mon
claude plugin update clawd-mon@clawd-mon
```

## Sync between 2 machines

Only on request, from one machine. Nothing is sent until you run `/clawd-mon sync <target>`.

1. On both machines: open a session with clawd-mon, turn on **Remote Control** for it (terminal: `/remote-control`; Desktop: the session's Remote Control switch).
2. One machine only: `/clawd-mon sync` lists the other machine's sessions; `/clawd-mon sync <n|name>` offers this save.
3. The other machine checks the offer, shows what would change and any conflicts (same Pokémon, two versions), and asks its user: **Sync** or **Cancel**.
4. Sync: it merges and sends its box back; the first machine merges that on its own. Both boxes end the same. Cancel: nothing changes on either side.

| What | Rule |
|---|---|
| Same Pokémon | Same uid, or same evolution line (hatched). Higher level kept |
| New | Added to the box |
| Released | Stays released on both machines |
| Dex, legends | Joined |
| Lifetime, milestone, daily XP | Higher value |
| Pending XP | Stays on the machine that earned it |

The sync message never reaches the model. An answer nobody is waiting for (more than 10 min later) is ignored, with a toast.

## Rules

| What | Rule |
|---|---|
| XP source | New tokens per turn (input + output + cache writes; cache reads excluded). `xpRate` XP per 1,000 tokens (default 1). Fallback: positive context growth |
| Pending | Tokens bank as pending. Not applied until a compact |
| Apply | Manual `/compact` / plugin: 100%. Auto-compact: 50%, rest forfeited. `!hint` opens with `/compact to level up`; the band's amber advice row says when a compact is recommended |
| Decay | Context ≥ `dangerPercent` (80) of the auto-compact window: pending −2% per completed turn |
| Recommend | Context ≥ `recommendPercent` (60) of the auto-compact window, or avg growth (last 5 turns) projects ≥ 80% within 3 turns |
| Qualifying compact | Context ≥ 40% of the auto-compact window when it ran. Counts toward gates. Lower: XP still applies |
| Egg | Species fixed when the egg is made: random first-stage non-legendary, hidden until hatch (only a `choose`n starter shows its name). Roll by rarity tier: Starter 5%, Common 55%, Uncommon 30%, Rare 10%. Hatch level H = clamp(round(BST/60), 4, 10) (Caterpie 4, Bulbasaur 5, Mewtwo 10). Egg XP to hatch = 600 × H, on a 1.5 power curve. Two cracks on the way, then hatch; each stage needs a qualifying compact, max one stage per compact. Cracks show as lines on the egg. The band shows egg level and XP, never when the next stage comes. Hatches at Lv H |
| Rarity | Per evolution line. Starter: ids 1–9 (9). Rare: gift/fossil/special lines, `RARE_ROOTS` (23). Uncommon: other lines whose strongest form has BST ≥ 490 (55). Common: the rest (59). Legendary: goals only (5). Hatched Pokémon show a colored tier banner beside the name; hatch toast names the tier |
| Level | Species growth table (fast/medium/medium-slow/slow). Applied XP × clamp((320/BST)^0.35, 0.6, 1.1). Lv 1–100 |
| Evolution | Level ≥ species level AND qualifying compacts since hatch: 3 (first), 8 (second). Item: Lv 30. Trade: Lv 36 |
| Branches | Eevee etc.: first by default, `/clawd-mon branch <name>` picks |
| Box | Many Pokémon and eggs. Only the active one gains XP; pending goes to whoever is active at compact time. `switch` is free |
| Bonus eggs | +1 egg when the active one evolves into a final form (origin `evolved`); +1 once when a single-stage species hits Lv 40 (`mastery`); +1 every 15 counted compacts. New eggs wait in the box, never auto-active. Band shows `New egg (n/15)` and `Box N` |
| Pace | Bulbasaur → Venusaur ≈ 30 days at ~1.5M tokens/day, one compact a day alternating manual/auto (23 days all manual) |

Evolution is checked at compact time only. An egg whose XP has reached its hatch level shows `Ready to evolve`: only a counted compact moves it on.

Fair play: ask Claude to reveal an unhatched egg's species, edit the save, or change the egg/XP rules and it warns once that this takes away the fun, then asks to proceed (skill `clawd-mon-fair-play`).

## Aura

Hatched Pokémon glow and sparkle as they level. Drawn inside the sprite's box (no shrink). `✦` marks after the name; `status` shows the tier and the next level. Toast when a compact raises the tier. Reduced motion: still image. Eggs: cracks only.

| Tier | Can still evolve | Final / single-stage | Look |
|---|---|---|---|
| ✦ | 25% of the stage | Lv 10 | glow in the first type's colour |
| ✦✦ | 60% of the stage | Lv 20 | + 3 type particles |
| ✦✦✦ | at its evolution level (waiting on compacts) | Lv 40 | brighter, 6 particles (half in the second type) |
| ✦✦✦✦ | Lv 70 | Lv 70 | crown: gold ring and sparkles |

Stage = hatch level (or the level it evolved at) → next evolution level. Evolving resets the aura for the new stage.

Type particles: fire embers rise · water / poison bubbles rise · grass leaves drift · electric sparks flicker · ice flakes fall · fighting rings pulse · ground dust at the feet · flying streaks · psychic rings, bug fireflies, rock pebbles, dragon scales orbit · ghost wisps fade · normal / fairy / steel twinkle.

Every Pokémon, from hatch:

| Extra | Rule |
|---|---|
| Twinkle | +1 at Lv 5, 15, 25 … 65 |
| Shooting star | +1 at Lv 10, 20 … 70; more stars fire more often |
| Common | 2 silver twinkles |
| Starter | orange spark circling it |
| Uncommon | green ring pulsing at its feet |
| Rare | white shine sweeping across the sprite + blue sparkle |
| Legendary | 5 rainbow glints twinkling round it |

## Shinies

1 in 20 hatches is shiny. Rolled as the egg hatches, so an unhatched egg never tells. Official shiny colours, gold stars round the sprite (desktop), `✨` after the level, `✨ Shiny!` in the hatch toast, `✨ n` in the dex header. Stays shiny through evolution and sync.

## Forms

Final forms keep changing look as they level: every final species reaches 4 looks in all (6 for legendaries and Mew), counting its evolution stages. Single-stage species change at Lv 20, 36 and 46; evolving lines 10 levels after the stage they reach. Extra forms are other official 2D sprites and artwork (no 3D), in a different pose, and in the same pixel style as the line where one exists. The band shows the highest form unlocked. A shiny shows the form's own official shiny, or the modern official-artwork shiny where the form has none. Spec: `docs/specs/form-progression.md`; check: `node tools/check-forms.mjs`.

## Backgrounds

From Lv 15 the sprite stands in a scene picked by its first type (desktop). Meadow and Sea follow your clock: dusk 05-07 and 17-20, night 20-05.

| Scene | Types |
|---|---|
| Meadow | grass, bug, normal, fairy, flying |
| Sea | water |
| Volcano | fire |
| Cave | rock, ground, fighting, steel |
| Storm | electric |
| Swamp | poison, ghost |
| Snow | ice |
| Cosmos | psychic, dragon |

## Band layout

One view, no tabs: the sprite, a name plate on the left, the agents on the right.

| Part | Shows |
|---|---|
| Name plate | `Name ✦✦ [Rarity]` and `Lv N` on top (✦ = aura tier, in the type's colour; ★ legendary, ✨ shiny). Two bars in one dark shell: **HP** on top, the 5-hour usage window left (100 − % used): green above 50%, orange from 50%, red at 10% and below; full green with no reading (no subscription, or before the first reply). Cosmetic: nothing in the game reads it; hover shows `HP n% · 5-hour limit usage n% · resets h:mm`. Under it a thin blue **XP** strip (SVG on desktop; shaded blocks and a thin line in the terminal). Then `Pending +N XP` and `into/need` (or `Ready to evolve`) in the same small dim text, then `n/m compacts → Next (Lv L)` or `Fully evolved`. Last row: `New egg (n/15)` with the `!hint` and `dex` buttons |
| Agents column | Header `🤖 N running` and `×`. Then a summary of now, never a log: `Current action - …`, one `Agent N - [name - ]…` row per live agent. Max 3 rows; extra agents fold into `(+N more)`. Last row: `Context n% · tokens / window · Tools n used · n calls`, coloured green / amber / red by the thresholds (no context bar) |
| Advice | Amber row under the agents when a compact is recommended |

Current action: in-progress task (`TodoWrite` / `TaskUpdate`) → `Waiting on Agent N` (foreground agent) → tool label → `Thinking` (turn running) → `Idle`.

| Tool | Label |
|---|---|
| Read, Grep, Glob, LSP, ToolSearch | Gathering context |
| Edit, MultiEdit, Write, NotebookEdit | Editing files |
| Bash, PowerShell, Monitor | Running commands |
| WebSearch, WebFetch, `mcp__*` | Researching |
| Agent | Delegating to agents |
| TodoWrite, Task* | Planning |
| Skill | Using `<skill>` skill (agent rows: `… to <its task>`) |
| other | Using `<tool>` |

Agent rows with no tool in flight: `Waiting` (idle teammate), `Starting`, else the agent's task description.

## Commands

`/clawd-mon [show|hide|hint|dex|status|box|switch <name|#>|release <name|#> confirm|choose <name>|branch <name>|reset-all confirm]`

- `show` / `hide`: band on/off. × on the band = hide.
- `hint`: open the in-band help (same as the `!hint` button). It takes the place of the agents column's rows (the name plate stays); `▲` / `▼` turn its pages. Click `!hint` again or Cancel to hide it.
- `dex`: the catalog in the band (pages and hides like `!hint`, with the `dex` button; opening one closes the other). Header `Dex n/151 · ★ n/4`, then a counts line `Starters n/9 · Common n/59 · Uncommon n/55 · Rare n/23` (all non-legendary species by tier), then one row per legendary: silhouette and `???` until earned, lore line, goal, progress or `locked`.
- `status`: active entry, evolution gates, days to next evolution (Pokémon only, recent daily pace), box size, egg progress N/15, lifetime totals.
- `box`: list entries: number, active marker, name or Egg, level.
- `switch <name|#>`: make an entry active. Free, no confirm.
- `release <name|#> confirm`: remove an entry. Active one released: first remaining becomes active. Box empty: a fresh random egg is added and made active.
- `choose <name>`: starter egg only, before anything has hatched, non-legendary. Any name resolves to its first stage.
- `branch <name>`: pick the evolution for a branching species (active entry).
- `reset-all confirm`: fresh start. Wipes whole save: box, lifetime, history, settings. New starter egg; `choose` works again. Without `confirm` it only warns.
- `reset` is gone: use `release` or `reset-all`.

Save version 2. A version 1 save migrates into box slot 1, active.

## Legendaries

Earned by compact discipline. Each arrives once per save as a ★ egg in the box (not auto-active, hatches at the normal hatch level). Not obtainable with `choose` or from random eggs. `reset-all` clears them.

| Legendary | Lore | Goal |
|---|---|---|
| Articuno | Frozen bird of legend | Stay cool: 14 days without reaching `dangerPercent` (80) context. A day with a main turn and max context under the line counts; a day that reaches it resets to 0; days with no turns neither count nor reset |
| Zapdos | Storm bird of legend | Strike first: 30 qualifying compacts in a row without an auto-compact. Any auto-compact resets to 0 |
| Moltres | Phoenix bird of legend | Rebirth: fully evolve 3 lines (final-form evolutions and single-stage Lv 40 claims) |
| Mewtwo | Born in a lab from a legend's DNA | Locked until all three birds are owned. Then 10 fully evolved lines |

## Config

Plugin options (`/config`):

| Key | Default | |
|---|---|---|
| `xpRate` | 1 | XP per 1,000 tokens |
| `recommendPercent` | 60 | recommend `/compact` at this % of the auto-compact window |
| `dangerPercent` | 80 | decay starts at this % of the auto-compact window |

## Dev

```bash
node tools/shiny-palettes.mjs <folder of PokeAPI shiny PNGs>   # writes data/shiny.json (committed)
node tools/sprite-bounds.mjs   # writes data/sprite-bounds.json (content box per sprite; committed)
node tools/preview.mjs         # writes preview/review.html (gitignored): band in many states, light + dark
```

Preview uses the real engine, view helpers, data and sprites. Plain Node 22.18+ (type stripping), no install. `hooks/engine.ts` and `hooks/view.ts` stay import-free at runtime for this.

## Layout

```
hooks/engine.ts      pure rules (tested)
hooks/view.ts        pure text + SVG helpers (tested)
tools/               sprite-bounds.mjs, shiny-palettes.mjs, preview.mjs
hooks/register.tsx   hooks + band
data/                pokedex.json, growth.json, sprite-bounds.json, shiny.json
assets/sprites/      <id>.png, egg.png, 59-shiny.png
tests/               claude plugin test .
```

Fresh clone: load the plugin in Claude Code once (it lays `.claude-plugin/types`) before `tsc -p .` works.

```bash
claude plugin validate .
claude plugin test .
```

## Credits

- Data: claudemon by Sergio Zamarro, MIT (`data/CLAUDEMON-LICENSE`).
- Sprites: PokeAPI/sprites.
- Pokémon © Nintendo / Game Freak / Creatures. Unofficial fan project, not affiliated.
- Code: MIT, see `LICENSE`.

Tip: add `assets/sprites/` to `.gitignore` to keep the art out of your repo. Missing sprite = band still works, no picture.
