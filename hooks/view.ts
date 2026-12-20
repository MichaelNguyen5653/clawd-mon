// Clawd-mon view helpers: the text and SVG the band shows. Pure, with type-only imports,
// so plain Node can load this file (tools/preview.mjs) as well as the plugin.

import type { ClawdMonActivity, ClawdMonAgent, ClawdMonAgents, ClawdMonTools, ClawdMonUsage } from '../types'
import type { Config, Dex, DexRow, DexView, GameEvent, Overview, Progress, Rarity, Recommendation } from './engine'

export const GREEN = '#4CAF50'
export const AMBER = '#E0A030'
export const RED = '#E5534B'
export const TRACK = '#80808040'
/** How the companion grows; the first rule in !hint. */
export const COMPACT_HINT = '/compact to level up'
/** Banner fill per tier; white text on each stays readable. */
export const RARITY_COLOR: Record<Rarity, string> = {
  starter: '#C2410C',
  common: '#6B7280',
  uncommon: '#2E7D32',
  rare: '#1D4ED8',
  legendary: '#A16207',
}

export function rarityLabel(r: Rarity): string {
  return r[0]!.toUpperCase() + r.slice(1)
}
/** Sprite PNGs are drawn on a square canvas of this many pixels. */
export const CANVAS_PX = 96

export type Box = readonly [x: number, y: number, w: number, h: number]

// ---------- numbers and text ----------

function trim(s: string): string {
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s
}

/** 23000 -> "23K", 124300 -> "124.3K", 1000000 -> "1M", 1500000 -> "1.5M". */
export function formatTokens(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '—'
  if (n >= 1_000_000) return `${trim((n / 1_000_000).toFixed(1))}M`
  if (n >= 1000) {
    const k = trim((n / 1000).toFixed(1))
    return k === '1000' ? '1M' : `${k}K`
  }
  return String(Math.round(n))
}

export function contextLine(usage: ClawdMonUsage | null): string {
  if (usage === null) return 'Context: no reading yet'
  const window = usage.window > 0 ? formatTokens(usage.window) : '—'
  if (usage.percent === undefined || usage.tokens === undefined) return `Context n/a · — / ${window}`
  return `Context ${usage.percent}% · ${formatTokens(usage.tokens)} / ${window}`
}

/** What this session did with tools: distinct tools used, and calls. */
export function toolsLabel(t: ClawdMonTools): string {
  return `Tools ${t.usedNames.length} used · ${t.calls} calls`
}

/** The agents column's header: a robot and how many agents run now. */
export function agentsLabel(a: ClawdMonAgents): string {
  return a.running === null ? '🤖 n/a' : `🤖 ${a.running} running`
}

/** The one-line session readout under the agents: context and tools (agents head that column). */
export function statsLine(usage: ClawdMonUsage | null, tools: ClawdMonTools): string {
  return [contextLine(usage), toolsLabel(tools)].join(' · ')
}

export function contextColor(percent: number | undefined, cfg: Pick<Config, 'recommendPercent' | 'dangerPercent'>): string {
  if (percent === undefined) return GREEN
  if (percent >= cfg.dangerPercent) return RED
  if (percent >= cfg.recommendPercent) return AMBER
  return GREEN
}

export function textBar(fraction: number, width: number): string {
  const filled = Math.round(Math.max(0, Math.min(1, fraction)) * width)
  return '█'.repeat(filled) + '░'.repeat(width - filled)
}

export function titleOf(p: Progress): string {
  const star = p.legendary ? ' ★' : ''
  if (p.kind === 'egg') return `Egg Lv ${p.level}${p.targetName ? ` (${p.targetName})` : ''}${star}`
  return `${p.name} Lv ${p.level}${star}${p.shiny ? ' ✨' : ''}${p.aura > 0 ? ` ${'✦'.repeat(p.aura)}` : ''}`
}

export function xpLine(p: Progress): string {
  if (p.kind === 'egg') {
    // Full: only a counted compact moves it on now. Which stage comes next stays a surprise.
    return p.need > 0 ? `XP ${Math.floor(p.into)}/${Math.floor(p.need)}` : 'Ready to evolve'
  }
  return `XP ${Math.floor(p.into)}/${Math.floor(p.need)}`
}

export function pendingLine(p: Progress): string {
  return `Pending +${Math.floor(p.pending)} XP`
}

/** Under the XP bar: how far the next evolution is. '' for an egg, which keeps its next stage a surprise. */
export function evolveLine(p: Progress): string {
  if (p.kind === 'egg') return ''
  if (!p.next) return 'Fully evolved'
  return `${p.compacts}/${p.next.compactsNeeded} compacts → ${p.next.name} (Lv ${p.next.level})`
}

// ---------- name plate and XP bar ----------

/** The name on the plate: species, or Egg with a chosen target; ★ for a legendary, ✨ for a shiny. Level and aura are drawn apart. */
export function nameOf(p: Progress): string {
  const marks = `${p.legendary ? ' ★' : ''}${p.kind === 'mon' && p.shiny ? ' ✨' : ''}`
  if (p.kind === 'egg') return `Egg${p.targetName ? ` (${p.targetName})` : ''}${marks}`
  return `${p.name}${marks}`
}

/** One ✦ per aura tier, where a status screen puts the gender mark; '' below tier 1 and on an egg. */
export function auraMarks(p: Progress): string {
  return p.kind === 'mon' && p.aura > 0 ? '✦'.repeat(p.aura) : ''
}

/** The ✦ marks take the aura's own colour: the first type's theme. */
export function auraColor(p: Progress): string {
  return (p.kind === 'mon' && AURA_THEMES[p.types[0] ?? '']?.color) || GOLD
}

/** The numbers under the bar, like a status screen's HP: into/need, or Ready to evolve on a full egg. */
export function xpNumbers(p: Progress): string {
  if (p.kind === 'egg' && p.need <= 0) return 'Ready to evolve'
  return `${Math.floor(p.into)}/${Math.floor(p.need)}`
}

export const BAR_PX = 234
export const BAR_HEIGHT = 22
/** The bars' shell: dark on both themes, as a status screen draws it. */
export const BAR_SHELL = '#2F3438'
/** The XP strip's one colour. */
export const XP_BLUE = '#2D7DD2'

type FiveHour = ClawdMonUsage['fiveHour']

/** HP left, 0-100: what the 5-hour window has not used. Undefined with no reading. */
export function hpLeft(fiveHour: FiveHour): number | undefined {
  const used = fiveHour?.percentUsed
  if (typeof used !== 'number' || !Number.isFinite(used)) return undefined
  return 100 - Math.max(0, Math.min(100, used))
}

/** Green above half, orange down to just over 10, red at 10 and below; no reading is a fresh, green window. */
export function hpColor(hp: number | undefined): string {
  if (hp === undefined || hp > 50) return GREEN
  return hp > 10 ? AMBER : RED
}

const escXml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** 3:40 PM, in this machine's local time. */
function clockTime(d: Date): string {
  const h = d.getHours()
  return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

/** The HP bar's alt text (the plate shows no HP numbers). */
export function hpAlt(fiveHour: FiveHour): string {
  const hp = hpLeft(fiveHour)
  if (hp === undefined || !fiveHour) return '5-hour limit usage: no reading'
  const parts = [`HP ${Math.round(hp)}%`, `5-hour limit usage ${Math.round(100 - hp)}%`]
  const reset = fiveHour.resetsAt ? new Date(fiveHour.resetsAt) : null
  if (reset && Number.isFinite(reset.getTime())) parts.push(`resets ${clockTime(reset)}`)
  return parts.join(' · ')
}

/** The terminal XP strip: heavy line for the fill, light line for the rest, as [fill, rest]. */
export function thinBar(fraction: number, width: number): [string, string] {
  const f = Math.max(0, Math.min(1, Number.isFinite(fraction) ? fraction : 0))
  const filled = Math.round(f * width)
  return ['━'.repeat(filled), '─'.repeat(width - filled)]
}

/**
 * The plate's bars as a status screen draws them: one dark rounded shell, a tag column with an amber HP over a
 * small XP, the HP track (5-hour window left, in its colour) and under it a thin blue XP track.
 * `hp` undefined (no reading) draws a full green bar. `titles` become hover tooltips on each bar's half (drawn
 * with the Svg's `isInteractive`): the HP half covers the HP tag and track, the XP half the XP tag and strip.
 */
export function hpXpBarSvg(
  hp: number | undefined,
  xp: number,
  width = BAR_PX,
  height = BAR_HEIGHT,
  titles: { hp?: string; xp?: string } = {},
): string {
  const h = hp === undefined ? 100 : Math.max(0, Math.min(100, Number.isFinite(hp) ? hp : 0))
  const x = Math.max(0, Math.min(1, Number.isFinite(xp) ? xp : 0))
  const pad = 3
  const tag = 30
  const gap = 2
  const trackW = width - tag - pad
  const inner = height - 2 * pad - gap
  const hpH = r1((inner * 5) / 7)
  const xpH = r1(inner - hpH)
  const xpY = r1(pad + hpH + gap)
  const font = 'system-ui,-apple-system,Segoe UI,sans-serif'
  const rect = (bar: string, y: number, w: number, hh: number, fill: string) =>
    `<rect data-bar="${bar}" x="${tag}" y="${y}" width="${w}" height="${hh}" rx="${r1(Math.min(w, hh) / 2)}" fill="${fill}"/>`
  const hpW = r1((trackW * h) / 100)
  const xpW = r1(trackW * x)
  // Each half is a group with a transparent hit area, so its tooltip shows anywhere over that half.
  const split = r1(pad + hpH + gap / 2)
  const title = (t: string | undefined) => (t ? `<title>${escXml(t)}</title>` : '')
  const hit = (y: number, hh: number) => `<rect x="0" y="${y}" width="${width}" height="${hh}" fill="transparent"/>`
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="7" fill="${BAR_SHELL}" stroke="#1C1F22"/>` +
    `<g data-bar="hp">${title(titles.hp)}${hit(0, split)}` +
    `<text x="${tag / 2}" y="${r1(pad + hpH / 2)}" dy="0.36em" text-anchor="middle" font-family="${font}" font-size="10" font-weight="800" letter-spacing="0.5" fill="${AMBER}">HP</text>` +
    rect('hp-track', pad, trackW, hpH, TRACK) +
    (hpW > 0 ? rect('hp-fill', pad, hpW, hpH, hpColor(h)) : '') +
    `</g>` +
    `<g data-bar="xp">${title(titles.xp)}${hit(split, r1(height - split))}` +
    `<text x="${tag / 2}" y="${r1(xpY + xpH / 2)}" dy="0.36em" text-anchor="middle" font-family="${font}" font-size="5.5" font-weight="700" fill="${AMBER}">XP</text>` +
    rect('xp-track', xpY, trackW, xpH, TRACK) +
    (xpW > 0 ? rect('xp-fill', xpY, xpW, xpH, XP_BLUE) : '') +
    `</g>` +
    `</svg>`
  )
}

/** The advice row under the bars; '' when there is nothing to say. */
export function adviceLine(
  rec: Recommendation,
  usage: ClawdMonUsage | null,
  cfg: Pick<Config, 'dangerPercent'>,
): string {
  if (!rec.recommend) return ''
  const percent = usage?.percent
  if (percent !== undefined && percent >= cfg.dangerPercent) {
    return `/compact recommended: pending XP decays 2% a turn at ${percent}%`
  }
  if (rec.reason === 'projected') return '/compact recommended: context is filling fast'
  return `/compact recommended: context at ${percent}%`
}

export function eventToast(ev: GameEvent, dex: Dex): string {
  const name = (id: number) => dex.species.find(s => s.id === id)?.name ?? `#${id}`
  switch (ev.kind) {
    case 'levelup':
      return `Level up: Lv ${ev.level}`
    case 'crack':
      return 'The egg is cracking'
    case 'egg':
      return 'A new egg arrived — /clawd-mon switch to hatch it'
    case 'legend':
      return 'A legendary egg arrived ★ — /clawd-mon switch to hatch it'
    case 'hatch':
      return `${ev.shiny ? '✨ Shiny! ' : ''}The egg hatched: ${name(ev.speciesId)} (${rarityLabel(ev.rarity)})!`
    case 'evolve':
      return `${name(ev.from)} evolved into ${name(ev.to)}!`
    case 'aura':
      return `The aura grows ${'✦'.repeat(ev.tier)}`
  }
}

/** Dim row beside the title: progress to the next bonus egg, and the box size once it holds more than one. */
export function milestoneLine(o: Overview): string {
  return `New egg (${o.milestone}/${o.goal})${o.boxCount > 1 ? ` · Box ${o.boxCount}` : ''}`
}

// ---------- actions tab ----------

const CONTEXT_TOOLS = new Set(['Read', 'Grep', 'Glob', 'LSP', 'ToolSearch'])
const EDIT_TOOLS = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit'])
const SHELL_TOOLS = new Set(['Bash', 'PowerShell', 'Monitor'])
const WEB_TOOLS = new Set(['WebSearch', 'WebFetch'])
const PLAN_TOOLS = new Set(['TodoWrite', 'TaskCreate', 'TaskUpdate', 'TaskList', 'TaskGet'])
/** Agent statuses that still get a row. */
const LIVE = new Set<ClawdMonAgent['status']>(['pending', 'running', 'waiting', 'idle'])

/** A tool call in flight, as a few words of what the loop is doing. */
export function activityLabel(tool: string, skill?: string): string {
  if (tool === 'Skill') return `Using ${skill || 'a'} skill`
  if (CONTEXT_TOOLS.has(tool)) return 'Gathering context'
  if (EDIT_TOOLS.has(tool)) return 'Editing files'
  if (SHELL_TOOLS.has(tool)) return 'Running commands'
  if (WEB_TOOLS.has(tool) || tool.startsWith('mcp__')) return 'Researching'
  if (tool === 'Agent' || tool === 'Task') return 'Delegating to agents'
  if (PLAN_TOOLS.has(tool)) return 'Planning'
  return `Using ${tool}`
}

function clip(s: string, width: number): string {
  return s.length <= width ? s : `${s.slice(0, Math.max(0, width - 1)).trimEnd()}…`
}

function lowerFirst(s: string): string {
  return s ? s[0]!.toLowerCase() + s.slice(1) : s
}

/**
 * The agents column: "Current action - ..." then one row per live agent, at most `budget` rows,
 * each clipped to `width`. Agents past the budget fold into "(+N more)" on the last row.
 */
export function actionsRows(act: ClawdMonActivity, agents: ClawdMonAgent[], budget: number, width: number): string[] {
  const live = agents.filter(a => LIVE.has(a.status))
  const waitingOn = (id: string) => {
    const n = live.findIndex(a => a.id === id) + 1
    return n > 0 ? `Waiting on Agent ${n}` : 'Waiting on an agent'
  }
  const own = act.doing['']
  const main =
    act.task ?? (own?.waitingOn ? waitingOn(own.waitingOn) : own ? activityLabel(own.tool, own.skill) : act.busy ? 'Thinking' : 'Idle')
  const agentRow = (a: ClawdMonAgent, i: number) => {
    const d = act.doing[a.id]
    const what = d?.waitingOn
      ? waitingOn(d.waitingOn)
      : d?.tool === 'Skill'
        ? `${activityLabel('Skill', d.skill)}${a.description ? ` to ${lowerFirst(a.description)}` : ''}`
        : d
          ? `${activityLabel(d.tool)}${a.description ? ` · ${a.description}` : ''}`
          : a.status === 'idle' || a.status === 'waiting'
            ? 'Waiting'
            : a.status === 'pending'
              ? 'Starting'
              : a.description || 'Working'
    return `Agent ${i + 1} - ${a.name ? `${a.name} - ` : ''}${what}`
  }
  const rows = [`Current action - ${main}`, ...live.map(agentRow)]
  const keep = Math.max(1, budget)
  if (rows.length <= keep) return rows.map(r => clip(r, width))
  const more = ` (+${rows.length - keep} more)`
  return rows.slice(0, keep).map((r, i) => (i === keep - 1 ? `${clip(r, width - more.length)}${more}` : clip(r, width)))
}

// ---------- in-band help ----------

/** What the help says, without level spoilers. */
export function hintRules(cfg: Pick<Config, 'dangerPercent'>): string[] {
  return [
    `${COMPACT_HINT}: it applies pending XP. Only compacts at 40%+ context count.`,
    `Pending XP decays 2%/turn at ${cfg.dangerPercent}%+ context.`,
    'Only the active Pokémon or egg gains XP.',
    'New egg: fully evolve the active one, or every 15 counted compacts.',
  ]
}

export const HINT_COMMANDS: readonly string[] = [
  '/clawd-mon show: draw the band',
  '/clawd-mon hide: hide it (× too)',
  '/clawd-mon hint: open this help',
  '/clawd-mon dex: your catalog, legendaries included',
  '/clawd-mon status: active, box, totals',
  '/clawd-mon box: list your Pokémon and eggs',
  '/clawd-mon switch <name|#>: make one active',
  '/clawd-mon release <name|#> confirm: remove one',
  '/clawd-mon choose <name>: pick the starter egg (starter only)',
  '/clawd-mon branch <name>: pick an evolution',
  '/clawd-mon reset-all confirm: wipe everything',
]

/** All commands on one row, for tight spaces. */
export const HINT_COMMANDS_ONE_ROW =
  'show · hide · hint · dex · status · box · switch <name|#> · release <name|#> confirm · choose <name> (starter only) · branch <name> · reset-all confirm'

/**
 * The help rows that fit in `budget` rows (Cancel is drawn apart and always stays).
 * Roomy: rules, then one command per row. Tight: commands collapse to one row. Tighter: that
 * row comes first and rules are dropped from the end.
 */
export function hintRows(cfg: Pick<Config, 'dangerPercent'>, budget: number): string[] {
  const rules = hintRules(cfg)
  const full = [...rules, ...HINT_COMMANDS]
  if (budget >= full.length) return full
  const compact = [...rules, `Commands: ${HINT_COMMANDS_ONE_ROW}`]
  if (budget >= compact.length) return compact
  if (budget <= 0) return []
  return [`Commands: ${HINT_COMMANDS_ONE_ROW}`, ...rules].slice(0, budget)
}

// ---------- dex ----------

/** One legendary as a single text row, for chat and the terminal. */
export function dexRowLine(r: DexRow): string {
  const state = r.earned ? 'earned' : r.locked ? 'locked' : `${r.progress?.n ?? 0}/${r.progress?.goal ?? 0}`
  return `${r.earned ? '★ ' : ''}${r.name} · ${r.lore} · ${r.goal} · ${state}`
}

/** Header and counts line, then as many legendary rows as fit in `budget` rows (the first two always stay). */
export function dexRows(v: DexView, budget: number): string[] {
  const header = `Dex ${v.caught}/${v.total} · ★ ${v.legendsOwned}/${v.legendsTotal}${v.shinies > 0 ? ` · ✨ ${v.shinies}` : ''}`
  const counts =
    `Starters ${v.starters.n}/${v.starters.total} · Common ${v.common.n}/${v.common.total} · ` +
    `Uncommon ${v.uncommon.n}/${v.uncommon.total} · Rare ${v.rare.n}/${v.rare.total}`
  return [header, counts, ...v.rows.map(dexRowLine)].slice(0, Math.max(2, budget))
}

// ---------- help and dex pages ----------

/** Rows a text wraps to in `columns` cells. */
export function wrappedRows(text: string, columns: number): number {
  return Math.max(1, Math.ceil(text.length / Math.max(1, columns)))
}

/**
 * Splits items of these heights into pages of at most `budget` rows (an item taller than that gets its
 * own page) and returns the slice of the page asked for, clamped to the ones there are.
 */
export function pageSlice(heights: readonly number[], budget: number, page: number): { from: number; to: number; page: number; pages: number } {
  const starts = [0]
  let used = 0
  heights.forEach((h, i) => {
    if (used > 0 && used + h > budget) {
      starts.push(i)
      used = 0
    }
    used += h
  })
  const at = Math.max(0, Math.min(starts.length - 1, page))
  return { from: starts[at] ?? 0, to: starts[at + 1] ?? heights.length, page: at, pages: starts.length }
}

// ---------- sprite ----------

/** viewBox [x, y, side, side]: the content box padded to a square, plus 2 px a side. */
export function spriteViewBox(bounds: Box | null | undefined): [number, number, number, number] {
  if (!bounds) return [0, 0, CANVAS_PX, CANVAS_PX]
  const [x, y, w, h] = bounds
  const side = Math.max(w, h) + 4
  return [Math.round(x + w / 2 - side / 2), Math.round(y + h / 2 - side / 2), side, side]
}

/** The aura is laid out round a box this many times smaller than the sprite's viewBox, so it fits inside it. */
export const AURA_FIT = 1.4

/** The box the aura is laid out round: the viewBox square shrunk by AURA_FIT about its centre. */
function auraBox(bounds: Box | null | undefined): Box {
  const [vx, vy, side] = spriteViewBox(bounds)
  const inner = side / AURA_FIT
  return [vx + (side - inner) / 2, vy + (side - inner) / 2, inner, inner]
}

// ---------- aura ----------

export type AuraShape = 'dot' | 'bubble' | 'leaf' | 'spark' | 'flake' | 'ring' | 'streak' | 'diamond' | 'star' | 'wisp'
export type AuraMotion = 'rise' | 'fall' | 'drift' | 'flicker' | 'orbit' | 'pulse' | 'feet' | 'sway' | 'fade' | 'twinkle'
export type AuraTheme = { color: string; shape: AuraShape; motion: AuraMotion }

/** Aura look per type: the first type themes the glow and particles, the second tints half of the charged ones. */
export const AURA_THEMES: Record<string, AuraTheme> = {
  normal: { color: '#E8DFC0', shape: 'star', motion: 'twinkle' },
  fire: { color: '#FF7A1A', shape: 'dot', motion: 'rise' },
  water: { color: '#3B9BFF', shape: 'bubble', motion: 'rise' },
  grass: { color: '#4CC94C', shape: 'leaf', motion: 'drift' },
  electric: { color: '#FFD60A', shape: 'spark', motion: 'flicker' },
  ice: { color: '#9FE7FF', shape: 'flake', motion: 'fall' },
  fighting: { color: '#E0533D', shape: 'ring', motion: 'pulse' },
  poison: { color: '#B45CE6', shape: 'bubble', motion: 'rise' },
  ground: { color: '#D9A55B', shape: 'dot', motion: 'feet' },
  flying: { color: '#B9D7F2', shape: 'streak', motion: 'sway' },
  psychic: { color: '#FF6FB5', shape: 'ring', motion: 'orbit' },
  bug: { color: '#A6E22E', shape: 'dot', motion: 'orbit' },
  rock: { color: '#A8A29E', shape: 'diamond', motion: 'orbit' },
  ghost: { color: '#8B6FE8', shape: 'wisp', motion: 'fade' },
  dragon: { color: '#6D5BFF', shape: 'diamond', motion: 'orbit' },
  steel: { color: '#B8C4D0', shape: 'diamond', motion: 'twinkle' },
  fairy: { color: '#FFA6D9', shape: 'star', motion: 'twinkle' },
}
const GOLD = '#F5C542'

/** Seconds per loop of each motion. */
const MOTION_SECONDS: Record<AuraMotion, number> = {
  rise: 2.6, fall: 3.2, drift: 3.6, flicker: 1.2, orbit: 6, pulse: 2, feet: 1.6, sway: 2.4, fade: 3, twinkle: 1.8,
}

// Particle moves read their distance (--d) and orbit centre from inline style, so one keyframe set fits any sprite.
const AURA_CSS =
  '.au-halo{animation:au-breathe 3s ease-in-out infinite}' +
  '@keyframes au-breathe{0%,100%{opacity:.7}50%{opacity:1}}' +
  '.au-rise{animation:au-rise 2.6s linear infinite}' +
  '@keyframes au-rise{0%{transform:translate(0,0);opacity:0}25%{opacity:1}100%{transform:translate(0,var(--d));opacity:0}}' +
  '.au-fall{animation:au-fall 3.2s linear infinite}' +
  '@keyframes au-fall{0%{transform:translate(0,0);opacity:0}25%{opacity:1}100%{transform:translate(0,var(--d));opacity:0}}' +
  '.au-drift{animation:au-drift 3.6s ease-in-out infinite}' +
  '@keyframes au-drift{0%{transform:translate(0,0) rotate(0);opacity:0}25%{opacity:1}100%{transform:translate(var(--dx),var(--d)) rotate(90deg);opacity:0}}' +
  '.au-flicker{animation:au-flicker 1.2s steps(2) infinite}' +
  '@keyframes au-flicker{0%,100%{opacity:1}50%{opacity:.15}}' +
  '.au-orbit{animation:au-orbit 6s linear infinite}' +
  '@keyframes au-orbit{to{transform:rotate(360deg)}}' +
  '.au-pulse{transform-box:fill-box;transform-origin:center;animation:au-pulse 2s ease-out infinite}' +
  '@keyframes au-pulse{0%{transform:scale(.5);opacity:1}100%{transform:scale(1.6);opacity:0}}' +
  '.au-feet{animation:au-feet 1.6s ease-in-out infinite}' +
  '@keyframes au-feet{0%,100%{transform:translate(0,0);opacity:.4}50%{transform:translate(0,var(--d));opacity:1}}' +
  '.au-sway{animation:au-sway 2.4s ease-in-out infinite}' +
  '@keyframes au-sway{0%{transform:translate(0,0);opacity:0}50%{opacity:1}100%{transform:translate(var(--d),0);opacity:0}}' +
  '.au-fade{animation:au-fade 3s ease-in-out infinite}' +
  '@keyframes au-fade{0%,100%{transform:translate(0,0);opacity:0}50%{transform:translate(0,var(--d));opacity:.9}}' +
  '.au-twinkle{transform-box:fill-box;transform-origin:center;animation:au-twinkle 1.8s ease-in-out infinite}' +
  '@keyframes au-twinkle{0%,100%{transform:scale(.4);opacity:.3}50%{transform:scale(1);opacity:1}}' +
  '.au-shoot{animation:au-shoot 6s linear infinite}' +
  '@keyframes au-shoot{0%{transform:translate(0,0);opacity:0}3%{opacity:1}22%,100%{transform:translate(var(--dx),var(--d));opacity:0}}' +
  '.au-sweep{animation:au-sweep 4s ease-in-out infinite}' +
  '@keyframes au-sweep{0%{transform:translate(0,0)}35%,100%{transform:translate(var(--dx),0)}}' +
  '@media (prefers-reduced-motion: reduce){.au-halo,.au-p{animation:none}.au-sweep{display:none}}'

const r1 = (n: number) => Math.round(n * 10) / 10

/** One particle of `shape` centred on (x, y), about 2s across. */
function particleShape(shape: AuraShape, x: number, y: number, s: number, c: string): string {
  const w = r1(Math.max(0.6, s * 0.3))
  switch (shape) {
    case 'dot':
      return `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(s * 0.5)}" fill="${c}"/>`
    case 'bubble':
      return `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(s * 0.6)}" fill="none" stroke="${c}" stroke-width="${w}"/>`
    case 'leaf':
      return `<ellipse cx="${r1(x)}" cy="${r1(y)}" rx="${r1(s * 0.75)}" ry="${r1(s * 0.35)}" fill="${c}" transform="rotate(-30 ${r1(x)} ${r1(y)})"/>`
    case 'spark':
      return (
        `<polyline points="${r1(x - s * 0.6)},${r1(y - s)} ${r1(x + s * 0.2)},${r1(y - s * 0.1)} ` +
        `${r1(x - s * 0.2)},${r1(y + s * 0.1)} ${r1(x + s * 0.6)},${r1(y + s)}" fill="none" stroke="${c}" stroke-width="${w}"/>`
      )
    case 'flake': {
      const d = r1(s * 0.7)
      return (
        `<path d="M${r1(x - s)} ${r1(y)}h${r1(2 * s)}M${r1(x)} ${r1(y - s)}v${r1(2 * s)}` +
        `M${r1(x - d)} ${r1(y - d)}l${r1(2 * d)} ${r1(2 * d)}M${r1(x + d)} ${r1(y - d)}l${r1(-2 * d)} ${r1(2 * d)}" ` +
        `stroke="${c}" stroke-width="${r1(w * 0.7)}"/>`
      )
    }
    case 'ring':
      return `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(s * 0.9)}" fill="none" stroke="${c}" stroke-width="${w}"/>`
    case 'streak':
      return `<line x1="${r1(x - s * 1.5)}" y1="${r1(y)}" x2="${r1(x + s * 1.5)}" y2="${r1(y)}" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>`
    case 'diamond':
      return `<polygon points="${r1(x)},${r1(y - s)} ${r1(x + s * 0.6)},${r1(y)} ${r1(x)},${r1(y + s)} ${r1(x - s * 0.6)},${r1(y)}" fill="${c}"/>`
    case 'star': {
      const k = s * 0.25
      const pts = [[0, -s], [k, -k], [s, 0], [k, k], [0, s], [-k, k], [-s, 0], [-k, -k]]
      return `<polygon points="${pts.map(([dx, dy]) => `${r1(x + dx!)},${r1(y + dy!)}`).join(' ')}" fill="${c}"/>`
    }
    case 'wisp':
      return `<ellipse cx="${r1(x)}" cy="${r1(y)}" rx="${r1(s * 0.4)}" ry="${r1(s * 0.85)}" fill="${c}" opacity=".8"/>`
  }
}

/** Who wears the aura, beyond its tier: the rarity picks a signature, the level earns extras. */
export type AuraOwner = { rarity?: Rarity; extras?: { shooting: number; twinkle: number } }

/**
 * The aura round a sprite of content box `bounds`, for tier 0-4, drawn inside the sprite's own viewBox:
 * `under` goes behind the sprite (the glow), `over` in front (particles), `css` animates them (empty when still).
 * 1 glow · 2 + 3 particles · 3 brighter, 6 particles (half in the second type) · 4 the crown: a gold ring of sparkles.
 * On top, at every tier: the rarity's signature (see rarityLayer) and the level's shooting stars and twinkles.
 */
export function auraOverlay(
  bounds: Box | null | undefined,
  tier: number,
  types: readonly string[],
  animate: boolean,
  owner: AuraOwner = {},
): { under: string; over: string; css: string } {
  const { rarity, extras = { shooting: 0, twinkle: 0 } } = owner
  if (tier <= 0 && rarity === undefined && extras.shooting + extras.twinkle === 0) return { under: '', over: '', css: '' }
  const [bx, by, bw, bh] = auraBox(bounds)
  const cx = bx + bw / 2
  const cy = by + bh / 2
  const theme = AURA_THEMES[types[0] ?? ''] ?? AURA_THEMES.normal!
  const second = types[1] !== undefined ? AURA_THEMES[types[1]] : undefined
  const glow = tier >= 3 ? 0.8 : 0.6

  // The id names its colour and strength: several sprites on one page then never borrow another's glow.
  const id = `au-${theme.color.slice(1)}-${glow * 10}`
  const under =
    tier <= 0
      ? ''
      : `<defs><radialGradient id="${id}"><stop offset="0" stop-color="${theme.color}" stop-opacity="${glow}"/>` +
        `<stop offset="1" stop-color="${theme.color}" stop-opacity="0"/></radialGradient></defs>` +
        `<ellipse class="au-halo" cx="${r1(cx)}" cy="${r1(cy)}" rx="${r1(bw * 0.68)}" ry="${r1(bh * 0.68)}" fill="url(#${id})"/>`

  const s = Math.max(2, Math.max(bw, bh) / 10)
  const count = tier >= 3 ? 6 : tier === 2 ? 3 : 0
  const parts: string[] = []
  for (let i = 0; i < count; i++) {
    const t = i % 2 === 1 && second ? second : theme
    parts.push(particle(t, i, count, s, [bx, by, bw, bh], cx, cy, animate))
  }
  if (tier >= 4) {
    // Crown: a thin gold ring and four sparkles on the diagonals.
    parts.push(
      `<ellipse cx="${r1(cx)}" cy="${r1(cy)}" rx="${r1(bw * 0.62)}" ry="${r1(bh * 0.62)}" fill="none" ` +
        `stroke="${GOLD}" stroke-width="${r1(Math.max(0.6, s * 0.25))}" opacity=".7"/>`,
    )
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2
      const x = cx + Math.cos(a) * bw * 0.62
      const y = cy + Math.sin(a) * bh * 0.62
      const delay = animate ? ` style="animation-delay:-${r1(i * 0.45)}s"` : ''
      parts.push(`<g class="au-p${animate ? ' au-twinkle' : ''}"${delay}>${particleShape('star', x, y, s * 1.2, GOLD)}</g>`)
    }
  }
  const feet = (bounds ?? [0, 0, CANVAS_PX, CANVAS_PX])[1] + (bounds ?? [0, 0, CANVAS_PX, CANVAS_PX])[3]
  if (rarity !== undefined) parts.push(rarityLayer(rarity, [bx, by, bw, bh], feet, s, animate))
  parts.push(extrasLayer(extras, [bx, by, bw, bh], s, animate))
  return { under, over: parts.join(''), css: animate ? AURA_CSS : '' }
}

const STARLIGHT = '#FFF4C2'
/** Seconds per round of shooting stars: more stars fire more often, never all at once. */
const SHOOT_SECONDS = 6

/** Shooting stars (one per 10 levels) crossing down-left, and twinkles (one per 5 between) round the edge. */
function extrasLayer(extras: { shooting: number; twinkle: number }, [bx, by, bw, bh]: Box, s: number, animate: boolean): string {
  const out: string[] = []
  for (let i = 0; i < extras.shooting; i++) {
    const x = bx + bw * (0.25 + ((i * 0.37) % 1) * 0.85)
    const y = by - bh * 0.05
    const t = s * 2.2
    const star =
      `<line x1="${r1(x)}" y1="${r1(y)}" x2="${r1(x + t)}" y2="${r1(y - t)}" stroke="${STARLIGHT}" ` +
      `stroke-width="${r1(Math.max(0.5, s * 0.22))}" stroke-linecap="round" opacity=".8"/>` +
      `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(s * 0.35)}" fill="${STARLIGHT}"/>`
    const motion = animate
      ? ` au-shoot" style="--dx:${r1(-bw * 0.5)}px;--d:${r1(bh * 0.5)}px;animation-delay:-${r1((i / extras.shooting) * SHOOT_SECONDS)}s`
      : ''
    out.push(`<g class="au-p${motion}">${star}</g>`)
  }
  for (let i = 0; i < extras.twinkle; i++) {
    const a = i * 2.4 - Math.PI / 3
    const x = bx + bw / 2 + Math.cos(a) * bw * 0.72
    const y = by + bh / 2 + Math.sin(a) * bh * 0.72
    const delay = animate ? ` style="animation-delay:-${r1(i * 0.5)}s"` : ''
    out.push(`<g class="au-p${animate ? ' au-twinkle' : ''}"${delay}>${particleShape('star', x, y, s * 0.55, STARLIGHT)}</g>`)
  }
  return out.join('')
}

/**
 * Every rarity has a signature, so every Pokémon gets some love from the start:
 * common two silver twinkles · starter an orange spark circling it · uncommon a green ring pulsing at its feet ·
 * rare a blue sparkle (plus the shine across the sprite, see spriteSvg) · legendary five rainbow glints.
 */
function rarityLayer(rarity: Rarity, [bx, by, bw, bh]: Box, feet: number, s: number, animate: boolean): string {
  const cx = bx + bw / 2
  const cy = by + bh / 2
  const twinkle = (x: number, y: number, size: number, c: string, delay: number) =>
    `<g class="au-p${animate ? ' au-twinkle' : ''}"${animate ? ` style="animation-delay:-${delay}s"` : ''}>${particleShape('star', x, y, size, c)}</g>`
  switch (rarity) {
    case 'common':
      return twinkle(bx + bw * 0.05, by + bh * 0.1, s * 0.7, '#D9DEE5', 0) + twinkle(bx + bw * 0.95, by + bh * 0.85, s * 0.7, '#D9DEE5', 0.9)
    case 'starter':
      return (
        `<g class="au-p${animate ? ' au-orbit' : ''}"${animate ? ` style="transform-origin:${r1(cx)}px ${r1(cy)}px;animation-duration:4s"` : ''}>` +
        `<circle cx="${r1(cx)}" cy="${r1(by - bh * 0.02)}" r="${r1(s * 0.45)}" fill="#FF8A3D"/></g>`
      )
    case 'uncommon':
      return (
        `<g class="au-p${animate ? ' au-pulse' : ''}"${animate ? ' style="animation-duration:2.4s"' : ''}>` +
        `<ellipse cx="${r1(cx)}" cy="${r1(feet - s * 0.2)}" rx="${r1(bw * 0.4)}" ry="${r1(bw * 0.09)}" fill="none" ` +
        `stroke="#5BD16A" stroke-width="${r1(Math.max(0.6, s * 0.25))}"/></g>`
      )
    case 'rare':
      return twinkle(bx + bw * 0.92, by + bh * 0.08, s * 0.9, '#8EC5FF', 0)
    case 'legendary':
      return legendLayer(cx, cy, bw, s, animate)
  }
}

/** A rare Pokémon's shine: a white band sweeping across the sprite, masked to its pixels. Moving only. */
function shineSweep(base64: string, [vx, vy, vw, vh]: [number, number, number, number]): string {
  const id = `au-m-${vx}-${vy}-${vw}-${base64.length}`
  const x0 = vx - vw * 0.8
  const w = vw * 0.22
  return (
    `<mask id="${id}" style="mask-type:alpha" maskUnits="userSpaceOnUse" x="${vx}" y="${vy}" width="${vw}" height="${vh}">` +
    `<image href="data:image/png;base64,${base64}" x="0" y="0" width="${CANVAS_PX}" height="${CANVAS_PX}"/></mask>` +
    `<g mask="url(#${id})"><polygon class="au-p au-sweep" style="--dx:${r1(vw * 1.9)}px" fill="#FFFFFF" opacity=".6" points="` +
    `${r1(x0)},${r1(vy + vh)} ${r1(x0 + w)},${r1(vy + vh)} ${r1(x0 + w + vh * 0.5)},${r1(vy)} ${r1(x0 + vh * 0.5)},${r1(vy)}"/></g>`
  )
}

/** Rainbow colours of a legendary's glints. */
export const PRISM = ['#FF5A5A', '#FFC93C', '#5BE37D', '#4FC3F7', '#B388FF'] as const

/** A legendary's mark: five glints in rainbow colours twinkling round it, nothing that turns. */
function legendLayer(cx: number, cy: number, w: number, s: number, animate: boolean): string {
  const r = w * 0.62
  return PRISM.map((c, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / PRISM.length
    const x = cx + Math.cos(a) * r
    const y = cy + Math.sin(a) * r
    const delay = animate ? ` style="animation-delay:-${r1(i * 0.36)}s"` : ''
    return `<g class="au-p${animate ? ' au-twinkle' : ''}"${delay}>${particleShape('star', x, y, s * 0.9, c)}</g>`
  }).join('')
}

/** Particle `i` of `n`: placed for its motion, its loop offset so they never move in step. */
function particle(
  t: AuraTheme,
  i: number,
  n: number,
  s: number,
  [bx, by, bw, bh]: Box,
  cx: number,
  cy: number,
  animate: boolean,
): string {
  const across = bx + (bw * (i + 0.5)) / n
  const a = (2 * Math.PI * i) / n - Math.PI / 2
  const ringX = cx + Math.cos(a) * bw * 0.6
  const ringY = cy + Math.sin(a) * bh * 0.6
  let x = ringX
  let y = ringY
  const vars: string[] = []
  switch (t.motion) {
    case 'rise':
      ;[x, y] = [across, by + bh * 0.85]
      vars.push(`--d:${r1(-bh * 0.8)}px`)
      break
    case 'fall':
      ;[x, y] = [across, by + bh * 0.05]
      vars.push(`--d:${r1(bh * 0.8)}px`)
      break
    case 'drift':
      ;[x, y] = [across, by]
      vars.push(`--d:${r1(bh * 0.85)}px`, `--dx:${r1((i % 2 ? -1 : 1) * bw * 0.15)}px`)
      break
    case 'feet':
      ;[x, y] = [across, by + bh * 0.98]
      vars.push(`--d:${r1(-s * 1.5)}px`)
      break
    case 'sway':
      vars.push(`--d:${r1(bw * 0.25)}px`)
      break
    case 'fade':
      vars.push(`--d:${r1(-bh * 0.15)}px`)
      break
    case 'orbit':
      vars.push(`transform-origin:${r1(cx)}px ${r1(cy)}px`)
      break
  }
  if (!animate) return `<g class="au-p">${particleShape(t.shape, x, y, s, t.color)}</g>`
  vars.push(`animation-delay:-${r1((i / n) * MOTION_SECONDS[t.motion])}s`)
  return `<g class="au-p au-${t.motion}" style="${vars.join(';')}">${particleShape(t.shape, x, y, s, t.color)}</g>`
}

// Crack lines as fractions of the egg's content box, one polyline each.
const CRACKS: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  [[0.55, 0.12], [0.45, 0.26], [0.58, 0.38], [0.46, 0.52], [0.56, 0.64]],
  [[0.9, 0.48], [0.75, 0.55], [0.8, 0.68], [0.66, 0.74], [0.7, 0.86]],
]

/** Dark jagged crack line(s) over the egg: one for stage 1, two for stage 2. */
export function crackOverlay(bounds: Box | null | undefined, stage: number): string {
  if (stage <= 0) return ''
  const [bx, by, bw, bh] = bounds ?? [0, 0, CANVAS_PX, CANVAS_PX]
  const width = Math.max(1, Math.round(bw / 18))
  return CRACKS.slice(0, Math.min(2, stage))
    .map(line => {
      const pts = line.map(([fx, fy]) => `${Math.round(bx + fx * bw)},${Math.round(by + fy * bh)}`).join(' ')
      return (
        `<polyline points="${pts}" fill="none" stroke="#1d1d1d" stroke-width="${width}" ` +
        `stroke-linejoin="miter" stroke-linecap="square" shape-rendering="crispEdges"/>`
      )
    })
    .join('')
}

// ---------- shiny ----------

function crc32(bytes: Uint8Array): number {
  let c = ~0
  for (const b of bytes) {
    c ^= b
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0)
  }
  return ~c >>> 0
}

/** The PNG (base64) with its palette replaced by `palette` (hex, in index order); as it was when the two do not fit. */
export function recolourPng(base64: string, palette: string): string {
  const png = Uint8Array.from(atob(base64), ch => ch.charCodeAt(0))
  const view = new DataView(png.buffer)
  // Chunks: 4 bytes length, 4 bytes type, the data, 4 bytes checksum of type and data.
  for (let at = 8; at + 12 <= png.length; at += 12 + view.getUint32(at)) {
    if (String.fromCharCode(...png.subarray(at + 4, at + 8)) !== 'PLTE') continue
    const length = view.getUint32(at)
    if (palette.length !== length * 2 || !/^[0-9a-f]*$/.test(palette)) return base64
    for (let i = 0; i < length; i++) png[at + 8 + i] = parseInt(palette.slice(i * 2, i * 2 + 2), 16)
    view.setUint32(at + 8 + length, crc32(png.subarray(at + 4, at + 8 + length)))
    return btoa(Array.from(png, b => String.fromCharCode(b)).join(''))
  }
  return base64
}

const SHINY_STARS = 5

/** A shiny's ring of gold stars: it opens one star after another, then rests. */
function shinyLayer([vx, vy, side]: [number, number, number, number], animate: boolean): string {
  let out = ''
  for (let i = 0; i < SHINY_STARS; i++) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / SHINY_STARS
    const star = particleShape('star', vx + side / 2 + Math.cos(a) * side * 0.38, vy + side / 2 + Math.sin(a) * side * 0.38, side * 0.11, GOLD)
    out += `<g${animate ? ` class="shiny" style="animation-delay:${r1(i * 0.12)}s"` : ''}>${star}</g>`
  }
  return out
}

const SHINY_CSS =
  '.shiny{animation:shiny 4s ease-in-out infinite both}' +
  '@keyframes shiny{0%,40%,100%{opacity:0}12%,24%{opacity:1}}' +
  '@media (prefers-reduced-motion: reduce){.shiny{animation:none}}'

// ---------- background scenes ----------

export type DayPart = 'day' | 'dusk' | 'night'
export type SceneName = 'meadow' | 'sea' | 'volcano' | 'cave' | 'storm' | 'swamp' | 'snow' | 'cosmos'

/** The scene each type stands in (the first type picks). */
export const SCENE_OF: Record<string, SceneName> = {
  grass: 'meadow', bug: 'meadow', normal: 'meadow', fairy: 'meadow', flying: 'meadow',
  water: 'sea', fire: 'volcano', electric: 'storm', ice: 'snow',
  rock: 'cave', ground: 'cave', fighting: 'cave', steel: 'cave',
  poison: 'swamp', ghost: 'swamp', psychic: 'cosmos', dragon: 'cosmos',
}

/** The part of the day at a local hour: dusk covers dawn too. */
export function dayPart(hour: number): DayPart {
  if (hour >= 20 || hour < 5) return 'night'
  return hour >= 17 || hour < 7 ? 'dusk' : 'day'
}

type Spot = readonly [number, number]
const rect = (x: number, y: number, w: number, h: number, fill: string, opacity?: number) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"${opacity !== undefined ? ` opacity="${opacity}"` : ''}/>`
const rects = (at: readonly Spot[], w: number, h: number, fill: string, opacity?: number) =>
  at.map(([x, y]) => rect(x, y, w, h, fill, opacity)).join('')

const STARS = rects([[4, 4], [11, 9], [19, 3], [27, 7], [35, 4], [33, 13], [7, 15]], 1, 1, '#FFFFFF', 0.8)
const SKY: Record<DayPart, string> = {
  day: rect(0, 0, 40, 12, '#8FD0F5') + rect(0, 12, 40, 18, '#C3E8FA') + rect(31, 3, 5, 5, '#FFF3B0') + rect(5, 6, 9, 2, '#FFFFFF', 0.8) + rect(7, 4, 5, 2, '#FFFFFF', 0.8),
  dusk: rect(0, 0, 40, 12, '#E98A6B') + rect(0, 12, 40, 18, '#F6C48A') + rect(29, 10, 6, 6, '#FFE2A0'),
  night: rect(0, 0, 40, 12, '#1C2550') + rect(0, 12, 40, 18, '#33407A') + STARS + rect(31, 4, 4, 4, '#F4EFC8'),
}
/** Over the ground of an outdoor scene. */
const LIGHT: Record<DayPart, string> = {
  day: '',
  dusk: rect(0, 0, 40, 40, '#FF7A3A', 0.12),
  night: rect(0, 18, 40, 22, '#0A1040', 0.45),
}

/** Each scene on a 40 x 40 grid of whole pixels. */
const SCENES: Record<SceneName, (part: DayPart) => string> = {
  meadow: part =>
    SKY[part] + rect(0, 22, 13, 8, '#5AA84F') + rect(9, 20, 16, 10, '#4C9A45') + rect(24, 23, 16, 7, '#5AA84F') + rect(0, 28, 40, 12, '#7CC45F') +
    rects([[3, 31], [12, 36], [30, 33], [36, 37], [20, 38]], 1, 2, '#4C9A45') + rects([[7, 34], [34, 30]], 2, 1, '#FFFFFF') + rect(26, 37, 2, 1, '#F5C542') + LIGHT[part],
  // Pale water: most of the Pokémon here are blue.
  sea: part =>
    SKY[part] + rect(0, 21, 40, 19, '#A6E3DC') + rect(0, 21, 40, 2, '#E2F8F3') + rects([[3, 26], [22, 25], [31, 30], [10, 33]], 6, 1, '#E2F8F3') +
    rect(0, 35, 40, 5, '#EBD9A0') + rects([[6, 37], [30, 38]], 2, 1, '#D3BC78') + LIGHT[part],
  volcano: () =>
    rect(0, 0, 40, 12, '#4A1F2B') + rect(0, 12, 40, 18, '#7A2C2A') + rect(12, 12, 16, 18, '#38181F') + rect(8, 18, 24, 12, '#38181F') + rect(4, 24, 32, 6, '#38181F') +
    rect(16, 10, 8, 3, '#FF8A2A') + rect(18, 13, 2, 9, '#FF6A1A') + rect(0, 29, 40, 11, '#2B1218') + rects([[2, 33], [16, 36], [28, 32]], 8, 1, '#FF6A1A') + rects([[7, 7], [28, 5], [33, 12]], 1, 1, '#FFB347'),
  cave: () =>
    rect(0, 0, 40, 40, '#4D4238') + rects([[2, 0], [10, 0], [21, 0], [33, 0]], 4, 6, '#2F2822') + rects([[3, 6], [22, 6], [34, 6]], 2, 4, '#2F2822') + rect(8, 12, 24, 16, '#3A3129') +
    rect(0, 29, 40, 11, '#7A6652') + rects([[4, 32], [19, 36], [31, 33]], 4, 2, '#5F4F40') + rects([[6, 14], [33, 18]], 1, 2, '#9FE0E8'),
  storm: () =>
    rect(0, 0, 40, 30, '#2C3350') + rect(2, 3, 16, 5, '#49527A') + rect(20, 5, 17, 5, '#49527A') + rect(7, 1, 8, 3, '#5A648E') + '<path d="M30 10h3l-3 6h4l-7 10 2-8h-3z" fill="#FFE14A"/>' +
    rect(0, 28, 40, 12, '#6B6F5A') + rect(0, 28, 40, 1, '#8B8F76') + rects([[4, 12], [10, 17], [16, 12], [36, 19]], 1, 3, '#8FA4D8', 0.7),
  swamp: () =>
    rect(0, 0, 40, 30, '#251F3D') + STARS + rect(30, 4, 5, 5, '#D9D2F0') + rect(5, 8, 2, 20, '#17132A') + rect(2, 12, 8, 1, '#17132A') + rect(33, 14, 2, 14, '#17132A') + rect(30, 17, 8, 1, '#17132A') +
    rect(0, 27, 40, 13, '#3D3560') + rects([[2, 30], [14, 34], [26, 31]], 10, 1, '#7B5FB8', 0.8) + rects([[18, 29], [34, 35]], 2, 2, '#B45CE6', 0.7),
  snow: () =>
    rect(0, 0, 40, 16, '#A9CDEA') + rect(0, 16, 40, 12, '#CFE5F5') + rect(4, 18, 12, 12, '#8FB6D8') + rect(7, 14, 6, 4, '#FFFFFF') + rect(24, 20, 12, 10, '#8FB6D8') + rect(27, 17, 6, 3, '#FFFFFF') +
    rect(0, 28, 40, 12, '#F2F9FF') + rects([[3, 5], [12, 9], [20, 4], [29, 8], [36, 13], [17, 15]], 1, 1, '#FFFFFF') + rects([[5, 34], [24, 32]], 7, 1, '#CFE5F5'),
  cosmos: () =>
    rect(0, 0, 40, 40, '#1D1440') + rect(0, 14, 40, 8, '#38246B', 0.8) + rect(0, 18, 40, 5, '#5A3490', 0.7) + STARS + rects([[14, 20], [25, 27], [3, 25], [37, 21]], 1, 1, '#FFD0F0') +
    rect(5, 30, 30, 4, '#4B3A8C') + rect(9, 34, 22, 2, '#342868'),
}

/** The scene for these types, filling the sprite's viewBox with rounded corners. */
function sceneLayer(types: readonly string[], part: DayPart, [vx, vy, side]: [number, number, number, number]): string {
  return (
    `<clipPath id="scene"><rect width="40" height="40" rx="4"/></clipPath>` +
    `<svg x="${vx}" y="${vy}" width="${side}" height="${side}" viewBox="0 0 40 40" shape-rendering="crispEdges">` +
    `<g clip-path="url(#scene)">${SCENES[SCENE_OF[types[0] ?? ''] ?? 'meadow'](part)}</g></svg>`
  )
}

export type SpriteArgs = {
  base64: string
  bounds?: Box | null
  /** Drawn size in CSS px (square). */
  size: number
  animate: boolean
  /** Egg cracks to draw, 0-2. */
  crack?: number
  /** Paint the sprite solid black (an unearned legendary). */
  silhouette?: boolean
  /** Aura tier 0-4 drawn round the sprite. */
  aura?: number
  /** The species' types, which theme the aura. */
  types?: readonly string[]
  /** A hatched Pokémon's rarity and level extras, drawn with the aura (see auraOverlay). */
  owner?: AuraOwner
  /** Adds the shiny's ring of stars; the colours come with the PNG (see recolourPng). */
  shiny?: boolean
  /** Puts the scene of the first type behind it, at this part of the day. */
  scene?: DayPart | null
}

/** The sprite as an SVG: the PNG cropped by viewBox to its content, crisp, with egg cracks, any aura and scene. */
export function spriteSvg({
  base64,
  bounds,
  size,
  animate,
  crack = 0,
  silhouette = false,
  aura = 0,
  types = [],
  owner,
  shiny = false,
  scene = null,
}: SpriteArgs): string {
  const box = spriteViewBox(bounds)
  const [vx, vy, vw, vh] = box
  const glow = auraOverlay(bounds, aura, types, animate, owner)
  const shine = owner?.rarity === 'rare' && animate ? shineSweep(base64, [vx, vy, vw, vh]) : ''
  const css = animate
    ? '.bob{animation:bob 2.4s ease-in-out infinite}' +
      '@keyframes bob{0%,100%{transform:translateY(2px)}50%{transform:translateY(0)}}' +
      '@media (prefers-reduced-motion: reduce){.bob{animation:none}}'
    : ''
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${vx} ${vy} ${vw} ${vh}">` +
    `<style>${css}${glow.css}${shiny && animate ? SHINY_CSS : ''}</style>` +
    (scene ? sceneLayer(types, scene, box) : '') +
    (silhouette
      ? '<filter id="sil"><feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"/></filter>'
      : '') +
    glow.under +
    `<g class="bob"><image href="data:image/png;base64,${base64}" x="0" y="0" width="${CANVAS_PX}" height="${CANVAS_PX}" style="image-rendering:pixelated"${silhouette ? ' filter="url(#sil)"' : ''}/>` +
    `${crackOverlay(bounds, crack)}${shine}</g>${glow.over}${shiny ? shinyLayer(box, animate) : ''}</svg>`
  )
}
