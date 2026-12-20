# Spec: form progression + plate buttons

## Goal

- Every Pokémon keeps changing how it looks after its last evolution, so a single-stage Pokémon grows as visibly as
  one that evolves.
- The plate holds the companion's own controls; the agents column holds agents.

## Requirements

### Forms

1. A final species (no evolution left in this dex) gets extra forms so it ends with 4 looks counting its stages
   (`stage + 1`): single-stage 3 extras, 2-stage 2, 3-stage 1. A legendary (`legendary` in `pokedex.json`) gets
   2 more: 6 looks.
2. Unlock levels. Evolving lines: the final stage's start level (its evolution level: the level-up level, items 30,
   trade 36) + 10, + 20, … Single-stage: 20, 36, 46, then + 10 each. Capped at 100. Uses that nominal level, not
   the level the evolution actually happened at (the compact gate can hold it later). Level never falls, so a form
   is never lost.
3. The band (desktop and terminal) shows the highest form unlocked at the current level, else the species' sprite.
   Name, types, rarity, aura, scene and the dex rows are unchanged; dex rows keep the species' sprite.
4. Picks are made offline and committed (see 11). Rules:
   - 2D only: no Gen VI–IX game sprites, no HOME renders (3D). A shiny picture is never a form of its own.
   - Single-stage: random styles, one per style, sorted least → most cool (Gen I–II pixel, Gen III pixel, Dream
     World, animated / Gen I–II artwork, official artwork; alternate forms such as Mega rank coolest).
     Lapras is pinned: Gen I Red/Blue artwork → Gen III Emerald → Gen III FireRed/LeafGreen.
   - Evolving lines: the stages' own pixel style (Gen IV Diamond/Pearl, Platinum, HeartGold/SoulSilver), static,
     in a pose different from the species' sprite and from each other (silhouette IoU < 0.75). Next best fit when
     short: Gen III → Gen II → Gen I → Dream World → official artwork.
   - Skipped: pixel sprites cropped by their original game box (Gen I–II 56 px, III 64, IV 80); white-background
     originals; animated sources over 90 KB.
   - Shiny-safe first: pictures that have an official shiny of the same picture are picked before those that do not.
   - Deterministic: every random choice is seeded by the species name.
5. Shiny owners see the form's own official shiny. A form with none (Dream World, Gen I, Gen I–II artwork) shows the
   modern official-artwork shiny instead (swap). A missing shiny file → the form's normal sprite, never an empty band.
6. Files: `assets/sprites/<id>-f<n>.png` and `assets/sprites/<id>-f<n>-shiny.png`, n from 1 in unlock order. A
   shiny identical to one already shipped for the species reuses that file. Every file is a 96×96 transparent PNG
   (`CANVAS_PX`): artwork and Dream World scaled down to fit, Gen II–IV padded, pixel art never scaled up.
   Animated sources ship as their first frame (the band draws PNG only).
7. `data/forms.json`: `{ "<id>": [{ "level": 46, "sprite": "6-f1", "shiny": "6-f1-shiny" }, …] }`, in unlock order.
   Missing or unreadable → no forms anywhere, species sprites as before.
8. Crop boxes for every form file in `data/sprite-bounds.json` (`node tools/sprite-bounds.mjs`).
9. Size: every form file ≤ 90 KB, so the band's SVG stays under 131,072 characters with every layer on.
   All form files together add ≤ 5 MB to the plugin.
10. Candidates not picked stay out of the repo (kept locally, ignored).
11. The picker lives outside the repo (the sprite survey, `pokemon-sprite-poses/work/`): it reads PokéAPI sprites
    and writes `data/forms.json` and the form files here. Re-run it to re-pick.

### Plate buttons

12. `New egg (n/15)` (with `· Box n`), `!hint` and `dex` move from the agents column's header to a row in the name
    plate, under the XP bar and its numbers. `×` stays in the agents header. Desktop and terminal.

## Acceptance checks

- Unit tests for 1-3, 5, 7, 12.
- Data checks (`node tools/check-forms.mjs`): every final species has the count from 1; levels rise and are
  ≤ 100; every file named in `forms.json` exists, is 96×96, ≤ 90 KB and has a crop box; nothing else named
  `*-f<n>*` ships.
- `claude plugin test .`, `claude plugin validate .`, `tsc` with no new errors.
- `tools/preview.mjs` page looked at in light and dark, with forms and the moved buttons.

## Out of scope

- Forms for species that can still evolve. Choosing or turning off forms. Animation of animated sources. 3D sprites.
  Porting the picker into the repo.

## Open questions

None.
