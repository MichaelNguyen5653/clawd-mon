# Spec: auto-compact window rewards + fast startup

## Goal

- Rewards follow the user's auto-compact window (`/autocompact`, `autoCompactWindow`,
  `--autocompact`, `CLAUDE_CODE_AUTO_COMPACT_WINDOW`), not the model's full window.
- clawd-mon adds almost nothing to session start and runs no background polling.

## Problem

- Every percent the plugin uses comes from `$.session.usage().context.percent`: tokens over the
  model's full window (1M on Opus 5.5).
- Auto-compact runs near window − ~33K (400K → ~367K, 500K → ~467K).
- Default `auto` on 1M models = 400K → compaction at ~37%. Qualify line is 40% → no compact ever
  qualifies → no cracks, hatches, evolutions or milestone eggs.
- 500K window → compaction at ~47%. Qualifies, but recommend (60%) and danger (80%) are never
  reached: band never recommends `/compact`, decay never runs, Articuno streak is free.
- XP banking is already per token. Unchanged.

## Requirements

1. Effective window = `context.breakdown.rawMaxTokens` from `$.session.usage({ breakdown: 'summary' })`.
   No breakdown (no session bound, call throws, value ≤ 0) → fall back to `context.window`.
2. Context percent = `round(tokens / effectiveWindow × 100)`, as a pure engine function.
3. That percent drives: qualifying compact (40), recommend (60), decay (80), growth projection,
   Articuno streak, and the `/compact` reading kept by `settleCompact`.
4. Band shows percent and window against the effective window (e.g. `Context 46% · 230k / 500k`)
   and colours the bar by it.
5. Effective window is read at session start (in the background, see 9), after each compact, and
   after `/autocompact` runs; cached in the usage atom between reads. Not read every turn.
6. A compact's qualify percent uses the window cached before that compact ran.
7. XP per token, `AUTO_SHARE`, gate counts (3, 8, 15) and config defaults unchanged.
8. README rules and config tables say "% of the auto-compact window".

### Startup (measured 2026-12-03: clawd-mon hook 2,063 ms on a resumed session, `save.load` 1,576 ms)

9. `session.start` awaits only `next(e)` and `$.command.register`. Save load, usage + window read,
   `tool.list`, `agent.list` and `config.list` run after it returns, unawaited, errors swallowed
   as today.
10. Session start reads the save from the store once (today: 4-5 `store.get`). The legacy
    migration check (`ensureTarget` / `legendsEarned`) works from that one read.
11. Band renders before the background load finishes (falls back to the store read, as today).
12. 4-second `agent.list` poll removed. Agents refresh on `agent.spawn`, `Agent`/`Task` tool
    calls and `turn.complete` (already wired).
13. Transcript seeding (`seedTools` → `$.session.messages()`) kept, but runs in the background
    with the rest of 9 (tool-call counts unchanged).

## Acceptance checks

1. Unit: `contextPercent(200_000, 500_000)` = 40; `contextPercent(200_000, 1_000_000)` = 20;
   window 0 or tokens undefined → undefined.
2. Unit: compact at 367K tokens on a 400K window qualifies (milestone +1); same tokens on 1M does not.
3. Unit: 420K tokens on a 500K window → `recommendation` recommends (84% ≥ 60) and `decayPending` decays.
4. `npm test` (or repo test command) passes; `tsc --noEmit` clean.
5. Live: `/autocompact 500k`, band shows `/ 500k` window; after some work the % matches
   tokens ÷ 500K, not ÷ 1M.
6. Startup: re-run the timing probe (temporary, installed copy only) on a resumed session.
   `session.start` hook total ≤ 200 ms; band shows the save within a few seconds of the prompt.
7. `grep -n "clock.every" hooks/register.tsx` → no match (agent poll gone).

## Out of scope

- Changing XP rates, gate counts, egg odds, or config defaults.
- Changing Claude Code's own status line `used_percentage`.
- Subagent auto-compact windows (main loop only, as today).
- Claude Code's own start time before plugin hooks (18.6 s measured; MCP, other plugins).

## Open questions

1. Farming: smallest window is 100K → a qualifying compact needs only ~40K tokens, so eggs come
   ~4× faster per token than on 400K. Recommendation: accept (XP stays per token; eggs reward
   compact discipline). Alternative: add a token floor for qualifying.
2. Band label: show the effective window only, or both (e.g. `230k / 500k (1M)`)? Recommendation:
   effective only.
