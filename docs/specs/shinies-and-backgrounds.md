# Spec: shinies + type backgrounds

## Goal

- A rare shiny hatch to look forward to, in the official shiny colours.
- The sprite stands in a small scene that fits its type and the time of day.

## Requirements

### Shinies

1. A hatch is shiny with chance 1 in 20 (`SHINY_ODDS`), legendaries included. Rolled when the egg hatches, so an
   unhatched egg holds nothing to peek at.
2. Stored as `shiny` on the box entry. Kept through evolution. Missing in an older save = not shiny.
3. Sync: when two entries are the same Pokémon, the merged one is shiny if either was.
4. Sprite: the normal PNG with its palette replaced from `data/shiny.json` (16 colours per species). A species whose
   shiny has different pixels ships as `assets/sprites/<id>-shiny.png` (Arcanine). Desktop and terminal.
5. Missing or unreadable shiny data → the normal sprite, never an empty band.
6. Desktop: a ring of five gold stars appears every 4 s. Reduced motion: stars stay still.
7. `✨` after the level in the band title, `box` and `status`. Hatch toast starts with `✨ Shiny!`.
8. Dex header ends in `✨ n` (shinies in the box) once there is one.
9. `tools/shiny-palettes.mjs <folder>` rebuilds the data from a folder of PokeAPI shiny PNGs.

### Backgrounds

10. Eight scenes cover all types, picked by the first type: Meadow (grass, bug, normal, fairy, flying), Sea (water),
    Volcano (fire), Cave (rock, ground, fighting, steel), Storm (electric), Swamp (poison, ghost), Snow (ice),
    Cosmos (psychic, dragon).
11. Shown from Lv 15. Level never falls, so a scene is never lost (the aura tier resets on evolution, so it is not
    used). `status` says when it unlocks.
12. Drawn in code inside the sprite's SVG, behind the glow, rounded corners. No image files. Static.
13. Local clock: dawn/dusk 05-07 and 17-20, night 20-05, day otherwise. Meadow and Sea change sky; the rest look the
    same all day.
14. Desktop only. Eggs and dex rows: no scene.
15. The sprite's size, and the SVG's 131,072 character limit, hold with every layer on.

## Acceptance checks

- Unit tests for 1-8, 10, 11, 13-15.
- Every species: recoloured PNG has the same pixels as the official shiny (checked by the tool).
  Exceptions: Gastly, Koffing, Chansey and Scyther are at most 31 pixels off; Arcanine has its own picture.
- `claude plugin test .`, `claude plugin validate .`, `tsc` with no new errors.
- `tools/preview.mjs` page looked at in light and dark.

## Out of scope

- Switching scenes off or picking one. Shiny odds as a setting. Evolution and hatch cutscene.

## Open questions

None.
