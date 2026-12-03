# Spec: sync clawd-mon between 2 machines

## Goal

User moves or merges progress between 2 machines on request. No sync traffic otherwise.
Transport: Claude Code peer messages between the user's own sessions over Remote Control
(`$.session.send` → other machine's `session.receive`). No server, no files to copy.

## User flow

1. Machine A and machine B: open a session with clawd-mon, turn on Remote Control for it.
2. Machine A only: `/clawd-mon sync` → steps + numbered list of the user's Remote Control sessions
   on other machines. Then `/clawd-mon sync <n|name>` → sends A's save to B (an offer).
3. Machine B, automatically: checks the offer, shows what would change and any conflicts, asks
   B's user to confirm. Sync → B merges and replies with its own save. Cancel → nothing changes,
   A is told.
4. Machine A merges B's reply on its own (A's user started the sync). Both end with the same box.
   Merge is the only mode: same Pokémon keeps its higher level, anything missing on either side
   is added (req 9-11).

## Requirements

### Command and transport

1. `/clawd-mon sync` with no argument: prints the Remote Control steps (CLI: `/remote-control`;
   Desktop: turn on Remote Control for the session) and lists other-machine Remote Control
   sessions (ListAgents via `$.tool.call`), numbered. Sends nothing.
2. `/clawd-mon sync <n|name>`: sends `CLAWDMON-SYNC v1 {"kind":"offer","save":{...}}` with
   `$.session.send({ to })` and waits 10 min for the answer. Save = the save less `pending`,
   `growth`, `lastContext`, `rev` (req 11). Plain JSON: the hook consumes it before the model reads it.
3. `session.receive`: any delivery carrying `CLAWDMON-SYNC v<n> {` (inside the
   `<cross-session-message>` envelope or not) is consumed; the model never reads it.
4. Offer received (no command needed on B):
   - Check: payload valid, same sync version, no other offer being confirmed. A failed check
     toasts why and answers `declined` with the reason.
   - Preview `mergeSaves(local, offer)`: counts (new, take other's higher level, kept) and each
     conflict (same Pokémon, different versions) as "keeps X over Y".
   - Ask B's user (`$.ui.ask`, Sync / Cancel) with that preview. Asked in the background: the
     receive hook returns at once.
   - Sync → merge against the save as it is then, commit, toast, reply
     `{"kind":"reply","save":<B's save before the merge>}` to the sender (the envelope's `from`).
     Cancel or dismissed → `{"kind":"declined"}`, nothing changes.
5. Answer received on A: `reply` within the 10 min wait → merge, commit, toast. `declined` →
   toast. Any answer with no wait open → toast "ignored", nothing changes.
6. No sync code runs (no send, no list, no timer) unless a user ran `/clawd-mon sync <target>`
   or an offer arrived.

### Identity

7. Each entry gets `uid`: random, 12 hex chars, made with the entry. Saves without uids get them
   on load. Local `id` (`a1`, `a2`...) stays local; merged-in entries get fresh local ids.
8. `/clawd-mon release` adds the entry's uid to `released` (new save field). A merge drops any
   entry whose uid is in either side's `released`.

### Merge (pure engine function `mergeSaves(local, remote, dex)`)

9. Matching, in order:
   - Same `uid` → same Pokémon.
   - Else, both hatched and same evolution line (root species) → same Pokémon. Pairs one-to-one
     across machines, highest level with highest level. Eggs never match by line.
   - Unmatched → new, added.
10. Same Pokémon → keep the whole entry with the higher level; tie → higher XP; tie → lower uid.
   A hatched mon beats its egg.
11. Other fields:
    - `dex`, `legendsEarned`, `released`: union.
    - `lifetime`: per-field max. `milestone`: max. `daily`: per-day max.
    - `streaks`: numbers per-field max; `coolDay`/`coolBroken` stay local.
    - `pending`, `growth`, `lastContext`, `rev`: local, not sent.
    - `activeId`: local active entry, or the entry that won its match.
12. Box contents of `merge(A, B)` equal `merge(B, A)`, and merging again changes nothing.

## Acceptance checks

1. Unit: same uid, levels 12 vs 20 → Lv 20 kept, one entry.
2. Unit: Charmander Lv 8 (uid x) vs Charmeleon Lv 20 (uid y) → Charmeleon kept, one entry.
3. Unit: Pidgey only on B → added on A.
4. Unit: 2 eggs, different uids → both kept.
5. Unit: uid in `released` on A → gone from both merges.
6. Unit: `merge(A,B)` box = `merge(B,A)` box (by uid); `merge(merge(A,B),B)` = `merge(A,B)`.
7. Unit: legacy save without uids → each entry gets a uid; save stays valid.
8. Unit: payload encode → decode round-trip; corrupt payload → no change.
9. Band: offer → receiver asks once with counts and conflicts; Sync → merged, reply sent to the
   envelope's `from` with the pre-merge save; Cancel → save unchanged, `declined` sent.
10. Band: reply within the wait → merged on the sender; reply with no wait open → unchanged.
10b. Live: 2 machines, Remote Control on, `/clawd-mon sync <n>` on A only, Sync on B → both
    `/clawd-mon box` lists match; neither transcript shows the sync JSON.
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
2. Size: a 29,783-char delivery arrived whole. No splitting needed. Probe 3: `"`, `<`, `&`, `>`
   arrive raw in the body (no entity escaping), so the JSON parses as sent.
3. Line matching merges two separately raised mons of one line (e.g. 2 Pidgeys, one per machine)
   into one. That is the rule as asked. OK?
