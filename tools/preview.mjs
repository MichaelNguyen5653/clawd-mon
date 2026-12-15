// Builds preview/review.html: the band in many states, drawn with the real engine and view
// helpers, the real data files and the real sprites, so you can eyeball it without Claude Code.
//   node tools/preview.mjs        (Node 22.18+ strips the TypeScript types by itself)
// Open preview/review.html in a browser. The page is self-contained.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  DEFAULT_CONFIG,
  crackLevels,
  eggXpAt,
  boxText,
  dexView,
  execute,
  hatchLevel,
  newEntry,
  newSave,
  overview,
  progress,
  recommendation,
  rarity,
  SCENE_LEVEL,
} from '../hooks/engine.ts'
import {
  AMBER,
  COMPACT_HINT,
  GREEN,
  TRACK,
  RARITY_COLOR,
  adviceLine,
  actionsRows,
  activityLabel,
  dexRows,
  eventToast,
  hintRows,
  milestoneLine,
  contextColor,
  statsLine,
  pendingLine,
  rarityLabel,
  recolourPng,
  SCENE_OF,
  spriteSvg,
  textBar,
  titleOf,
  xpLine,
} from '../hooks/view.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const readJson = rel => JSON.parse(readFileSync(join(root, rel), 'utf8'))
const dex = { species: readJson('data/pokedex.json'), growth: readJson('data/growth.json') }
let bounds = {}
try {
  bounds = readJson('data/sprite-bounds.json')
} catch {
  console.warn('data/sprite-bounds.json missing: run node tools/sprite-bounds.mjs first (sprites uncropped)')
}
const shinyPalettes = readJson('data/shiny.json')
const cfg = DEFAULT_CONFIG
const species = id => dex.species.find(s => s.id === id)

// ---------- save states, built the way the engine builds them ----------

/** A one-entry save (plus `extraEggs` bonus eggs in the box) around `entry`. */
function saveOf(entry, { pending = 0, milestone = 0, extraEggs = 0 } = {}) {
  const base = newSave()
  const box = [{ ...base.box[0], ...entry }]
  for (let i = 0; i < extraEggs; i++) box.push(newEntry(`a${i + 2}`, 'milestone', 1))
  return { ...base, box, pending, milestone }
}

/** An egg of `id` at egg level `level`, `stage` cracks in (default: as many as that level allows). */
function egg(id, level, { chosen = false, pending = 0, stage, milestone = 0, extraEggs = 0 } = {}) {
  const h = hatchLevel(species(id))
  const [c1, c2] = crackLevels(h)
  const auto = level >= c2 ? 2 : level >= c1 ? 1 : 0
  const xp = eggXpAt(level, h) + (level < h ? (eggXpAt(level + 1, h) - eggXpAt(level, h)) * 0.35 : 0)
  return saveOf({ target: id, chosen, eggStage: stage ?? auto, xp }, { pending, milestone, extraEggs })
}

/** A hatched companion of `id` at `level`, a third of the way to the next one. */
function mon(id, level, { compacts = 0, pending = 0, fraction = 0.35, milestone = 0, extraEggs = 0, branch = null } = {}) {
  const table = dex.growth[species(id).growthRate]
  const xp = table[level] + (table[level + 1] - table[level]) * fraction
  return saveOf({ phase: 'mon', speciesId: id, xp, compacts, branch }, { pending, milestone, extraEggs })
}

// Sample session numbers, like the example in the brief.
const TOOLS = { available: 275, mcp: 13, usedNames: Array.from({ length: 13 }, (_, i) => `tool${i}`), calls: 41, seeded: true }
const AGENTS = { running: 0, total: 0 }
const stats = u => statsLine(u, TOOLS, AGENTS)

const usage = (percent, window = 1_000_000) => ({ tokens: Math.round((percent / 100) * window), window, percent })

// ---------- rendering ----------

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const pngs = new Map()
function png(key) {
  if (!pngs.has(key)) {
    try {
      pngs.set(key, readFileSync(join(root, 'assets', 'sprites', `${key}.png`)).toString('base64'))
    } catch {
      pngs.set(key, null)
    }
  }
  return pngs.get(key)
}

function view(save, u) {
  const p = progress(save, dex)
  const rec = recommendation({ percent: u?.percent, tokens: u?.tokens, window: u?.window ?? 0 }, save, cfg)
  return { p, rec, u, key: p.kind === 'egg' ? 'egg' : String(p.id) }
}

/** The shiny's PNG, as register.tsx makes it. */
const shinyPng = key => (shinyPalettes[key] ? recolourPng(png(String(key)), shinyPalettes[key]) : png(`${key}-shiny`))

/** One desktop band, laid out like register.tsx draws it. */
function desktopBand({ save, usage: u, label, hint = false, tab = 'levels', activity = null, agents = [], animate = false, part = 'day' }) {
  const { p, rec, key: plainKey } = view(save, u)
  const isShiny = p.kind === 'mon' && p.shiny
  const key = isShiny && !shinyPalettes[plainKey] ? `${plainKey}-shiny` : plainKey
  const b64 = isShiny ? shinyPng(plainKey) : png(key)
  const svg = b64
    ? spriteSvg({
        base64: b64,
        bounds: bounds[key],
        size: 80,
        animate,
        crack: p.kind === 'egg' ? p.stage : 0,
        aura: p.kind === 'mon' ? p.aura : 0,
        types: p.kind === 'mon' ? p.types : [],
        owner: p.kind === 'mon' ? { rarity: p.rarity, extras: p.extras } : undefined,
        shiny: isShiny,
        scene: p.kind === 'mon' && p.level >= SCENE_LEVEL ? part : null,
      })
    : ''
  const color = contextColor(u?.percent, cfg)
  const advice = adviceLine(rec, u, cfg)
  const bar = (fraction, fill) =>
    `<div class="bar"><i style="width:${Math.round(Math.max(0, Math.min(1, fraction)) * 100)}%;background:${fill}"></i></div>`
  const isActions = tab === 'actions'
  const milestone = milestoneLine(overview(save))
  const ctxPercent = u?.percent !== undefined ? `${u.percent}%` : '—'
  const actionRows = isActions && activity ? actionsRows(activity, agents, 3, 72) : []
  return `<div class="band">
  <div class="spr">${svg}</div>
  <div class="info">
    ${label ? `<div class="lbl">${esc(label)}</div>` : ''}
    <div class="trow"><button class="tab${isActions ? ' active' : ''}" style="opacity:${isActions ? '1' : '.5'}">Actions</button><button class="tab${!isActions ? ' active' : ''}" style="opacity:${!isActions ? '1' : '.5'}">Levels</button><span class="title">${esc(titleOf(p))}</span>${p.kind === 'mon' ? `<span class="rarity" style="background:${RARITY_COLOR[p.rarity]};color:#fff">${esc(` ${rarityLabel(p.rarity)} `)}</span>` : ''}${isActions ? `<span class="sub" style="color:${color}">${esc(ctxPercent)}</span>` : ''}<button class="hintbtn">!hint</button><span class="sub">${isActions ? '' : esc(milestone)}</span><button class="dexbtn" style="opacity:.55">dex</button></div>
    ${isActions
      ? actionRows.map(r => `<div class="sub">${esc(r)}</div>`).join('')
      : `${bar(p.fraction, GREEN)}
    <div class="sub">${esc(`${xpLine(p)} · ${pendingLine(p)}`)}</div>
    ${bar((u?.percent ?? 0) / 100, color)}
    <div class="sub" style="color:${color}">${esc(stats(u))}</div>`
    }
    ${advice ? `<div class="advice">${esc(advice)}</div>` : ''}
  </div>
  <div class="btns"><span class="sub" style="${rec.recommend ? `color:${AMBER};font-weight:600;opacity:1` : ''}">${esc(COMPACT_HINT)}</span><button class="x">×</button></div>
</div>${hint ? `<div class="help">${hintRows(cfg, 99).map(r => `<div>${esc(r)}</div>`).join('')}<button>Cancel</button></div>` : ''}`
}

/** The terminal rows for a band: text only, the sprite is a kitty-protocol Image there. */
function terminalBand({ save, usage: u, hint = false, maxRows = 12, tab = 'levels', activity = null, agents = [] }) {
  const { p, rec } = view(save, u)
  const pad = ' '.repeat(10)
  const advice = adviceLine(rec, u, cfg)
  const rarityText = p.kind === 'mon' ? ` [${rarityLabel(p.rarity)}]` : ''
  const isActions = tab === 'actions'
  const ctxPercent = u?.percent !== undefined ? `${u.percent}%` : '—'
  const milestone = milestoneLine(overview(save))
  const actionRows = isActions && activity ? actionsRows(activity, agents, 3, 72) : []
  const rows = []
  // First row: sprite, tabs, title, rarity, context/milestone, buttons
  const titleLine = `${titleOf(p)}${rarityText} ${isActions ? ctxPercent : ''} !hint dex ${COMPACT_HINT} ×`
  rows.push(`┌────────┐  Actions Levels  ${titleLine}`.slice(0, 100))
  if (isActions && activity) {
    // Actions tab: show action rows
    rows.push(`│ sprite │  ${actionRows[0] || 'Idle'}`)
    if (actionRows[1]) rows.push(`│  8x4   │  ${actionRows[1]}`)
    if (actionRows[2]) rows.push(`└────────┘  ${actionRows[2]}`)
    if (!actionRows[2]) rows.push(`└────────┘`)
  } else {
    // Levels tab: show XP and context bars
    rows.push(`│ sprite │  ${textBar(p.fraction, 20)} ${xpLine(p)}`)
    rows.push(`│  8x4   │  ${pendingLine(p)}`)
    rows.push(`└────────┘  ${textBar((u?.percent ?? 0) / 100, 20)} ${stats(u)}`)
  }
  if (advice) rows.push(`${pad}${advice}`)
  if (hint) {
    const budget = Math.max(1, maxRows - (advice ? 5 : 4) - 1)
    for (const r of hintRows(cfg, budget)) rows.push(r.length > 110 ? `${r.slice(0, 109)}…` : r)
    rows.push('[ Cancel ]')
  }
  return rows.join('\n')
}

const caterpie = 10
const SCENARIOS = [
  { caption: 'Fresh egg, Lv 1. Random species stays hidden.', bands: [{ save: egg(1, 1, { stage: 0 }), usage: usage(2, 1_000_000) }] },
  { caption: 'Egg, first crack: one crack line on the shell.', bands: [{ save: egg(25, crackLevels(hatchLevel(species(25)))[0], { pending: 240 }), usage: usage(31, 200_000) }] },
  { caption: 'Egg, second crack (about to hatch), context 65%: /compact recommended.', bands: [{ save: egg(4, crackLevels(hatchLevel(species(4)))[1], { pending: 1450 }), usage: usage(65, 200_000) }] },
  { caption: 'Egg XP at its hatch level: Ready to evolve, only a counted /compact moves it on.', bands: [{ save: egg(81, hatchLevel(species(81)), { stage: 2 }), usage: usage(30, 200_000) }] },
  { caption: 'Egg chosen with /clawd-mon choose bulbasaur: the name shows. Mid-level.', bands: [{ save: egg(1, 3, { chosen: true, pending: 180 }), usage: usage(18, 1_000_000) }] },
  { caption: 'Just hatched: Bulbasaur Lv 5.', bands: [{ save: mon(1, 5, { fraction: 0.02 }), usage: usage(4, 1_000_000) }] },
  { caption: 'Ivysaur Lv 22, 3 of 8 compacts for Venusaur.', bands: [{ save: mon(2, 22, { compacts: 3, pending: 620 }), usage: usage(38, 200_000) }] },
  { caption: 'Venusaur Lv 40, fully evolved.', bands: [{ save: mon(3, 40, { compacts: 14, pending: 90 }), usage: usage(12, 1_000_000) }] },
  { caption: 'Danger: context 85%. Red bar, pending decays 2% a turn.', bands: [{ save: mon(2, 22, { compacts: 3, pending: 1800 }), usage: usage(85, 200_000) }] },
  {
    caption: 'Egg levels differ by species: Caterpie hatches at Lv 4, Mewtwo at Lv 10 (both shown here at egg Lv 3).',
    bands: [
      { label: 'Caterpie egg (H 4), chosen', save: egg(caterpie, 3, { chosen: true }), usage: usage(30, 200_000) },
      { label: 'Mewtwo egg (H 10), chosen', save: egg(150, 3, { chosen: true }), usage: usage(30, 200_000) },
    ],
  },
  {
    caption: 'Lines: Charmander / Charmeleon / Charizard, Pikachu / Raichu, Eevee and its three branches.',
    bands: [
      { save: mon(4, 8), usage: usage(20) },
      { save: mon(5, 24, { compacts: 4 }), usage: usage(20) },
      { save: mon(6, 45, { compacts: 12 }), usage: usage(20) },
      { save: mon(25, 18, { compacts: 2 }), usage: usage(20) },
      { save: mon(26, 34, { compacts: 9 }), usage: usage(20) },
      { label: 'Eevee, Lv 28 (picks a branch with /clawd-mon branch)', save: { ...mon(133, 28, { compacts: 3 }), branch: 135 }, usage: usage(20) },
      { save: mon(134, 30, { compacts: 3 }), usage: usage(20) },
      { save: mon(135, 30, { compacts: 3 }), usage: usage(20) },
      { save: mon(136, 30, { compacts: 3 }), usage: usage(20) },
    ],
  },
]

// l..o come after a..k: l is drawn from SCENARIOS, m too; n and o are text cards.
SCENARIOS.push(
  {
    n: 'l',
    caption: 'Help open (!hint pressed): rules and commands. Cancel closes it.',
    bands: [{ save: mon(1, 12, { milestone: 3 }), usage: usage(30, 200_000), hint: true }],
    terminal: [
      { save: mon(1, 12, { milestone: 3 }), usage: usage(30, 200_000), hint: true, maxRows: 14, note: 'terminal, maxRows 14' },
      { save: mon(1, 12, { milestone: 3 }), usage: usage(30, 200_000), hint: true, maxRows: 6, note: 'terminal, maxRows 6: commands in one row' },
    ],
  },
  {
    n: 'm',
    caption: 'Bonus egg progress 24/25 and a box of 3.',
    bands: [{ save: mon(2, 22, { compacts: 3, milestone: 24, extraEggs: 2 }), usage: usage(38, 200_000) }],
  },
)

// Actions tab scenarios
const actionAgentList = [
  { id: 'ag1', name: 'researcher', type: 'agent', description: 'Gathering context', status: 'running' },
  { id: 'ag2', name: 'tester', type: 'agent', description: 'update rarity tests', status: 'running' },
  { id: 'ag3', type: 'agent', description: '', status: 'idle' },
]
const actionAgentList5 = [
  { id: 'ag1', name: 'researcher', type: 'agent', description: 'Gathering context', status: 'running' },
  { id: 'ag2', name: 'tester', type: 'agent', description: 'update rarity tests', status: 'running' },
  { id: 'ag3', type: 'agent', description: 'analyzing data', status: 'running' },
  { id: 'ag4', type: 'agent', description: 'building components', status: 'waiting' },
  { id: 'ag5', type: 'agent', description: 'reviewing changes', status: 'pending' },
]

SCENARIOS.push(
  {
    n: 's',
    caption: 'Actions tab, idle: no tasks running.',
    bands: [{ save: mon(1, 12, { milestone: 3 }), usage: usage(30, 200_000), tab: 'actions', activity: { doing: {}, busy: false, task: null, tasks: {} }, agents: [] }],
  },
  {
    n: 't',
    caption: 'Actions tab, main gathering context: shows current action and context percent.',
    bands: [{
      save: mon(2, 22, { compacts: 3, pending: 620 }),
      usage: usage(62, 200_000),
      tab: 'actions',
      activity: { doing: { '': { callId: 'c1', tool: 'Read' } }, busy: true, task: null, tasks: {} },
      agents: []
    }],
  },
  {
    n: 'u',
    caption: 'Actions tab, 3 agents: researcher gathering context, tester editing with skill, idle teammate.',
    bands: [{
      save: mon(2, 22, { compacts: 3, pending: 620 }),
      usage: usage(45, 200_000),
      tab: 'actions',
      activity: {
        doing: {
          '': { callId: 'c1', tool: 'Read' },
          'ag1': { callId: 'c2', tool: 'Read' },
          'ag2': { callId: 'c3', tool: 'Skill', skill: 'tdd-workflow' },
        },
        busy: true,
        task: null,
        tasks: {}
      },
      agents: actionAgentList
    }],
  },
  {
    n: 'v',
    caption: 'Actions tab, 5 agents: overflow shows (+N more) on the last row.',
    bands: [{
      save: mon(3, 40, { compacts: 14, pending: 90 }),
      usage: usage(28, 200_000),
      tab: 'actions',
      activity: {
        doing: {
          '': { callId: 'c0', tool: 'Bash' },
          'ag1': { callId: 'c1', tool: 'Read' },
          'ag2': { callId: 'c2', tool: 'Write' },
          'ag3': { callId: 'c3', tool: 'Bash' },
          'ag4': { callId: 'c4', tool: 'Agent', waitingOn: 'ag1' },
        },
        busy: true,
        task: null,
        tasks: {}
      },
      agents: actionAgentList5
    }],
  },
)

const boxDemo = {
  ...mon(2, 22, { compacts: 3 }),
  box: [
    { ...newSave().box[0], phase: 'mon', speciesId: 2, xp: dex.growth['medium-slow'][22] + 100, compacts: 3 },
    { ...newEntry('a2', 'evolved', 133), xp: 0 },
    { ...newEntry('a3', 'milestone', 4), xp: 700, chosen: true },
    { ...newSave().box[0], id: 'a4', phase: 'mon', speciesId: 25, xp: dex.growth.medium[31], origin: 'milestone' },
  ],
  activeId: 'a1',
}
const boxText$ = execute(boxDemo, dex, 'box', { day: '2026-10-06' }).text
const switchText = execute(boxDemo, dex, 'switch pikachu', { day: '2026-10-06' }).text
const textCards = [
  { n: 'n', caption: '/clawd-mon box, then /clawd-mon switch pikachu.', text: `> /clawd-mon box\n${boxText$}\n\n> /clawd-mon switch pikachu\n${switchText}` },
  {
    n: 'o',
    caption: 'Toasts: a new egg, a crack (neutral), a hatch.',
    text: [eventToast({ kind: 'egg', origin: 'evolved' }, dex), eventToast({ kind: 'crack', stage: 1 }, dex), eventToast({ kind: 'crack', stage: 2 }, dex), eventToast({ kind: 'hatch', speciesId: 1, rarity: rarity(dex, species(1)) }, dex)].join('\n'),
  },
]

// ---------- dex cards (p, q, r) ----------

/** The dex block as the desktop band draws it: header, a row per legendary, Cancel. */
function dexHtml(save, label) {
  const v = dexView(save, dex, cfg)
  const rows = v.rows
    .map(r => {
      const b64 = png(String(r.id))
      const svg = b64
        ? spriteSvg({ base64: b64, bounds: bounds[String(r.id)], size: 48, animate: false, silhouette: !r.earned })
        : ''
      const state = r.earned ? 'earned' : r.locked ? 'locked' : `${r.progress.n}/${r.progress.goal}`
      const frac = r.progress ? r.progress.n / r.progress.goal : 0
      return `<div class="band dexrow"><div class="spr sm">${svg}</div><div class="info"><div class="title">${esc((r.earned ? '★ ' : '') + r.name)}</div><div class="sub">${esc(r.lore)}</div><div class="sub" style="opacity:1">${esc(r.goal)}</div><div class="bar"><i style="width:${Math.round(Math.min(1, frac) * 100)}%;background:${r.earned ? GREEN : '#E0A030'}"></i></div><div class="sub">${esc(state)}</div></div></div>`
    })
    .join('')
  return `<div class="help dexhelp">${label ? `<div class="lbl">${esc(label)}</div>` : ''}<div class="title">${esc(dexRows(v, 2)[0])}</div><div class="sub">${esc(dexRows(v, 2)[1])}</div>${rows}<button>Cancel</button></div>`
}

const mixed = {
  ...mon(2, 22, { compacts: 3 }),
  dex: [1, 2, 4, 16, 25, 133, 143], // 3 starters, 4 common
  streaks: { coolDays: 9, coolDay: '2026-10-05', coolBroken: false, strike: 17 },
  lifetime: { ...newSave().lifetime, fullLines: 1 },
  legendsEarned: [],
}
// Zapdos earned at 30; the others are still below their goals, as the engine would have it.
const oneEarned = { ...mixed, legendsEarned: [145], streaks: { coolDays: 9, coolDay: '2026-10-05', coolBroken: false, strike: 30 }, lifetime: { ...mixed.lifetime, fullLines: 2 } }
const dexCards = [
  { n: 'p', caption: 'Dex view, mixed progress: silhouettes and ??? until earned; Mewtwo locked behind the birds; nothing else is listed.', save: mixed },
  { n: 'q', caption: 'Dex view, Zapdos earned: real sprite, name and star; the rest still silhouettes.', save: oneEarned },
]
const dexTerminal = s => dexRows(dexView(s, dex, cfg), 8).join('\n') + '\n[ Cancel ]'

const letters = 'abcdefghijklmnopqrstuvwxyz'
const cards = SCENARIOS.map((s, i) => {
  const panel = theme => `<div class="panel ${theme}">${s.bands.map(b => desktopBand({ ...b, tab: b.tab || 'levels', activity: b.activity || null, agents: b.agents || [] })).join('')}</div>`
  const term = (s.terminal ?? [])
    .map(
      b =>
        `<div class="pair"><pre class="panel light">${esc(`(${b.note})\n${terminalBand({ ...b, tab: b.tab || 'levels', activity: b.activity || null, agents: b.agents || [] })}`)}</pre><pre class="panel dark">${esc(`(${b.note})\n${terminalBand({ ...b, tab: b.tab || 'levels', activity: b.activity || null, agents: b.agents || [] })}`)}</pre></div>`,
    )
    .join('')
  return `<section><h2><span>${s.n ?? letters[i]}</span> ${esc(s.caption)}</h2><div class="pair">${panel('light')}${panel('dark')}</div>${term}</section>`
}).join('\n')
const dexSections = dexCards
  .map(
    c =>
      `<section><h2><span>${c.n}</span> ${esc(c.caption)}</h2><div class="pair"><div class="panel light">${desktopBand({ save: c.save, usage: usage(30, 200_000) })}${dexHtml(c.save)}</div><div class="panel dark">${desktopBand({ save: c.save, usage: usage(30, 200_000) })}${dexHtml(c.save)}</div></div><div class="pair"><pre class="panel light">${esc(dexTerminal(c.save))}</pre><pre class="panel dark">${esc(dexTerminal(c.save))}</pre></div></section>`,
  )
  .join('\n')
const extra0 = textCards
  .map(c => `<section><h2><span>${c.n}</span> ${esc(c.caption)}</h2><div class="pair"><pre class="panel light">${esc(c.text)}</pre><pre class="panel dark">${esc(c.text)}</pre></div></section>`)
  .join('\n')

const terminalScenes = [
  { save: egg(1, 1, { stage: 0 }), usage: usage(2, 1_000_000) },
  { save: mon(2, 22, { compacts: 3, pending: 620 }), usage: usage(38, 200_000) },
]
const terminal = `<section><h2><span>k</span> Terminal text rendering of a) and f). The sprite is an Image (kitty graphics); other terminals show its alt text.</h2>
<div class="pair"><pre class="panel light">${esc(terminalScenes.map(terminalBand).join('\n\n'))}</pre><pre class="panel dark">${esc(terminalScenes.map(terminalBand).join('\n\n'))}</pre></div></section>`

textCards.push({
  n: 'r',
  caption: 'Toast when a legendary egg is earned.',
  text: eventToast({ kind: 'legend', id: 145 }, dex),
})
// ---------- aura ----------

// One species per type (Magneton for steel), drawn at every tier, animated.
const AURA_IDS = [19, 4, 7, 1, 25, 144, 66, 23, 27, 74, 16, 63, 10, 92, 147, 35, 82]
const auraTile = (id, tier) => {
  const b64 = png(String(id))
  const svg = b64 ? spriteSvg({ base64: b64, bounds: bounds[String(id)], size: 80, animate: true, aura: tier, types: species(id).types }) : ''
  return `<div class="tile"><div class="spr">${svg}</div><div class="sub">${tier ? '✦'.repeat(tier) : '—'}</div></div>`
}
const auraRows = () =>
  AURA_IDS.map(
    id => `<div class="aurarow"><span class="sub">${esc(`${species(id).name} · ${species(id).types.join('/')}`)}</span>${[0, 1, 2, 3, 4].map(t => auraTile(id, t)).join('')}</div>`,
  ).join('')
// Tiers the engine picks from level: mid-stage forms by share of the stage, final forms by milestone.
const auraBands = [
  { save: mon(144, 11), usage: usage(30), label: 'Articuno Lv 11: single-stage, Lv 10 → ✦', animate: true },
  { save: mon(82, 33), usage: usage(30), label: 'Magneton Lv 33: final form, Lv 20 → ✦✦', animate: true },
  { save: mon(4, 14), usage: usage(30), label: 'Charmander Lv 14: 60% of 5→16 → ✦✦', animate: true },
  { save: mon(2, 32, { compacts: 5 }), usage: usage(30), label: 'Ivysaur Lv 32: at its evolution level, waiting on compacts → ✦✦✦', animate: true },
  { save: mon(3, 70), usage: usage(30), label: 'Venusaur Lv 70: crown → ✦✦✦✦', animate: true },
]
const auraSection = `<section><h2><span>✦</span> Aura by level (engine-picked tier), animated.</h2><div class="pair"><div class="panel light">${auraBands.map(desktopBand).join('')}</div><div class="panel dark">${auraBands.map(desktopBand).join('')}</div></div></section>
<section><h2><span>✦</span> Aura tiers 0-4 per type: glow · 3 particles · 6 (half in the second type) · gold crown.</h2><div class="pair"><div class="panel light">${auraRows()}</div><div class="panel dark">${auraRows()}</div></div></section>`

// ---------- shinies and backgrounds ----------

const shinyPair = ({ id, name }) => {
  const draw = (b64, key, shiny) => spriteSvg({ base64: b64, bounds: bounds[key] ?? bounds[id], size: 64, animate: true, shiny })
  return `<div class="tile">${draw(png(String(id)), id, false)}${draw(shinyPng(id), `${id}-shiny`, true)}<div class="sub">${esc(name)}</div></div>`
}
const SCENE_IDS = { meadow: 133, sea: 130, volcano: 6, cave: 95, storm: 25, swamp: 94, snow: 144, cosmos: 150 }
const sceneTile = (name, part) => {
  const id = SCENE_IDS[name]
  const { types } = species(id)
  return `<div class="tile">${spriteSvg({ base64: png(String(id)), bounds: bounds[id], size: 80, animate: true, aura: 2, types, scene: part })}<div class="sub">${name}</div></div>`
}
const shinyMon = (id, level) => {
  const s = mon(id, level)
  return { ...s, box: s.box.map(e => ({ ...e, shiny: true })) }
}
const sceneBands = [
  { save: shinyMon(6, 40), usage: usage(30), label: 'Shiny Charizard Lv 40', animate: true },
  { save: shinyMon(59, 40), usage: usage(30), label: 'Shiny Arcanine (its own picture)', animate: true },
  { save: mon(7, 14), usage: usage(30), label: `Squirtle Lv 14: below Lv ${SCENE_LEVEL}, no scene`, animate: true },
  { save: mon(7, 15), usage: usage(30), label: 'Squirtle Lv 15', animate: true },
  { save: shinyMon(133, 20), usage: usage(30), label: 'Shiny Eevee at night', animate: true, part: 'night' },
]
const both = html => `<div class="pair"><div class="panel light">${html}</div><div class="panel dark">${html}</div></div>`
const row = html => `<div style="display:flex;flex-wrap:wrap;gap:10px">${html}</div>`
const shinySections = `<section><h2><span>✨</span> Shinies and backgrounds in the band.</h2>${both(sceneBands.map(desktopBand).join(''))}</section>
<section><h2><span>✨</span> Scenes: day, dusk, night.</h2>${both(['day', 'dusk', 'night'].map(part => row([...new Set(Object.values(SCENE_OF))].map(n => sceneTile(n, part)).join(''))).join(''))}</section>
<section><h2><span>✨</span> Every species, normal and shiny.</h2>${both(row(dex.species.map(shinyPair).join('')))}</section>`

const extra = shinySections + '\n' + dexSections + '\n' +
  textCards
    .map(c => `<section><h2><span>${c.n}</span> ${esc(c.caption)}</h2><div class="pair"><pre class="panel light">${esc(c.text)}</pre><pre class="panel dark">${esc(c.text)}</pre></div></section>`)
    .join('\n')
void extra0

const html = `<!doctype html>
<html lang="en"><meta charset="utf-8"><title>Clawd-mon review</title>
<style>
  body { font: 14px system-ui, sans-serif; margin: 24px; background: #888; }
  h1 { font-size: 20px; } h2 { font-size: 14px; margin: 28px 0 8px; } h2 span { display: inline-block; width: 22px; height: 22px; line-height: 22px; text-align: center; border-radius: 11px; background: #222; color: #fff; margin-right: 6px; }
  .pair { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 12px; }
  .panel { min-width: 0; overflow-x: auto; padding: 14px; border-radius: 8px; display: flex; flex-direction: column; gap: 10px; }
  .panel.light { background: #fff; color: #1d1d1d; } .panel.dark { background: #1e1e1e; color: #e8e8e8; }
  .band { display: flex; align-items: center; gap: 14px; }
  .spr { width: 80px; height: 80px; flex: none; } .spr svg { display: block; }
  .info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
  .lbl { font-size: 11px; opacity: .6; } .title { font-weight: 700; } .trow { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; } .rarity { padding: 2px 8px; border-radius: 3px; font-size: 11px; font-weight: 700; }
  .tab { border: 0; padding: 0; font-size: 12px; cursor: pointer; margin-right: 4px; } .tab.active { font-weight: 700; }
  .hintbtn { border: 0; padding: 0; opacity: .55; font-size: 12px; } .dexbtn { border: 0; padding: 0; opacity: .55; font-size: 12px; cursor: pointer; } .help { font-size: 12px; opacity: .85; padding: 6px 0 0 94px; display: flex; flex-direction: column; gap: 2px; } .help button { align-self: flex-start; margin-top: 4px; } .dexhelp { padding: 8px 0 0 0; gap: 8px; } .dexrow { gap: 10px; } .spr.sm { width: 48px; height: 48px; }
  .bar { height: 6px; background: ${TRACK}; } .bar i { display: block; height: 100%; }
  .sub { opacity: .75; font-size: 12px; } .advice { color: #E0A030; font-weight: 700; font-size: 12px; }
  .btns { display: flex; gap: 6px; } button { font: inherit; padding: 4px 10px; border-radius: 4px; border: 1px solid #8886; background: transparent; color: inherit; }
  button.primary { background: #D97757; border-color: #D97757; color: #fff; } button.x { border: 0; opacity: .6; }
  pre.panel { font: 12px/1.35 ui-monospace, Consolas, monospace; margin: 0; white-space: pre; display: block; }
  .aurarow { display: flex; align-items: center; gap: 8px; } .aurarow > .sub { width: 150px; flex: none; } .tile { display: flex; flex-direction: column; align-items: center; }
</style>
<h1>Clawd-mon review (light and dark panels)</h1>
${auraSection}
${cards}
${terminal}
${extra}
</html>
`
mkdirSync(join(root, 'preview'), { recursive: true })
const out = join(root, 'preview', 'review.html')
writeFileSync(out, html)
console.log(`wrote ${out}`)
