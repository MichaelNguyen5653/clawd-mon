// Clawd-mon: a Pokemon companion in the band above the prompt.
//
// It starts as an egg and grows from the tokens you spend. Tokens bank as pending
// XP; a compact (!hint says "/compact to level up") applies the bank. The rules
// live in engine.ts (pure, unit-tested); this file wires them to the session:
//
//   session.start     load the save from $.store, register /clawd-mon
//   session.measure   keep the context and 5-hour readings fresh for the band (HP is the 5-hour window left)
//   turn.complete     bank the turn's tokens, decay pending in a crowded context
//   session.compact   apply pending for compacts that reach this tier (manual, auto, plugin)
//   command.run       /clawd-mon [show|hide|status|choose|branch|reset|reset-all]
//   turn.complete     apply pending for compacts sec-default carried past us, read from the transcript
//   ui.render         the AbovePrompt band (Svg sprite on desktop, Image in the terminal)
//
// One save lives in $.store under "save" and is re-read before every change, so every
// session shares one companion. Live values the band draws are in $.state atoms.

import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'
import type { ClawdMonFiveHour, ClawdMonUsage } from '../types'

import {
  applyCompact,
  bankTokens,
  configFrom,
  contextPercent,
  DEFAULT_CONFIG,
  decayPending,
  decodeSync,
  dexView,
  encodeSync,
  execute,
  isSyncMessage,
  mergeSaves,
  remoteSessions,
  syncQuestion,
  syncSender,
  type RemoteSession,
  type SyncMessage,
  observeContext,
  observeTurn,
  overview,
  progress,
  recommendation,
  SCENE_LEVEL,
  sanitizeSave,
  ensureTarget,
  type CompactTrigger,
  type Config,
  type Dex,
  type DexRow,
  type Save,
} from './engine'
import {
  AMBER,
  GREEN,
  RARITY_COLOR,
  TRACK,
  actionsRows,
  adviceLine,
  agentsLabel,
  auraColor,
  auraMarks,
  evolveLine,
  rarityLabel,
  dexRows,
  hintRows,
  pageSlice,
  dayPart,
  recolourPng,
  wrappedRows,
  milestoneLine,
  nameOf,
  contextColor,
  statsLine,
  eventToast,
  pendingLine,
  spriteSvg,
  textBar,
  thinBar,
  titleOf,
  hpAlt,
  hpColor,
  hpLeft,
  hpXpBarSvg,
  xpLine,
  xpNumbers,
  BAR_HEIGHT,
  BAR_PX,
  BAR_SHELL,
  XP_BLUE,
  type Box as SpriteBox,
} from './view'

const saveAtom = atom({ plugin: 'clawd-mon', key: 'save' } as const, null)
const usageAtom = atom({ plugin: 'clawd-mon', key: 'usage' } as const, null)
const hiddenAtom = atom({ plugin: 'clawd-mon', key: 'isHidden' } as const, false)
const hintAtom = atom({ plugin: 'clawd-mon', key: 'hintOpen' } as const, false)
const dexAtom = atom({ plugin: 'clawd-mon', key: 'dexOpen' } as const, false)
const pageAtom = atom({ plugin: 'clawd-mon', key: 'page' } as const, 0)
const toolsAtom = atom({ plugin: 'clawd-mon', key: 'tools' } as const, {
  available: null,
  mcp: 0,
  usedNames: [],
  calls: 0,
  seeded: false,
})
const agentsAtom = atom({ plugin: 'clawd-mon', key: 'agents' } as const, { running: null, total: null, list: [] })
const activityAtom = atom({ plugin: 'clawd-mon', key: 'activity' } as const, { doing: {}, busy: false, task: null, tasks: {} })
/** Rows the agents column shows under its header; more agents fold into "(+N more)". */
const ACTION_ROWS = 3
/** Columns beside the agents column: sprite, name plate, gaps and ×; its rows are clipped to the rest. */
const DESKTOP_SIDE_COLUMNS = 51
const TERMINAL_SIDE_COLUMNS = 46
/** The terminal's name plate, in cells: name row, XP bar, numbers. */
const PLATE_COLUMNS = 32
/** The terminal XP bar's blocks: the shell is these plus " XP " and one cell of end. */
const TERMINAL_BAR_CELLS = 24

const COMMAND = 'clawd-mon'
const SAVE_KEY = 'save'
const HIDDEN_KEY = 'isHidden'
/** Older versions kept a /compact reading here; deleted at start. */
const LEGACY_COMPACT_KEY = 'compactAwaited'
/** The most of the transcript one scan reads: $.fs.read's limit. */
const SCAN_MAX_BYTES = 4 * 1024 * 1024
const SPRITE_PX = 80

// ---------- engine reads ----------

async function quietly(work: Promise<unknown>): Promise<void> {
  try {
    await work
  } catch {
    // A read the engine refused leaves the last value standing.
  }
}

let dexPromise: Promise<Dex> | null = null

/** The species and growth tables, read once from the plugin's data/ folder. */
function loadDex($: EngineInterface): Promise<Dex> {
  if (dexPromise === null) {
    const root = $.plugin.root
    dexPromise = Promise.all([
      $.fs.read(`${root}/data/pokedex.json`),
      $.fs.read(`${root}/data/growth.json`),
      // Optional: missing or unreadable forms leave every species on its own sprite.
      $.fs
        .read(`${root}/data/forms.json`)
        .then(text => JSON.parse(text) as Dex['forms'])
        .catch(() => undefined),
    ])
      .then(([species, growth, forms]) => ({ species: JSON.parse(species), growth: JSON.parse(growth), forms }) as Dex)
      .catch(error => {
        dexPromise = null
        throw error
      })
  }
  return dexPromise
}

let boundsPromise: Promise<Record<string, SpriteBox>> | null = null

/** Content boxes of the sprites (data/sprite-bounds.json); empty when the file is missing. */
function loadBounds($: EngineInterface): Promise<Record<string, SpriteBox>> {
  if (boundsPromise === null) {
    boundsPromise = $.fs
      .read(`${$.plugin.root}/data/sprite-bounds.json`)
      .then(text => JSON.parse(text) as Record<string, SpriteBox>)
      .catch(() => ({}) as Record<string, SpriteBox>)
  }
  return boundsPromise
}

const sprites = new Map<string, string | null>()

/** Base64 PNG of a sprite from the plugin's assets, or null when the file is not there. */
async function loadSprite($: EngineInterface, key: number | string): Promise<string | null> {
  const name = String(key)
  const cached = sprites.get(name)
  if (cached !== undefined) return cached
  let base64: string | null = null
  try {
    const bytes = await $.fs.read(`${$.plugin.root}/assets/sprites/${name}.png`, { as: 'bytes' })
    base64 = bytes.base64
  } catch {
    base64 = null
  }
  sprites.set(name, base64)
  return base64
}

let palettesPromise: Promise<Record<string, string>> | null = null
const shinySprites = new Map<number, string>()

/** The shiny's PNG: its own picture where there is one, else the normal one in the shiny palette. */
async function loadShiny($: EngineInterface, id: number): Promise<string | null> {
  const cached = shinySprites.get(id)
  if (cached !== undefined) return cached
  const normal = await loadSprite($, id)
  if (normal === null) return null
  palettesPromise ??= $.fs
    .read(`${$.plugin.root}/data/shiny.json`)
    .then(text => JSON.parse(text) as Record<string, string>)
    .catch(() => ({}) as Record<string, string>)
  const palette = (await palettesPromise)[String(id)]
  let shiny = normal
  try {
    shiny =
      palette !== undefined
        ? recolourPng(normal, palette)
        : (await $.fs.read(`${$.plugin.root}/assets/sprites/${id}-shiny.png`, { as: 'bytes' })).base64
  } catch {
    // No usable shiny data: the normal colours stand.
  }
  shinySprites.set(id, shiny)
  return shiny
}

async function prefersReducedMotion($: EngineInterface): Promise<boolean> {
  try {
    const rows = await $.config.list()
    return rows.some(
      row => /reduc\w*\s*motion|reducedmotion/i.test(`${row.key} ${row.label}`) && row.value === true,
    )
  } catch {
    return false
  }
}

async function today($: EngineInterface): Promise<string> {
  return new Date(await $.clock.now()).toISOString().slice(0, 10)
}

// ---------- hooks ----------

let cfg: Config = DEFAULT_CONFIG
let reducedMotion = false
/** Compacts the session.compact hook applied since the last transcript scan: the scan skips that many boundaries. */
let hookedCompacts = 0
/** Where the transcript scan reads on from: the main transcript and the byte offset already read. */
let scan: { path: string; offset: number } | null = null
let chain: Promise<unknown> = Promise.resolve()

/** Saves change one at a time: each re-reads the store, so sessions share one companion. */
function exclusive<T>(work: () => Promise<T>): Promise<T> {
  const run = chain.then(work, work)
  chain = run.catch(() => undefined)
  return run
}

async function loadSave($: EngineInterface, dex: Dex): Promise<Save> {
  return ensureTarget(sanitizeSave(await $.store.get(SAVE_KEY), dex), dex)
}

async function commit($: EngineInterface, save: Save): Promise<void> {
  await $.store.set(SAVE_KEY, save)
  await update($, saveAtom, () => save)
}

/**
 * Load, change, store, one at a time. Another session may write between our read and our
 * write, so the store is re-read before the write: if its rev moved, start over (3 tries).
 */
function mutate<T>(
  $: EngineInterface,
  dex: Dex,
  fn: (save: Save) => Promise<{ save: Save; value: T }> | { save: Save; value: T },
): Promise<T> {
  return exclusive(async () => {
    for (let attempt = 0; ; attempt++) {
      const loaded = await loadSave($, dex)
      const out = await fn(loaded)
      const current = await loadSave($, dex)
      if (current.rev !== loaded.rev && attempt < 2) continue
      await commit($, { ...out.save, rev: current.rev + 1 })
      return out.value
    }
  })
}

/** The auto-compact window in tokens (/context's `rawMaxTokens`); 0 until read, then the model's window stands in. */
let compactWindow = 0

/** Reads the auto-compact window: at start, after a compact and after /autocompact, never per turn. */
async function readWindow($: EngineInterface): Promise<void> {
  const { context } = await $.session.usage({ breakdown: 'summary' })
  const w = context.breakdown?.rawMaxTokens
  compactWindow = typeof w === 'number' && w > 0 ? w : 0
}

type RateLimit = { kind: string; percentUsed: number; resetsAt?: string }

/** The 5-hour window among the session's rate limits; undefined when it has no reading. */
function fiveHourOf(limits: readonly RateLimit[] | undefined): ClawdMonFiveHour | undefined {
  const w = limits?.find(l => l.kind === 'five_hour')
  if (!w || typeof w.percentUsed !== 'number' || !Number.isFinite(w.percentUsed)) return undefined
  return w.resetsAt ? { percentUsed: w.percentUsed, resetsAt: w.resetsAt } : { percentUsed: w.percentUsed }
}

/**
 * A context reading measured against the auto-compact window instead of the model's, plus the 5-hour window.
 * A measurement without a 5-hour reading keeps the last one, so the HP bar never flashes back to full.
 */
function reading(
  context: { tokens?: number; window: number },
  limits?: readonly RateLimit[],
  prev?: ClawdMonUsage | null,
): ClawdMonUsage {
  const window = compactWindow > 0 ? compactWindow : context.window
  const base: ClawdMonUsage = { tokens: context.tokens, window, percent: contextPercent(context.tokens, window) }
  const fiveHour = fiveHourOf(limits) ?? prev?.fiveHour
  return fiveHour ? { ...base, fiveHour } : base
}

async function currentPercent($: EngineInterface): Promise<number | undefined> {
  try {
    const { context } = await $.session.usage()
    return reading(context).percent
  } catch {
    return (await read($, usageAtom))?.percent
  }
}

/** Pulls the shared save into this session's atom when another session changed it. */
async function refreshSave($: EngineInterface): Promise<void> {
  const dex = await loadDex($)
  const fresh = await loadSave($, dex)
  const mine = await read($, saveAtom)
  if (mine === null || mine.rev !== fresh.rev) await update($, saveAtom, () => fresh)
}

async function refreshTools($: EngineInterface): Promise<void> {
  const list = await $.tool.list()
  const mcp = list.filter(t => t.mcp).length
  const prev = await read($, toolsAtom)
  if (prev.available === list.length && prev.mcp === mcp) return
  await update($, toolsAtom, t => ({ ...t, available: list.length, mcp }))
}

async function refreshAgents($: EngineInterface): Promise<void> {
  const all = await $.agent.list()
  const running = all.filter(a => a.status === 'running').length
  const list = all.map(a => ({ id: a.id, name: a.name, type: a.type, description: a.description, status: a.status }))
  const prev = await read($, agentsAtom)
  if (prev.running === running && prev.total === all.length && JSON.stringify(prev.list) === JSON.stringify(list)) return
  await update($, agentsAtom, () => ({ running, total: all.length, list }))
}

/** The in-progress item of a TodoWrite list: its present-tense text, or null when none is. */
function todoTask(todos: unknown): string | null {
  if (!Array.isArray(todos)) return null
  const t = todos.find(x => x && typeof x === 'object' && (x as { status?: unknown }).status === 'in_progress') as
    | { content?: unknown; activeForm?: unknown }
    | undefined
  const text = t ? (t.activeForm ?? t.content) : null
  return typeof text === 'string' && text.trim() ? text.trim() : null
}

type CallFacts = { tool: string; tool_use_id: string; agentId?: string } & Record<string, unknown>

/** A loop started a tool call: that is what it is doing now. */
function startCall($: EngineInterface, e: CallFacts): Promise<void> {
  const skill = e.tool === 'Skill' && typeof e.skill === 'string' ? e.skill : undefined
  return update($, activityAtom, a => ({ ...a, doing: { ...a.doing, [e.agentId ?? '']: { callId: e.tool_use_id, tool: e.tool, skill } } }))
}

/** That call ended: the loop goes back to thinking, unless a later call already took its place. */
function endCall($: EngineInterface, e: CallFacts): Promise<void> {
  const loop = e.agentId ?? ''
  return update($, activityAtom, a => {
    if (a.doing[loop]?.callId !== e.tool_use_id) return a
    const { [loop]: _gone, ...doing } = a.doing
    return { ...a, doing }
  })
}

/** The main loop's task list (TodoWrite, or TaskCreate / TaskUpdate) names the task in progress. */
async function trackTask($: EngineInterface, e: CallFacts, result: unknown): Promise<void> {
  if (e.agentId !== undefined) return
  const tool = e.tool
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
  if (tool === 'TodoWrite') {
    await update($, activityAtom, a => ({ ...a, task: todoTask(e.todos) }))
  } else if (tool === 'TaskCreate') {
    const id = str((result as { result?: { task?: { id?: unknown } } })?.result?.task?.id)
    const text = str(e.activeForm) ?? str(e.subject)
    if (id && text) await update($, activityAtom, a => ({ ...a, tasks: { ...a.tasks, [id]: { text, status: 'pending' } } }))
  } else if (tool === 'TaskUpdate') {
    const id = str(e.taskId)
    if (!id) return
    await update($, activityAtom, a => {
      const was = a.tasks[id]
      const text = str(e.activeForm) ?? str(e.subject) ?? was?.text ?? `Task ${id}`
      const status = str(e.status) ?? was?.status ?? 'pending'
      const tasks = { ...a.tasks, [id]: { text, status } }
      const current = Object.values(tasks).find(t => t.status === 'in_progress')
      return { ...a, tasks, task: current?.text ?? null }
    })
  }
}

/** Counts tool calls made before the mod loaded, from the main transcript, once. */
async function seedTools($: EngineInterface): Promise<void> {
  const tools = await read($, toolsAtom)
  if (tools.seeded) return
  const messages = await $.session.messages()
  const names = new Set<string>(tools.usedNames)
  let calls = 0
  for (const m of messages) {
    for (const use of m.toolUses) {
      names.add(String(use.tool))
      calls += 1
    }
  }
  await update($, toolsAtom, t => ({
    ...t,
    usedNames: [...new Set([...t.usedNames, ...names])],
    calls: t.calls + calls,
    seeded: true,
  }))
}

async function refreshUsage($: EngineInterface): Promise<void> {
  const { context, rateLimits } = await $.session.usage()
  await update($, usageAtom, prev => reading(context, rateLimits, prev))
}

/** Applies the bank for a compact that finished, and announces what it did. */
function applyFinishedCompact(
  $: EngineInterface,
  trigger: CompactTrigger,
  percent: number | undefined,
): Promise<void> {
  return loadDex($).then(async dex => {
    const result = await mutate($, dex, save => {
      const r = applyCompact(save, dex, { trigger, percent }, cfg)
      return { save: r.save, value: r }
    })
    for (const ev of result.events) $.ui.toast(eventToast(ev, dex))
  })
}

/** UTF-8 length of whole characters: the bytes the transcript file spends on `text`. */
function utf8Bytes(text: string): number {
  let n = 0
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if (c < 0x80) n += 1
    else if (c < 0x800) n += 2
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      n += 4
      i++
    } else n += 3
  }
  return n
}

/**
 * Starts (or restarts) the transcript scan at the file's current end, so compacts already in it are
 * history. Called at session.start and whenever the main transcript changes (/clear, resume, branch).
 */
async function anchorScan($: EngineInterface): Promise<{ path: string; offset: number } | null> {
  const { transcriptPath } = await $.session.info()
  if (!transcriptPath) return (scan = null)
  const { size } = await $.fs.stat(transcriptPath)
  return (scan = { path: transcriptPath, offset: size })
}

/**
 * Applies pending for every compaction the main transcript recorded since the last scan.
 *
 * On a managed machine Claude Code's sec-default mod sends session.compact on past this tier, so the
 * hook below never sees an auto-compact (or a /compact). Each compaction still writes one
 * `compact_boundary` row with its `trigger` and `preTokens`, so the scan reads the new rows and applies
 * each once. A boundary the session.compact hook already applied is skipped (hookedCompacts).
 */
async function scanCompacts($: EngineInterface): Promise<void> {
  const { transcriptPath } = await $.session.info()
  if (!transcriptPath) return
  if (scan === null || scan.path !== transcriptPath) {
    await anchorScan($)
    hookedCompacts = 0
    return
  }
  const { size } = await $.fs.stat(transcriptPath)
  if (size < scan.offset) scan.offset = size // rewritten shorter: read on from its end
  if (size === scan.offset) {
    hookedCompacts = 0
    return
  }
  const start = Math.max(scan.offset, size - SCAN_MAX_BYTES)
  const text = await $.fs.read(transcriptPath, { offset: start, length: size - start })
  const end = text.lastIndexOf('\n')
  if (end < 0) return // no whole line yet
  // Count whole characters only: from an aligned start, the lines read; after a skip ahead, the unfinished tail.
  scan.offset = start === scan.offset ? start + utf8Bytes(text.slice(0, end + 1)) : size - utf8Bytes(text.slice(end + 1))

  let window: number | undefined
  let applied = false
  for (const line of text.slice(0, end).split('\n')) {
    if (!line.includes('"compact_boundary"')) continue
    let row: { type?: unknown; subtype?: unknown; compactMetadata?: { trigger?: unknown; preTokens?: unknown } }
    try {
      row = JSON.parse(line)
    } catch {
      continue // cut at the front of the read
    }
    if (row.type !== 'system' || row.subtype !== 'compact_boundary') continue
    if (hookedCompacts > 0) {
      hookedCompacts -= 1
      continue
    }
    const meta = row.compactMetadata ?? {}
    const trigger: CompactTrigger = meta.trigger === 'auto' ? 'auto' : meta.trigger === 'plugin' ? 'plugin' : 'manual'
    window ??= await $.session.usage().then(u => u.context.window, () => undefined)
    const percent =
      typeof meta.preTokens === 'number' && window
        ? reading({ tokens: meta.preTokens, window }).percent
        : await currentPercent($)
    await applyFinishedCompact($, trigger, percent)
    applied = true
  }
  hookedCompacts = 0
  if (applied) await quietly(readWindow($))
}

let starting: Promise<void> = Promise.resolve()

/** How long a sync started here waits for the other machine's answer. */
const SYNC_WAIT_MS = 10 * 60_000
/** The last session list /clawd-mon sync showed, so /clawd-mon sync <n> can pick from it. */
let syncTargets: RemoteSession[] = []
/** A sync started here, waiting for the other machine's reply. */
let syncWait: { to: string; until: number } | null = null
/** An offer from another machine is waiting for this user's answer: one at a time. */
let offerOpen = false

/** Sends a sync message; a refused or failed send reads as not delivered, with why. */
async function sendSync($: EngineInterface, to: string, msg: SyncMessage): Promise<{ isDelivered: boolean; reason?: string }> {
  return $.session.send({ to, text: encodeSync(msg) }).catch((err: unknown) => ({ isDelivered: false, reason: String(err) }))
}

/**
 * /clawd-mon sync, run on one machine only. With no target, lists the other machines' Remote
 * Control sessions; with one (a list number or a name), offers this save there and waits 10
 * minutes for the other user's answer.
 */
async function runSync($: EngineInterface, steps: string, to: string | null): Promise<string> {
  if (to === null) {
    try {
      // Core sets `text`; a hook that answered the call itself may leave only `result`.
      const r = (await $.tool.call({ tool: 'ListAgents' })) as { text?: string; result?: unknown }
      const fromResult = typeof r.result === 'string' ? r.result : (r.result as { text?: unknown } | undefined)?.text
      syncTargets = remoteSessions(r.text ?? (typeof fromResult === 'string' ? fromResult : ''))
    } catch {
      syncTargets = []
    }
    const list = syncTargets.length
      ? syncTargets.map((t, i) => `${i + 1}. ${t.name}`).join('\n')
      : 'No other Remote Control session found. Turn Remote Control on in both sessions, then run /clawd-mon sync again.'
    return `${steps}\n\nOther machines' sessions:\n${list}`
  }

  const n = /^#?\d+$/.test(to) ? Number(to.replace('#', '')) : NaN
  const address = Number.isNaN(n) ? to : syncTargets[n - 1]?.address
  if (address === undefined) return `No session ${to} in the list. Run /clawd-mon sync to list them.`
  const dex = await loadDex($)
  const sent = await sendSync($, address, { kind: 'offer', save: await loadSave($, dex) })
  if (!sent.isDelivered) return `Not sent to ${address}: ${sent.reason}`
  syncWait = { to: address, until: (await $.clock.now()) + SYNC_WAIT_MS }
  return `Sync offered to ${address}. Its user sees what would change and confirms there; this box merges when the answer comes back (up to 10 minutes).`
}

/** An offer from another machine: check it, show the user what changes, apply only on Sync, answer back. */
async function answerOffer($: EngineInterface, dex: Dex, remote: Save, sender: { address: string; name: string } | null): Promise<void> {
  const who = sender?.name ?? 'another machine'
  const decline = async (reason: string) => {
    if (sender) await sendSync($, sender.address, { kind: 'declined', reason })
  }
  if (offerOpen) {
    $.ui.toast(`Clawd-mon sync from ${who} refused: another sync is waiting for an answer.`)
    await decline('another sync is waiting for an answer there')
    return
  }
  offerOpen = true
  try {
    const preview = mergeSaves(await loadSave($, dex), remote, dex).summary
    let answer = 'Cancel'
    try {
      answer = await $.ui.ask(syncQuestion(who, preview), { options: ['Sync', 'Cancel'], header: 'Clawd-mon' })
    } catch {
      // Dismissed, or nobody to ask: nothing changes.
    }
    if (answer !== 'Sync') {
      $.ui.toast(`Clawd-mon sync from ${who} cancelled. Nothing changed.`)
      await decline('cancelled by the user there')
      return
    }
    let before: Save | null = null
    const summary = await mutate($, dex, save => {
      before = save
      const r = mergeSaves(save, remote, dex)
      return { save: ensureTarget(r.save, dex), value: r.summary }
    })
    $.ui.toast(`Clawd-mon synced from ${who}: ${summary.added} new, ${summary.replaced} took ${who}'s higher level, ${summary.kept} kept.`)
    const reply = sender && before ? await sendSync($, sender.address, { kind: 'reply', save: before }) : null
    if (!reply?.isDelivered) $.ui.toast(`Clawd-mon could not send this box back to ${who}; run /clawd-mon sync from here to finish.`)
  } finally {
    offerOpen = false
  }
}

/** Any sync message that arrived: an offer to answer, or the answer to a sync started here. */
async function handleSync($: EngineInterface, text: string): Promise<void> {
  const dex = await loadDex($)
  const msg = decodeSync(text, dex)
  const sender = syncSender(text)
  const who = sender?.name ?? 'another machine'
  if ('error' in msg) {
    $.ui.toast(`Clawd-mon sync from ${who} refused: ${msg.error}.`)
    if (sender) await sendSync($, sender.address, { kind: 'declined', reason: msg.error })
    return
  }
  if (msg.kind === 'offer') return answerOffer($, dex, msg.save, sender)

  const waiting = syncWait !== null && syncWait.until >= (await $.clock.now())
  if (!waiting) {
    $.ui.toast(`Clawd-mon sync answer from ${who} ignored: no sync is waiting here. Run /clawd-mon sync again.`)
    return
  }
  syncWait = null
  if (msg.kind === 'declined') {
    $.ui.toast(`${who} declined the clawd-mon sync${msg.reason ? `: ${msg.reason}` : ''}. Nothing changed.`)
    return
  }
  const remote = msg.save
  const summary = await mutate($, dex, save => {
    const r = mergeSaves(save, remote, dex)
    return { save: ensureTarget(r.save, dex), value: r.summary }
  })
  $.ui.toast(`Clawd-mon synced with ${who}: ${summary.added} new, ${summary.replaced} took ${who}'s higher level, ${summary.kept} kept.`)
}

/** Session-start work that must not hold up the first prompt: one save read, then the readings. */
async function startInBackground($: EngineInterface): Promise<void> {
  reducedMotion = await prefersReducedMotion($)

  await quietly(
    (async () => {
      const dex = await loadDex($)
      // Eggs without a species get a hidden one now, and every session then shares it.
      const raw = await $.store.get(SAVE_KEY)
      const stored = sanitizeSave(raw, dex)
      const rawEarned =
        typeof raw === 'object' && raw !== null && Array.isArray((raw as { legendsEarned?: unknown }).legendsEarned)
          ? (raw as { legendsEarned: unknown[] }).legendsEarned.length
          : -1
      // Entries from before sync get their uid now, stored once, so every later read agrees on it.
      const missingUid =
        typeof raw === 'object' && raw !== null && Array.isArray((raw as { box?: unknown }).box)
          ? (raw as { box: unknown[] }).box.some(e => typeof (e as { uid?: unknown } | null)?.uid !== 'string')
          : true
      if (ensureTarget(stored, dex) !== stored || stored.legendsEarned.length !== rawEarned || missingUid) {
        await mutate($, dex, fresh => ({ save: fresh, value: null }))
      } else {
        await update($, saveAtom, () => stored)
      }
      await update($, hiddenAtom, () => false)
      if ((await $.store.get(HIDDEN_KEY)) === true) await update($, hiddenAtom, () => true)
    })(),
  )
  await quietly($.store.delete(LEGACY_COMPACT_KEY))
  await quietly(readWindow($))
  await quietly(refreshUsage($))
  await quietly(seedTools($))
  await quietly(refreshTools($))
  await quietly(refreshAgents($))
}

export const register: Register = (on, options) => {
  cfg = configFrom(options as Record<string, unknown>)

  on('session.start', async ($, e, next) => {
    const started = await next(e)
    // Compacts already in the transcript are history; only later ones are applied (two quick reads).
    await quietly(anchorScan($))

    await quietly(
      $.command.register({
        name: COMMAND,
        description: 'Clawd-mon companion: show, hide, status, choose, branch, reset, reset-all',
        argumentHint: '[show|hide|status|choose <name>|branch <name>|reset|reset-all]',
        immediate: true,
      }),
    )
    // The rest runs after the session is up; until the save lands the band reads the store itself.
    // One run at a time, so a reload's start sees what the previous one stored (the seeded flag).
    starting = starting.then(() => startInBackground($)).catch(() => undefined)

    return started
  })

  on('session.measure', async ($, e, next) => {
    const { context: c, rateLimits } = e
    await quietly(update($, usageAtom, prev => reading(c, rateLimits, prev)))
    await quietly(refreshSave($))
    return next(e)
  })

  on('tool.call', async ($, e, next) => {
    const name = String(e.tool)
    await quietly(
      update($, toolsAtom, t => ({
        ...t,
        calls: t.calls + 1,
        usedNames: t.usedNames.includes(name) ? t.usedNames : [...t.usedNames, name],
      })),
    )
    const facts = { ...(e as Record<string, unknown>), tool: name, tool_use_id: e.tool_use_id, agentId: e.agentId }
    await quietly(startCall($, facts))
    let ran: Awaited<ReturnType<typeof next>>
    try {
      ran = await next(e)
    } finally {
      await quietly(endCall($, facts))
    }
    await quietly(trackTask($, facts, ran))
    if (name === 'Agent' || name === 'Task') await quietly(refreshAgents($))
    return ran
  })

  // A foreground agent blocks the loop that spawned it until it returns.
  on('agent.spawn', async ($, e, next) => {
    const done = await next(e)
    const child = 'agentId' in done ? done.agentId : undefined
    if (child && !e.background) {
      const loop = e.parentAgentId ?? ''
      await quietly(
        update($, activityAtom, a => {
          const was = a.doing[loop]
          return was ? { ...a, doing: { ...a.doing, [loop]: { ...was, waitingOn: child } } } : a
        }),
      )
    }
    await quietly(refreshAgents($))
    return done
  })

  on('turn.start', async ($, e, next) => {
    await quietly(update($, activityAtom, a => ({ ...a, busy: true })))
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    // A loop that finished its turn is doing nothing; only the main loop's end clears `busy`.
    const loop = e.agentId ?? ''
    await quietly(
      update($, activityAtom, a => {
        const { [loop]: _done, ...doing } = a.doing
        return { ...a, busy: loop === '' ? false : a.busy, doing }
      }),
    )
    await quietly(refreshTools($))
    await quietly(refreshAgents($))
    if (e.agentId === undefined) await quietly(scanCompacts($))
    await quietly(
      loadDex($).then(async dex => {
        const events = await mutate($, dex, async loaded => {
        let save = loaded
        const isMain = e.agentId === undefined
        let ctxTokens: number | undefined
        let percent: number | undefined
        if (isMain) {
          try {
            const { context, rateLimits } = await $.session.usage()
            ctxTokens = context.tokens
            const r = reading(context, rateLimits, await read($, usageAtom))
            percent = r.percent
            await update($, usageAtom, () => r)
          } catch {
            // No reading this turn: bank what we know, skip decay and projection.
          }
        }
        // New tokens only: cache reads re-count the same context every step.
        let tokens = 0
        if (e.usage) {
          tokens = e.usage.input_tokens + e.usage.output_tokens + e.usage.cache_creation_input_tokens
        } else if (ctxTokens !== undefined && save.lastContext !== null && ctxTokens > save.lastContext) {
          tokens = ctxTokens - save.lastContext
        }
        save = bankTokens(save, tokens, await today($), cfg)
        if (isMain) {
          save = decayPending(save, percent, cfg)
          save = observeContext(save, ctxTokens)
        }
        const found = isMain ? observeTurn(save, { day: await today($), percent }, dex, cfg) : { save, events: [] }
        return { save: found.save, value: found.events }
      })
        for (const ev of events) $.ui.toast(eventToast(ev, dex))
      }),
    )
    return done
  })

  // The bank is applied here for every compact (/compact, auto, another plugin's) that reaches this tier.
  // Claude Code's sec-default plugin carries session.compact (and every classic.* event) past this tier
  // on managed machines; those compacts are applied from the transcript at the next turn.complete
  // (scanCompacts), which skips the ones counted here.
  on('session.compact', async ($, e, next) => {
    if (e.agentId !== undefined || e.trigger === 'precompute') return next(e)
    const percent = await currentPercent($)
    const result = await next(e)
    if ('skip' in result) return result
    await quietly(applyFinishedCompact($, e.trigger, percent))
    hookedCompacts += 1
    await quietly(readWindow($))
    return result
  })

  // /autocompact changes the window every percent is measured against.
  on('command.run', { command: 'autocompact' }, async ($, e, next) => {
    const out = await next(e)
    await quietly(readWindow($).then(() => refreshUsage($)))
    return out
  })

  on('command.run', { command: COMMAND }, async ($, e) => {
    const dex = await loadDex($)
    const day = await today($)
    const result = await mutate($, dex, save => {
      const r = execute(save, dex, e.args, { day, cfg })
      return { save: r.save, value: r }
    })
    if (result.wipe) {
      for (const key of await $.store.keys()) await $.store.delete(key)
      await update($, saveAtom, () => result.save)
      await update($, hiddenAtom, () => false)
      return { text: result.text }
    }
    if (result.hint) {
      await update($, hintAtom, () => true)
      await update($, dexAtom, () => false)
      await update($, pageAtom, () => 0)
    }
    if (result.dex) {
      await update($, dexAtom, () => true)
      await update($, hintAtom, () => false)
      await update($, pageAtom, () => 0)
    }
    if (result.hide) {
      await $.store.set(HIDDEN_KEY, true)
      await update($, hiddenAtom, () => true)
    } else if (result.show) {
      await $.store.delete(HIDDEN_KEY)
      await update($, hiddenAtom, () => false)
    }
    if (result.sync) return { text: await runSync($, result.text, result.sync.to) }
    await quietly(refreshUsage($))
    return { text: result.text }
  })

  // Sync messages from the user's other machine: taken before the model sees them, handled in the background.
  on('session.receive', async ($, e, next) => {
    if (!isSyncMessage(e.text)) return next(e)
    void handleSync($, e.text).catch(() => undefined)
    return { consumed: 'clawd-mon sync' }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey || (await read($, hiddenAtom))) return next(e)

    let dex: Dex
    try {
      dex = await loadDex($)
    } catch {
      return next(e)
    }
    const stored = await read($, saveAtom)
    const save =
      stored ?? ensureTarget(sanitizeSave(await $.store.get(SAVE_KEY).catch(() => undefined), dex), dex)
    const usage = await read($, usageAtom)
    const p = progress(save, dex)
    const rec = recommendation(
      { percent: usage?.percent, tokens: usage?.tokens, window: usage?.window ?? 0 },
      save,
      cfg,
    )
    const isShiny = p.kind === 'mon' && p.shiny
    // An unlocked form replaces the species' sprite. Its shiny is its own picture (no palette swap); a missing file
    // falls back to the form's normal sprite, then to the species' own, so the band is never empty.
    const form = p.kind === 'mon' ? (p.form ?? null) : null
    let shownKey: number | string = p.kind === 'egg' ? 'egg' : p.id
    let sprite: string | null = null
    for (const key of form ? [isShiny ? form.shiny : null, form.sprite] : []) {
      if (key === null || sprite !== null) continue
      sprite = await loadSprite($, key)
      if (sprite !== null) shownKey = key
    }
    const paletteShiny = isShiny && sprite === null
    if (sprite === null) sprite = paletteShiny && p.kind === 'mon' ? await loadShiny($, p.id) : await loadSprite($, shownKey)
    const allBounds = await loadBounds($)
    const bounds = (paletteShiny ? allBounds[`${shownKey}-shiny`] : undefined) ?? allBounds[String(shownKey)]

    const title = titleOf(p)
    const name = nameOf(p)
    const aura = auraMarks(p)
    const level = `Lv ${p.level}`
    const numbers = xpNumbers(p)
    // HP is the 5-hour window left (cosmetic); undefined with no reading draws a full green bar.
    const hp = hpLeft(usage?.fiveHour)
    const hpTint = hpColor(hp)
    const [xpFill, xpRest] = thinBar(p.fraction, TERMINAL_BAR_CELLS)
    const pending = pendingLine(p)
    const evolve = evolveLine(p)
    const tools = await read($, toolsAtom)
    const agents = await read($, agentsAtom)
    const stats = statsLine(usage, tools)
    const advice = adviceLine(rec, usage, cfg)
    // × has no role="dismiss": the desktop app takes a band row holding one away while its task-list card shows.
    const hide = async () => {
      await update($, hiddenAtom, () => true)
      await $.store.set(HIDDEN_KEY, true)
    }
    const ctxColor = contextColor(usage?.percent, cfg)
    const hintOpen = await read($, hintAtom)
    const dexOpen = await read($, dexAtom)
    const isPanel = hintOpen || dexOpen
    const closePanel = async () => {
      await update($, hintAtom, () => false)
      await update($, dexAtom, () => false)
    }
    // A second click on the open one hides it.
    const toggleHint = async () => {
      await update($, hintAtom, open => !open)
      await update($, dexAtom, () => false)
      await update($, pageAtom, () => 0)
    }
    const toggleDex = async () => {
      await update($, dexAtom, open => !open)
      await update($, hintAtom, () => false)
      await update($, pageAtom, () => 0)
    }
    const dexData = dexOpen ? dexView(save, dex, cfg) : null
    const milestone = milestoneLine(overview(save))

    // Left: the name plate (name, aura, level, XP bar, numbers). Right: the agents, then the session numbers.
    const isTerminal = e.surface === 'terminal'
    const rightColumns = Math.max(24, e.props.bodyColumns - (isTerminal ? TERMINAL_SIDE_COLUMNS : DESKTOP_SIDE_COLUMNS))
    // `?? []`: a hot reload keeps the state an older module wrote, which had no list.
    const actions = isPanel ? [] : actionsRows(await read($, activityAtom), agents.list ?? [], ACTION_ROWS, rightColumns)

    // The help and the dex take the right column's rows, cut into pages that fit maxRows: the desktop app shows no
    // more of the band than that, with no scrollbar. Rows kept back: header, pager, advice, one spare on desktop.
    const panelBudget = Math.max(1, e.props.maxRows - (isTerminal ? 2 : 3) - (advice ? 1 : 0))
    const panelColumns = rightColumns
    const panelText = dexData ? dexRows(dexData, isTerminal ? 99 : 2) : hintOpen ? hintRows(cfg, 99) : []
    const dexState = (r: DexRow) => (r.earned ? 'earned' : r.locked ? 'locked' : `${r.progress?.n ?? 0}/${r.progress?.goal ?? 0}`)
    const dexTitle = (r: DexRow) => `${r.earned ? '★ ' : ''}${r.name}`
    const dexDetail = (r: DexRow) => `${r.lore} · ${dexState(r)}`
    const legends = dexData && !isTerminal ? dexData.rows : []
    const slice = pageSlice(
      [
        ...panelText.map(line => wrappedRows(line, panelColumns)),
        // Beside a 48 px sprite: name and lore, goal, bar.
        ...legends.map(r => wrappedRows(`${dexTitle(r)} ${dexDetail(r)}`, panelColumns - 9) + wrappedRows(r.goal, panelColumns - 9) + 1),
      ],
      panelBudget,
      await read($, pageAtom),
    )
    const turnPage = (by: number) => () => update($, pageAtom, () => Math.max(0, Math.min(slice.pages - 1, slice.page + by)))
    const shownText = panelText.slice(slice.from, slice.to)
    const shownLegends = legends.slice(Math.max(0, slice.from - panelText.length), Math.max(0, slice.to - panelText.length))
    const panelKey = dexOpen ? 'dex' : 'hint'

    if (isTerminal) {
      const { Box, Text, Button, Image } = $.ui.resolve(e)
      return (
        <Box flexDirection="row" gap={2}>
          {sprite ? (
            <Image key="sprite" source={{ png: sprite }} columns={8} rows={4} alt={title} />
          ) : null}
          <Box flexDirection="column" width={PLATE_COLUMNS} flexShrink={0}>
            <Box flexDirection="row" justifyContent="space-between" gap={1}>
              <Box flexDirection="row" gap={1} flexShrink={1}>
                <Text key="name" bold wrap="truncate-end">{name}</Text>
                {aura ? <Text key="aura" color={auraColor(p)}>{aura}</Text> : null}
                {p.kind === 'mon' ? (
                  <Text key="rarity" color={RARITY_COLOR[p.rarity]} bold>{`[${rarityLabel(p.rarity)}]`}</Text>
                ) : null}
              </Box>
              <Text key="level" bold>{level}</Text>
            </Box>
            <Box key="hp-bar" flexDirection="row">
              <Text backgroundColor={BAR_SHELL} color={AMBER} bold>{' HP '}</Text>
              <Text backgroundColor={BAR_SHELL} color={hpTint}>{textBar(hp === undefined ? 1 : hp / 100, TERMINAL_BAR_CELLS)}</Text>
              <Text backgroundColor={BAR_SHELL}>{' '}</Text>
            </Box>
            <Box key="xp-bar" flexDirection="row">
              <Text dimColor>{' xp '}</Text>
              <Text color={XP_BLUE}>{xpFill}</Text>
              <Text dimColor>{xpRest}</Text>
            </Box>
            <Box flexDirection="row" justifyContent="space-between" gap={1}>
              <Text key="pending" dimColor>{pending}</Text>
              <Text key="xp" dimColor>{numbers}</Text>
            </Box>
            <Box key="plate-actions" flexDirection="row" gap={1}>
              <Box flexShrink={1} flexGrow={1}>
                <Text key="milestone" dimColor wrap="truncate-end">{milestone}</Text>
              </Box>
              <Button key="hint" label="!hint" plain dimColor={!hintOpen} onPress={toggleHint} />
              <Button key="dex" label="dex" plain dimColor={!dexOpen} onPress={toggleDex} />
            </Box>
            {evolve ? <Text key="evolve" dimColor wrap="truncate-end">{evolve}</Text> : null}
          </Box>
          <Box flexDirection="column" flexGrow={1}>
            <Box flexDirection="row" gap={2}>
              <Box flexGrow={1}>
                <Text key="agents" bold wrap="truncate-end">{agentsLabel(agents)}</Text>
              </Box>
              <Button key="hide" label="×" plain dimColor onPress={hide} />
            </Box>
            {isPanel ? (
              [
                ...shownText.map((line, i) => (
                  <Text key={`${panelKey}-${slice.from + i}`} dimColor={!dexOpen || slice.from + i > 0} bold={dexOpen && slice.from + i === 0}>{line}</Text>
                )),
                <Box key="pager" flexDirection="row" gap={1}>
                  {slice.pages > 1
                    ? [
                        <Button key="page-up" label="▲" plain dimColor={slice.page === 0} onPress={turnPage(-1)} />,
                        <Text key="page" dimColor>{`${slice.page + 1}/${slice.pages}`}</Text>,
                        <Button key="page-down" label="▼" plain dimColor={slice.page === slice.pages - 1} onPress={turnPage(1)} />,
                      ]
                    : null}
                  <Button key={`${panelKey}-cancel`} label="Cancel" plain onPress={closePanel} />
                </Box>,
              ]
            ) : (
              [
                ...actions.map((line, i) => (
                  <Text key={`act-${i}`} dimColor={i > 0} wrap="truncate-end">{line}</Text>
                )),
                <Text key="stats" color={ctxColor} wrap="truncate-end">{stats}</Text>,
              ]
            )}
            {advice ? <Text key="advice" color={AMBER} bold>{advice}</Text> : null}
          </Box>
        </Box>
      )
    }

    const table = $.ui.resolve(e)
    const { Box, Text, Button } = table
    const pct = (f: number) => `${Math.round(Math.max(0, Math.min(1, f)) * 100)}%` as const
    const barRow = (fraction: number, color: string, key?: string, height = 1) => (
      <Box key={key} flexDirection="row" width="100%" height={height}>
        {fraction > 0 ? <Box width={pct(fraction)} height={height} backgroundColor={color} /> : null}
        <Box flexGrow={1} height={height} backgroundColor={TRACK} />
      </Box>
    )
    const legendSprites = await Promise.all(shownLegends.map(r => loadSprite($, r.id)))
    return (
      <Box flexDirection="row" alignItems="center" gap={2} width="100%">
        {sprite && 'Svg' in table ? (
          <table.Svg
            source={spriteSvg({
              base64: sprite,
              bounds,
              size: SPRITE_PX,
              animate: !reducedMotion,
              crack: p.kind === 'egg' ? p.stage : 0,
              aura: p.kind === 'mon' ? p.aura : 0,
              types: p.kind === 'mon' ? p.types : [],
              owner: p.kind === 'mon' ? { rarity: p.rarity, extras: p.extras } : undefined,
              shiny: isShiny,
              scene: p.kind === 'mon' && p.level >= SCENE_LEVEL ? dayPart(new Date(await $.clock.now()).getHours()) : null,
            })}
            alt={title}
            width={SPRITE_PX}
            height={SPRITE_PX}
          />
        ) : null}
        <Box flexDirection="column" flexShrink={0} alignSelf="flex-start">
          <Box flexDirection="row" alignItems="center" justifyContent="space-between" gap={2} width="100%">
            <Box flexDirection="row" alignItems="center" gap={1}>
              <Text key="name" bold>{name}</Text>
              {aura ? <Text key="aura" color={auraColor(p)} bold>{aura}</Text> : null}
              {p.kind === 'mon' ? (
                <Box key="rarity" backgroundColor={RARITY_COLOR[p.rarity]}>
                  <Text color="#FFFFFF" bold size="caption">{` ${rarityLabel(p.rarity)} `}</Text>
                </Box>
              ) : null}
            </Box>
            <Text key="level" bold>{level}</Text>
          </Box>
          {'Svg' in table ? (
            // Keyed, so hovering anywhere on the bar reveals the card under it (the surface's own hover, no hook runs).
            <Box key="hp-xp-bar" flexDirection="column">
              <table.Svg
                source={hpXpBarSvg(hp, p.fraction)}
                alt={`${hpAlt(usage?.fiveHour)} · ${xpLine(p)}`}
                width={BAR_PX}
                height={BAR_HEIGHT}
              />
              <Box position="absolute" top={1.6} left={0} display="none" hover={{ display: 'flex' }} backgroundColor={BAR_SHELL} paddingX={1}>
                <Text color="#FFFFFF" size="caption">{hpAlt(usage?.fiveHour)}</Text>
              </Box>
            </Box>
          ) : (
            <Box key="hp-xp-bar" flexDirection="column" width="100%">
              {barRow(hp === undefined ? 1 : hp / 100, hpTint, 'hp-bar')}
              {barRow(p.fraction, XP_BLUE, 'xp-bar', 0.3)}
            </Box>
          )}
          <Box flexDirection="row" justifyContent="space-between" gap={2} width="100%">
            <Text key="pending" dimColor>{pending}</Text>
            <Text key="xp" dimColor tabular>{numbers}</Text>
          </Box>
          <Box key="plate-actions" flexDirection="row" alignItems="center" justifyContent="space-between" gap={2} width="100%">
            <Text key="milestone" dimColor>{milestone}</Text>
            <Box flexDirection="row" alignItems="center" gap={1}>
              <Button key="hint" label="!hint" plain dimColor={!hintOpen} onPress={toggleHint} />
              <Button key="dex" label="dex" plain dimColor={!dexOpen} onPress={toggleDex} />
            </Box>
          </Box>
          {evolve ? <Text key="evolve" dimColor>{evolve}</Text> : null}
        </Box>
        <Box flexDirection="column" flexGrow={1} alignSelf="flex-start">
          <Box flexDirection="row" alignItems="center" gap={1}>
            <Box flexGrow={1}>
              <Text key="agents" bold>{agentsLabel(agents)}</Text>
            </Box>
            <Button key="hide" label="×" plain dimColor onPress={hide} />
          </Box>
          {isPanel ? (
            [
              ...shownText.map((line, i) => (
                <Text key={`${panelKey}-${slice.from + i}`} dimColor={!dexOpen || slice.from + i > 0} bold={dexOpen && slice.from + i === 0}>{line}</Text>
              )),
              ...shownLegends.map((r, i) => {
                const b64 = legendSprites[i]
                return (
                  <Box key={`legend-${r.id}`} flexDirection="row" alignItems="center" gap={2} width="100%">
                    {b64 && 'Svg' in table ? (
                      <table.Svg
                        source={spriteSvg({ base64: b64, bounds: allBounds[String(r.id)], size: 48, animate: false, silhouette: !r.earned })}
                        alt={r.earned ? r.name : 'Unknown legendary'}
                        width={48}
                        height={48}
                      />
                    ) : null}
                    <Box flexDirection="column" flexGrow={1}>
                      <Box flexDirection="row" gap={1}>
                        <Text bold>{dexTitle(r)}</Text>
                        <Text dimColor>{dexDetail(r)}</Text>
                      </Box>
                      <Text>{r.goal}</Text>
                      {barRow(r.progress ? r.progress.n / r.progress.goal : 0, r.earned ? GREEN : AMBER)}
                    </Box>
                  </Box>
                )
              }),
              <Box key="pager" flexDirection="row" gap={1}>
                {slice.pages > 1
                  ? [
                      <Button key="page-up" label="▲" plain dimColor={slice.page === 0} onPress={turnPage(-1)} />,
                      <Text key="page" dimColor>{`${slice.page + 1}/${slice.pages}`}</Text>,
                      <Button key="page-down" label="▼" plain dimColor={slice.page === slice.pages - 1} onPress={turnPage(1)} />,
                    ]
                  : null}
                <Button key={`${panelKey}-cancel`} label="Cancel" plain onPress={closePanel} />
              </Box>,
            ]
          ) : (
            [
              ...actions.map((line, i) => (
                <Text key={`act-${i}`} dimColor={i > 0}>{line}</Text>
              )),
              <Text key="stats" color={ctxColor}>{stats}</Text>,
            ]
          )}
          {advice ? <Text key="advice" color={AMBER} bold>{advice}</Text> : null}
        </Box>
      </Box>
    )
  })
}
