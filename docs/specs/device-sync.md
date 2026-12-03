# Spec: sync clawd-mon between 2 machines

## Goal

User moves or merges progress between 2 machines on request. No sync traffic otherwise.
Transport: Claude Code peer messages between the user's own sessions over Remote Control
(`$.session.send` → other machine's `session.receive`). No server, no files to copy.

## User flow

1. Machine A and machine B: open a session with clawd-mon, turn on Remote Control for it.
2. Both: `/clawd-mon sync` → plugin prints the steps, arms sync for 10 min, lists the user's
   Remote Control sessions on other machines, numbered.
3. Both: `/clawd-mon sync <n>` → sends this save to session n.
4. Each side merges what it receives and toasts a summary (`+2 new, 1 kept higher level`).
   Both end with the same box.

## Requirements

### Command and transport

1. `/clawd-mon sync` with no argument: prints the Remote Control steps (CLI: `/remote-control`;
   Desktop: turn on Remote Control for the session), arms sync for 10 min, lists other-machine
   Remote Control sessions (from the ListAgents tool via `$.tool.call`).
2. `/clawd-mon sync <n|name>`: arms if not armed, sends `CLAWDMON-SYNC v1 <JSON>` with
   `$.session.send({ to })`. JSON = the save less `pending`, `growth`, `lastContext`, `rev` (req 10).
   Plain JSON: the hook consumes it before the model reads it, so no encoding is needed.
3. `session.receive`, origin `peer`, text starts with `CLAWDMON-SYNC`: always consumed (the model
   never reads it). Armed → merge, commit, toast summary, disarm after both send and receive are
   done. Not armed → toast `Sync offer ignored: run /clawd-mon sync to accept`, nothing changes.
4. Payload validated through `sanitizeSave`; a bad or wrong-version payload changes nothing and
   toasts why.
5. No sync code runs (no send, no list, no timer) unless the user ran `/clawd-mon sync`.

### Identity

6. Each entry gets `uid`: random, 12 hex chars, made with the entry. Saves without uids get them
   on load. Local `id` (`a1`, `a2`...) stays local; merged-in entries get fresh local ids.
7. `/clawd-mon release` adds the entry's uid to `released` (new save field). A merge drops any
   entry whose uid is in either side's `released`.

### Merge (pure engine function `mergeSaves(local, remote, dex)`)

8. Matching, in order:
   - Same `uid` → same Pokémon.
   - Else, both hatched and same evolution line (root species) → same Pokémon. Pairs one-to-one
     across machines, highest level with highest level. Eggs never match by line.
   - Unmatched → new, added.
9. Same Pokémon → keep the whole entry with the higher level; tie → higher XP; tie → lower uid.
   A hatched mon beats its egg.
10. Other fields:
    - `dex`, `legendsEarned`, `released`: union.
    - `lifetime`: per-field max. `milestone`: max. `daily`: per-day max.
    - `streaks`: numbers per-field max; `coolDay`/`coolBroken` stay local.
    - `pending`, `growth`, `lastContext`, `rev`: local, not sent.
    - `activeId`: local active entry, or the entry that won its match.
11. Box contents of `merge(A, B)` equal `merge(B, A)`, and merging again changes nothing.

## Acceptance checks

1. Unit: same uid, levels 12 vs 20 → Lv 20 kept, one entry.
2. Unit: Charmander Lv 8 (uid x) vs Charmeleon Lv 20 (uid y) → Charmeleon kept, one entry.
3. Unit: Pidgey only on B → added on A.
4. Unit: 2 eggs, different uids → both kept.
5. Unit: uid in `released` on A → gone from both merges.
6. Unit: `merge(A,B)` box = `merge(B,A)` box (by uid); `merge(merge(A,B),B)` = `merge(A,B)`.
7. Unit: legacy save without uids → each entry gets a uid; save stays valid.
8. Unit: payload encode → decode round-trip; corrupt payload → no change.
9. Unit: unarmed receive → save unchanged.
10. Live: 2 machines, Remote Control on, `/clawd-mon sync <n>` on both → both bands show the
    same box; the model's transcript shows no sync payload.
11. Tests and `tsc --noEmit` pass (3 existing errors in `register.tsx` today, no new ones).

## Out of scope

- Automatic or background sync, more than 2 machines at once (pairwise works), cloud storage.
- Syncing `pending` XP (stays on the machine that earned it).
- Settings (`xpRate`, percents) and hidden/shown state.

## Open questions

1. Spike (2026-12-03, snowflake): a peer message to a Remote Control session on another machine
   reaches its `session.receive` hook, origin `{ kind: 'peer' }`, and is consumed. `e.text` carries
   the `<cross-session-message ...>` envelope, so the receiver finds the marker inside it
   (`isSyncMessage` / `decodeSync`). Still unverified live: ListAgents through `$.tool.call` from a
   plugin. Fallback if listing fails: `/clawd-mon sync <name>` with the name ListAgents shows.
2. Size: a 29,783-char delivery arrived whole. No splitting needed. Open: whether the envelope
   escapes `"`, `<`, `&` in the body (probe 3 pending).
3. Line matching merges two separately raised mons of one line (e.g. 2 Pidgeys, one per machine)
   into one. That is the rule as asked. OK?
