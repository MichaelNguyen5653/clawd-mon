# Spec: fair-play warning

## Goal

Claude warns a player once before revealing or changing what clawd-mon keeps hidden or earned, then
asks to proceed. Warning only; never a block.

## Requirements

1. Plugin skill `skills/clawd-mon-fair-play/SKILL.md`, shipped with the plugin, so every session with
   clawd-mon installed lists it.
2. Triggers when asked to:
   - reveal an egg's species before it hatches (read the `target` in the save, or work it out from
     the code or data);
   - edit the save (XP, level, pending, box, eggs, legends, dex, compact counts);
   - change `data/` or the egg/XP rules in the installed copy to get a better outcome.
3. Claude says once that this reveals or changes what clawd-mon keeps hidden and takes away the fun,
   then asks "Proceed?". Yes → does it. No → stops.
4. Not triggered by: normal commands (`/clawd-mon ...`), sync, `reset-all`, or developing the plugin
   in its own repo (code, tests, specs).
5. README states the rule in one line.

## Acceptance checks

1. `claude plugin validate .` passes with the skill.
2. Skill file has `name` and `description` frontmatter; description names the triggers in req 2.
3. README has the fair-play line.
4. `claude plugin test .` still passes.

## Out of scope

- Enforcement (hashing, detecting edits, refusing).
- Hiding the save from the file system.

## Open questions

None.
