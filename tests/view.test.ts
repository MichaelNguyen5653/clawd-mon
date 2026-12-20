import { describe, expect, test } from 'claude-code/testing'

import { DEFAULT_CONFIG, dexView, ensureTarget, newSave, progress, type Entry, type Save } from '../hooks/engine'
import type { ClawdMonActivity, ClawdMonAgent } from '../types'
import {
  actionsRows,
  activityLabel,
  adviceLine,
  AURA_THEMES,
  auraOverlay,
  PRISM,
  dexRowLine,
  dexRows,
  HINT_COMMANDS_ONE_ROW,
  agentsLabel,
  auraColor,
  auraMarks,
  evolveLine,
  nameOf,
  statsLine,
  toolsLabel,
  contextColor,
  contextLine,
  crackOverlay,
  eventToast,
  rarityLabel,
  formatTokens,
  AMBER,
  GREEN,
  RED,
  HINT_COMMANDS,
  hintRows,
  hintRules,
  pageSlice,
  SCENE_OF,
  dayPart,
  recolourPng,
  wrappedRows,
  milestoneLine,
  pendingLine,
  spriteSvg,
  spriteViewBox,
  titleOf,
  hpAlt,
  hpColor,
  hpLeft,
  hpXpBarSvg,
  thinBar,
  XP_BLUE,
  xpLine,
  xpNumbers,
} from '../hooks/view'
import { DEX, PALETTE_PNG, PALETTE_PNG_SHINY } from './fixtures'

describe('context line', () => {
  test('token formatter: uppercase K/M, one decimal, no trailing .0', async () => {
    expect(formatTokens(0)).toBe('0')
    expect(formatTokens(950)).toBe('950')
    expect(formatTokens(23_000)).toBe('23K')
    expect(formatTokens(124_300)).toBe('124.3K')
    expect(formatTokens(200_000)).toBe('200K')
    expect(formatTokens(1_000_000)).toBe('1M')
    expect(formatTokens(1_500_000)).toBe('1.5M')
    expect(formatTokens(999_990)).toBe('1M')
    expect(formatTokens(Number.NaN)).toBe('—')
  })

  test('shows percent and real counts', async () => {
    expect(contextLine({ tokens: 23_000, window: 1_000_000, percent: 2 })).toBe('Context 2% · 23K / 1M')
    expect(contextLine({ tokens: 124_300, window: 200_000, percent: 62 })).toBe('Context 62% · 124.3K / 200K')
  })

  test('percent unknown but window known; no reading at all', async () => {
    expect(contextLine({ window: 1_000_000 })).toBe('Context n/a · — / 1M')
    expect(contextLine(null)).toBe('Context: no reading yet')
  })

  test('bar colour follows the thresholds', async () => {
    expect(contextColor(10, DEFAULT_CONFIG)).not.toBe(contextColor(65, DEFAULT_CONFIG))
    expect(contextColor(65, DEFAULT_CONFIG)).not.toBe(contextColor(85, DEFAULT_CONFIG))
    expect(contextColor(undefined, DEFAULT_CONFIG)).toBe(contextColor(0, DEFAULT_CONFIG))
  })
})

describe('egg text gives no hints', () => {
  const egg = (xp: number, stage: 0 | 1 | 2, entry: Partial<Entry> = {}, save: Partial<Save> = {}): Save => {
    const base = newSave()
    return ensureTarget({ ...base, ...save, box: [{ ...base.box[0]!, xp, eggStage: stage, ...entry }] }, DEX, () => 0)
  }

  test('title is Egg Lv N, the name only when chosen', async () => {
    expect(titleOf(progress(egg(0, 0), DEX))).toBe('Egg Lv 1')
    expect(titleOf(progress(egg(800, 1, { target: 1, chosen: true }), DEX))).toBe('Egg Lv 2 (Bulbasaur)')
    expect(titleOf(progress(egg(800, 1, { target: 1 }), DEX))).toBe('Egg Lv 2')
  })

  test('no band text says when it will crack or hatch', async () => {
    for (const stage of [0, 1, 2] as const) {
      const p = progress(egg(1000, stage, {}, { pending: 40 }), DEX)
      for (const text of [titleOf(p), xpLine(p), pendingLine(p)]) {
        expect(text).not.toMatch(/\d\/3|crack|hatch|next/i)
      }
    }
  })

  test('xp line is xp into the egg level over the span; pending line is just the bank', async () => {
    const p = progress(egg(0, 0, { target: 1 }, { pending: 40 }), DEX)
    expect(xpLine(p)).toMatch(/^XP 0\/\d+$/)
    expect(pendingLine(p)).toBe('Pending +40 XP')
  })

  test('a full egg says it is ready, not "XP full"; still no stage spoiler', async () => {
    // Bulbasaur hatches at Lv 5 (3000 egg XP); past that only a counted compact moves it on.
    for (const stage of [0, 1, 2] as const) {
      const p = progress(egg(5000, stage, { target: 1 }), DEX)
      expect(xpLine(p)).toBe('Ready to evolve')
    }
  })

  test('toasts are neutral for both cracks', async () => {
    expect(eventToast({ kind: 'crack', stage: 1 }, DEX)).toBe('The egg is cracking')
    expect(eventToast({ kind: 'crack', stage: 2 }, DEX)).toBe('The egg is cracking')
    expect(eventToast({ kind: 'hatch', speciesId: 1, rarity: 'starter' }, DEX)).toBe('The egg hatched: Bulbasaur (Starter)!')
    expect(eventToast({ kind: 'evolve', from: 1, to: 2 }, DEX)).toBe('Bulbasaur evolved into Ivysaur!')
    expect(eventToast({ kind: 'egg', origin: 'evolved' }, DEX)).toBe('A new egg arrived — /clawd-mon switch to hatch it')
    expect(eventToast({ kind: 'egg', origin: 'milestone' }, DEX)).toBe('A new egg arrived — /clawd-mon switch to hatch it')
  })

  test('the hatch toast names the tier, and rarityLabel capitalises it', async () => {
    expect(eventToast({ kind: 'hatch', speciesId: 133, rarity: 'rare' }, DEX)).toBe('The egg hatched: Eevee (Rare)!')
    expect(eventToast({ kind: 'hatch', speciesId: 25, rarity: 'common' }, DEX)).toContain('(Common)')
    expect((['starter', 'common', 'uncommon', 'rare', 'legendary'] as const).map(rarityLabel)).toEqual([
      'Starter', 'Common', 'Uncommon', 'Rare', 'Legendary',
    ])
  })

  test('a mon keeps its evolution line', async () => {
    const base = newSave()
    const s = { ...base, box: [{ ...base.box[0]!, phase: 'mon' as const, speciesId: 2, xp: DEX.growth['medium-slow'][22]!, compacts: 3 }] }
    expect(pendingLine(progress(s, DEX))).toBe('Pending +0 XP')
    expect(evolveLine(progress(s, DEX))).toBe('3/8 compacts → Venusaur (Lv 32)')
  })

  test('a final form says Fully evolved; an egg keeps its next stage to itself', async () => {
    const base = newSave()
    const venusaur = { ...base, box: [{ ...base.box[0]!, phase: 'mon' as const, speciesId: 3, xp: DEX.growth['medium-slow'][40]! }] }
    expect(evolveLine(progress(venusaur, DEX))).toBe('Fully evolved')
    expect(evolveLine(progress(base, DEX))).toBe('')
  })
})

describe('name plate', () => {
  const at = (speciesId: number, level: number, over: Partial<Entry> = {}) => {
    const base = newSave()
    return progress({ ...base, box: [{ ...base.box[0]!, phase: 'mon' as const, speciesId, xp: DEX.growth['medium-slow'][level]!, ...over }] }, DEX)
  }

  test('the name carries ★ and ✨ but not the level or the aura, which the plate draws apart', async () => {
    expect(nameOf(at(1, 12))).toBe('Bulbasaur')
    expect(nameOf(at(1, 12, { shiny: true }))).toBe('Bulbasaur ✨')
    expect(nameOf(progress(newSave(), DEX))).toBe('Egg')
    const base = newSave()
    expect(nameOf(progress({ ...base, box: [{ ...base.box[0]!, target: 1, chosen: true }] }, DEX))).toBe('Egg (Bulbasaur)')
    expect(nameOf(progress({ ...base, box: [{ ...base.box[0]!, origin: 'legendary' as const, target: 144 }] }, DEX))).toBe('Egg ★')
  })

  test('one ✦ per aura tier in the first type\'s colour; none on an egg or below tier 1', async () => {
    expect(auraMarks(at(1, 12))).toBe('✦✦')
    const p = at(1, 12)
    expect(auraColor(p)).toBe(AURA_THEMES[p.kind === 'mon' ? p.types[0]! : '']!.color)
    expect(auraMarks(at(1, 5))).toBe('')
    expect(auraMarks(progress(newSave(), DEX))).toBe('')
  })

  test('numbers under the bar are into/need; a full egg says Ready to evolve', async () => {
    const p = at(1, 12)
    expect(xpNumbers(p)).toBe(`${Math.floor(p.into)}/${Math.floor(p.need)}`)
    expect(xpLine(p)).toBe(`XP ${xpNumbers(p)}`)
  })

  test('HP is the 5-hour window left; no reading is full', async () => {
    expect(hpLeft({ percentUsed: 38 })).toBe(62)
    expect(hpLeft({ percentUsed: 0 })).toBe(100)
    expect(hpLeft({ percentUsed: 120 })).toBe(0)
    expect(hpLeft({ percentUsed: -5 })).toBe(100)
    expect(Math.round(hpLeft({ percentUsed: 33.3 })! * 10) / 10).toBe(66.7)
    expect(hpLeft(undefined)).toBeUndefined()
    expect(hpLeft({ percentUsed: Number.NaN })).toBeUndefined()
  })

  test('HP colour: green above half, orange to 11, red at 10 and below', async () => {
    expect(hpColor(100)).toBe(GREEN)
    expect(hpColor(51)).toBe(GREEN)
    expect(hpColor(50)).toBe(AMBER)
    expect(hpColor(11)).toBe(AMBER)
    expect(hpColor(10.5)).toBe(AMBER)
    expect(hpColor(10)).toBe(RED)
    expect(hpColor(0)).toBe(RED)
    expect(hpColor(undefined)).toBe(GREEN)
  })

  test('HP alt text: left, used and the reset time; no reading says so', async () => {
    const at = new Date(2026, 11, 20, 15, 40).toISOString()
    expect(hpAlt({ percentUsed: 38, resetsAt: at })).toBe('HP 62% · 5-hour limit usage 38% · resets 3:40 PM')
    expect(hpAlt({ percentUsed: 38 })).toBe('HP 62% · 5-hour limit usage 38%')
    expect(hpAlt({ percentUsed: 0, resetsAt: new Date(2026, 0, 1, 0, 5).toISOString() })).toBe('HP 100% · 5-hour limit usage 0% · resets 12:05 AM')
    expect(hpAlt({ percentUsed: 12.5, resetsAt: 'not a date' })).toBe('HP 88% · 5-hour limit usage 13%')
    expect(hpAlt(undefined)).toBe('5-hour limit usage: no reading')
  })

  test('the bar: HP track on top in the HP colour, a thin blue XP track under it', async () => {
    const fill = (svg: string, bar: string) => svg.match(new RegExp(`<rect data-bar="${bar}" x="([\\d.]+)" y="([\\d.]+)" width="([\\d.]+)" height="([\\d.]+)"[^>]*fill="([^"]+)"`))
    const svg = hpXpBarSvg(62, 0.5, 234, 22)
    expect(svg).toMatch(/^<svg [^>]*width="234" height="22"/)
    expect(svg).toContain('>HP</text>')
    expect(svg).toContain('>XP</text>')
    const track = fill(svg, 'hp-track')!
    const hp = fill(svg, 'hp-fill')!
    const xpTrack = fill(svg, 'xp-track')!
    const xp = fill(svg, 'xp-fill')!
    const trackW = Number(track[3])
    expect(Number(hp[3])).toBe(Math.round(trackW * 6.2) / 10)
    expect(hp[5]).toBe(GREEN)
    expect(Number(xp[3])).toBe(Math.round(trackW * 5) / 10)
    expect(xp[5]).toBe(XP_BLUE)
    // Same left and right edges; XP sits under HP and is thinner.
    expect(xpTrack[1]).toBe(track[1])
    expect(xpTrack[3]).toBe(track[3])
    expect(Number(xpTrack[2])).toBeGreaterThan(Number(track[2]) + Number(track[4]))
    expect(Number(xpTrack[4])).toBeLessThan(Number(track[4]) / 2)
    expect(fill(hpXpBarSvg(40, 1), 'hp-fill')![5]).toBe(AMBER)
    expect(fill(hpXpBarSvg(8, 1), 'hp-fill')![5]).toBe(RED)
    expect(fill(hpXpBarSvg(8, 1), 'xp-fill')![5]).toBe(XP_BLUE)
  })

  test('the bar: no reading is full green; empty XP and HP draw no fill', async () => {
    const width = (svg: string, bar: string) => Number(svg.match(new RegExp(`data-bar="${bar}" x="[\\d.]+" y="[\\d.]+" width="([\\d.]+)"`))?.[1] ?? 0)
    const none = hpXpBarSvg(undefined, 0)
    expect(width(none, 'hp-fill')).toBe(width(none, 'hp-track'))
    expect(none).toContain(GREEN)
    expect(none).not.toContain('data-bar="xp-fill"')
    expect(hpXpBarSvg(0, Number.NaN)).not.toContain('data-bar="hp-fill"')
    expect(hpXpBarSvg(0, Number.NaN)).not.toContain('data-bar="xp-fill"')
    expect(width(hpXpBarSvg(100, 2), 'xp-fill')).toBe(width(hpXpBarSvg(100, 2), 'xp-track'))
  })

  test('the bar: each half carries its own hover tooltip, escaped; none without titles', async () => {
    const svg = hpXpBarSvg(62, 0.5, 234, 22, { hp: 'HP 62% · 5-hour limit usage 38%', xp: 'XP 1<2 & 3' })
    expect(svg).toMatch(/<g data-bar="hp"><title>HP 62% · 5-hour limit usage 38%<\/title><rect x="0" y="0" width="234" height="[\d.]+" fill="transparent"\/>/)
    expect(svg).toContain('<g data-bar="xp"><title>XP 1&lt;2 &amp; 3</title>')
    // The HP tooltip group holds the HP track; the XP group holds the XP strip.
    const hpGroup = svg.slice(svg.indexOf('<g data-bar="hp">'), svg.indexOf('<g data-bar="xp">'))
    expect(hpGroup).toContain('data-bar="hp-track"')
    expect(hpGroup).not.toContain('data-bar="xp-track"')
    expect(hpXpBarSvg(62, 0.5)).not.toContain('<title>')
  })

  test('terminal thin bar: heavy line for the fill, light line for the rest', async () => {
    expect(thinBar(0.5, 8)).toEqual(['━━━━', '────'])
    expect(thinBar(0, 4)).toEqual(['', '────'])
    expect(thinBar(1.5, 4)).toEqual(['━━━━', ''])
    expect(thinBar(Number.NaN, 4)).toEqual(['', '────'])
  })
})

describe('new egg progress line', () => {
  test('milestone progress, plus the box size once it holds more than one', async () => {
    expect(milestoneLine({ boxCount: 1, milestone: 0, goal: 25 })).toBe('New egg (0/25)')
    expect(milestoneLine({ boxCount: 3, milestone: 24, goal: 25 })).toBe('New egg (24/25) · Box 3')
  })
})

describe('in-band help', () => {
  const all = (rows: string[]) => rows.join('\n')

  test('rules show the configured decay line and no level spoilers', async () => {
    expect(all(hintRules({ dangerPercent: 70 }))).toMatch(/decays 2%\/turn at 70%\+/)
    expect(all(hintRules({ dangerPercent: 80 }))).toMatch(/40%\+ context/)
    expect(all(hintRules({ dangerPercent: 80 }))).toMatch(/every 15 counted compacts/)
    expect(all(hintRules({ dangerPercent: 80 }))).not.toMatch(/Lv \d|level \d/i)
    expect(all([...HINT_COMMANDS])).not.toMatch(/Lv \d/)
  })

  test('roomy: rules plus one command per row', async () => {
    const rows = hintRows({ dangerPercent: 80 }, 40)
    expect(rows).toHaveLength(hintRules({ dangerPercent: 80 }).length + HINT_COMMANDS.length)
    for (const c of ['show', 'hide', 'hint', 'status', 'box', 'switch', 'release', 'choose', 'branch', 'reset-all']) {
      expect(all(rows)).toContain('/clawd-mon ' + c)
    }
  })

  test('tight: commands collapse to one row; tighter: that row comes first; none: nothing', async () => {
    const rules = hintRules({ dangerPercent: 80 }).length
    const compact = hintRows({ dangerPercent: 80 }, rules + 1)
    expect(compact).toHaveLength(rules + 1)
    expect(compact[rules]).toMatch(/^Commands: show · hide · hint · dex · status · box/)
    const tight = hintRows({ dangerPercent: 80 }, 1)
    expect(tight).toHaveLength(1)
    expect(tight[0]).toMatch(/^Commands: show/)
    expect(hintRows({ dangerPercent: 80 }, 3)[0]).toMatch(/^Commands:/)
    expect(hintRows({ dangerPercent: 80 }, 0)).toEqual([])
    for (let n = 0; n < 20; n++) expect(hintRows({ dangerPercent: 80 }, n).length).toBeLessThanOrEqual(n)
  })
})

describe('advice', () => {
  const usage = (percent: number) => ({ tokens: percent * 2000, window: 200_000, percent })
  test('quiet, high, projected and danger', async () => {
    expect(adviceLine({ recommend: false, reason: null }, usage(20), DEFAULT_CONFIG)).toBe('')
    expect(adviceLine({ recommend: true, reason: 'high' }, usage(65), DEFAULT_CONFIG)).toMatch(/\/compact recommended.*65%/)
    expect(adviceLine({ recommend: true, reason: 'projected' }, usage(50), DEFAULT_CONFIG)).toMatch(/filling fast/)
    expect(adviceLine({ recommend: true, reason: 'high' }, usage(85), DEFAULT_CONFIG)).toMatch(/decays 2%/)
  })
})

describe('sprite svg', () => {
  test('viewBox is the content box padded to a square plus 2px a side', async () => {
    expect(spriteViewBox(null)).toEqual([0, 0, 96, 96])
    expect(spriteViewBox([34, 34, 28, 30])).toEqual([34 + 14 - 17, 34 + 15 - 17, 34, 34])
    const [, , w, h] = spriteViewBox([10, 20, 60, 40])
    expect(w).toBe(64)
    expect(h).toBe(64)
  })

  test('crack overlay: none, one line, two lines', async () => {
    const box = [34, 34, 28, 30] as const
    const count = (stage: number) => (crackOverlay(box, stage).match(/<polyline/g) ?? []).length
    expect(count(0)).toBe(0)
    expect(count(1)).toBe(1)
    expect(count(2)).toBe(2)
    expect(count(5)).toBe(2)
    expect(crackOverlay(box, 1)).toMatch(/crispEdges/)
  })

  test('svg embeds the png, crops by viewBox, stays crisp, and carries the cracks', async () => {
    const svg = spriteSvg({ base64: 'AAAA', bounds: [34, 34, 28, 30], size: 80, animate: true, crack: 2 })
    expect(svg).toMatch(/^<svg /)
    expect(svg).toMatch(/width="80" height="80"/)
    expect(svg).toMatch(/viewBox="31 32 34 34"/)
    expect(svg).toMatch(/data:image\/png;base64,AAAA/)
    expect(svg).toMatch(/image-rendering:pixelated/)
    expect((svg.match(/<polyline/g) ?? []).length).toBe(2)
    expect(spriteSvg({ base64: 'AAAA', size: 80, animate: false })).not.toMatch(/animation/)
  })
})

describe('aura', () => {
  const box = [34, 34, 28, 30] as const
  const parts = (tier: number, types: string[] = ['fire'], animate = true) =>
    (auraOverlay(box, tier, types, animate).over.match(/class="au-p/g) ?? []).length

  test('tier 0 draws nothing and leaves the sprite exactly as before', async () => {
    expect(auraOverlay(box, 0, ['fire'], true)).toEqual({ under: '', over: '', css: '' })
    const plain = spriteSvg({ base64: 'AAAA', bounds: box, size: 80, animate: true })
    expect(spriteSvg({ base64: 'AAAA', bounds: box, size: 80, animate: true, aura: 0, types: ['fire'] })).toBe(plain)
  })

  test('glow, then 3 particles, then 6, then a gold crown of 4 sparkles', async () => {
    expect(auraOverlay(box, 1, ['fire'], true).under).toMatch(/au-halo/)
    expect(parts(1)).toBe(0)
    expect(parts(2)).toBe(3)
    expect(parts(3)).toBe(6)
    expect(parts(4)).toBe(10)
    expect(auraOverlay(box, 4, ['fire'], true).over).toMatch(/#F5C542/)
    expect(auraOverlay(box, 3, ['fire'], true).over).not.toMatch(/#F5C542/)
  })

  test('the first type themes it; charged particles take the second type on every other one', async () => {
    const fire = AURA_THEMES.fire!.color
    const flying = AURA_THEMES.flying!.color
    expect(auraOverlay(box, 1, ['fire', 'flying'], true).under).toContain(fire)
    expect(auraOverlay(box, 3, ['fire', 'flying'], true).over).toContain(flying)
    expect(auraOverlay(box, 3, ['fire'], true).over).not.toContain(flying)
  })

  test('every type in the dex has a theme; an unknown one falls back to normal', async () => {
    const all = 'bug dragon electric fairy fighting fire flying ghost grass ground ice normal poison psychic rock steel water'
    for (const t of all.split(' ')) expect(AURA_THEMES[t]).toBeDefined()
    expect(auraOverlay(box, 1, ['???'], true).under).toContain(AURA_THEMES.normal!.color)
  })

  test('still when motion is off: same particles, no animation', async () => {
    const still = auraOverlay(box, 3, ['grass'], false)
    expect(still.css).toBe('')
    expect(still.over).not.toMatch(/animation|au-drift/)
    expect(parts(3, ['grass'], false)).toBe(6)
    expect(auraOverlay(box, 3, ['grass'], true).css).toMatch(/prefers-reduced-motion/)
  })

  test('an aura keeps the sprite full size (same viewBox), glow under and particles over the sprite', async () => {
    const svg = spriteSvg({ base64: 'AAAA', bounds: box, size: 80, animate: true, aura: 2, types: ['water'] })
    expect(svg).toMatch(/viewBox="31 32 34 34"/)
    expect(svg.indexOf('au-halo')).toBeLessThan(svg.indexOf('<image'))
    expect(svg.lastIndexOf('class="au-p')).toBeGreaterThan(svg.indexOf('<image'))
  })

  test('a legendary gets five rainbow glints that twinkle, nothing that turns, at every tier; others never do', async () => {
    const zero = auraOverlay(box, 0, ['ice'], true, { rarity: 'legendary' })
    expect(zero.under).toBe('')
    expect((zero.over.match(/class="au-p au-twinkle"/g) ?? []).length).toBe(5)
    expect(zero.over).not.toMatch(/au-orbit/)
    for (const c of PRISM) expect(zero.over).toContain(c)
    expect(auraOverlay(box, 3, ['ice'], true, { rarity: 'legendary' }).over).toContain(PRISM[0])
    expect(auraOverlay(box, 4, ['ice'], true, { rarity: 'rare' }).over).not.toContain(PRISM[0])
    expect(spriteSvg({ base64: 'AAAA', bounds: box, size: 80, animate: false, owner: { rarity: 'legendary' } })).toContain(PRISM[4])
  })

  test('every rarity has its own signature, from tier 0', async () => {
    const sig = (rarity: 'common' | 'starter' | 'uncommon' | 'rare') => auraOverlay(box, 0, ['fire'], true, { rarity }).over
    expect(sig('common')).toContain('#D9DEE5')
    expect(sig('starter')).toMatch(/#FF8A3D[\s\S]*|au-orbit/)
    expect(sig('starter')).toMatch(/au-orbit/)
    expect(sig('uncommon')).toMatch(/au-pulse[\s\S]*#5BD16A/)
    expect(sig('rare')).toContain('#8EC5FF')
    expect(new Set((['common', 'starter', 'uncommon', 'rare'] as const).map(sig)).size).toBe(4)
  })

  test('a rare Pokémon gets a shine sweep masked to its sprite, only while moving', async () => {
    const moving = spriteSvg({ base64: 'AAAA', bounds: box, size: 80, animate: true, owner: { rarity: 'rare' } })
    expect(moving).toMatch(/<mask id="au-m-[^"]+" style="mask-type:alpha"/)
    const sweep = /class="au-p au-sweep"/
    expect(moving).toMatch(sweep)
    expect(spriteSvg({ base64: 'AAAA', bounds: box, size: 80, animate: false, owner: { rarity: 'rare' } })).not.toMatch(sweep)
    expect(spriteSvg({ base64: 'AAAA', bounds: box, size: 80, animate: true, owner: { rarity: 'common' } })).not.toMatch(sweep)
  })

  test('level extras: one shooting star per 10 levels, one twinkle per 5 between, staggered', async () => {
    const over = auraOverlay(box, 0, ['fire'], true, { extras: { shooting: 3, twinkle: 2 } }).over
    expect((over.match(/au-shoot/g) ?? []).length).toBe(3)
    expect((over.match(/au-twinkle/g) ?? []).length).toBe(2)
    const delays = [...over.matchAll(/au-shoot" style="[^"]*animation-delay:(-[\d.]+)s/g)].map(m => m[1])
    expect(new Set(delays).size).toBe(3)
    expect(auraOverlay(box, 0, ['fire'], true, { extras: { shooting: 0, twinkle: 0 } })).toEqual({ under: '', over: '', css: '' })
  })

  test('✦ marks by the name, and a toast when the aura grows', async () => {
    const s = { ...newSave(), box: [{ ...newSave().box[0]!, phase: 'mon' as const, speciesId: 1, xp: DEX.growth['medium-slow'][12]! }] }
    expect(titleOf(progress(s, DEX))).toBe('Bulbasaur Lv 12 ✦✦')
    expect(eventToast({ kind: 'aura', tier: 3 }, DEX)).toBe('The aura grows ✦✦✦')
  })
})

describe('session stats', () => {
  const tools = (over = {}) => ({ available: 275, mcp: 13, usedNames: Array.from({ length: 13 }, (_, i) => `t${i}`), calls: 41, seeded: true, ...over })

  test('tools label: distinct used and calls, no total', async () => {
    expect(toolsLabel(tools())).toBe('Tools 13 used · 41 calls')
    expect(toolsLabel(tools({ available: null }))).toBe('Tools 13 used · 41 calls')
  })

  test('agents label: a robot and the running count, n/a until read', async () => {
    expect(agentsLabel({ running: 0, total: 0, list: [] })).toBe('🤖 0 running')
    expect(agentsLabel({ running: 2, total: 5, list: [] })).toBe('🤖 2 running')
    expect(agentsLabel({ running: null, total: null, list: [] })).toBe('🤖 n/a')
  })

  test('one line, in the order context, tools (agents head their own column)', async () => {
    const line = statsLine({ tokens: 23_000, window: 1_000_000, percent: 2 }, tools())
    expect(line).toBe('Context 2% · 23K / 1M · Tools 13 used · 41 calls')
    expect(line).not.toMatch(/\n/)
  })

  test('unknowns read n/a, never a guess', async () => {
    const line = statsLine({ window: 200_000 }, tools({ available: null }))
    expect(line).toBe('Context n/a · — / 200K · Tools 13 used · 41 calls')
  })
})

describe('legendary star and dex text', () => {
  test('a star by legendary eggs and legendary Pokémon, none otherwise', async () => {
    const base = newSave()
    const egg = { ...base, box: [{ ...base.box[0]!, origin: 'legendary' as const, target: 144 }] }
    expect(titleOf(progress(egg, DEX))).toBe('Egg Lv 1 ★')
    expect(titleOf(progress(newSave(), DEX))).toBe('Egg Lv 1')
    const mewtwo = { ...base, box: [{ ...base.box[0]!, phase: 'mon' as const, speciesId: 150, xp: DEX.growth.slow[10]! }] }
    expect(titleOf(progress(mewtwo, DEX))).toBe('Mewtwo Lv 10 ★ ✦')
  })

  test('!hint lists the dex command', async () => {
    expect(HINT_COMMANDS.join('\n')).toMatch(/\/clawd-mon dex: your catalog, legendaries included/)
    expect(HINT_COMMANDS_ONE_ROW).toMatch(/hint · dex · status/)
  })

  const save = (extra: Record<string, unknown> = {}): Save => ({ ...newSave(), ...extra }) as Save
  const view = (extra: Record<string, unknown> = {}) => dexView(save(extra), DEX, DEFAULT_CONFIG)

  test('rows read: name, lore, goal, progress or locked or earned', async () => {
    const rows = view({ streaks: { coolDays: 3, coolDay: null, coolBroken: false, strike: 0 }, legendsEarned: [145] }).rows
    expect(dexRowLine(rows[0]!)).toBe('??? · Frozen bird of legend · Stay cool: 14 days without reaching 80% context · 3/14')
    expect(dexRowLine(rows[1]!)).toBe('★ Zapdos · Storm bird of legend · Strike first: 30 compacts in a row before an auto-compact · earned')
    expect(dexRowLine(rows[3]!)).toMatch(/^\?\?\? · Born in a lab from a legend’s DNA · .* · locked$/)
  })

  test('dex rows respect the row budget: header first, the rest truncated, never empty', async () => {
    const v = view()
    expect(dexRows(v, 10)).toHaveLength(6)
    expect(dexRows(v, 10)[0]).toMatch(/^Dex 0\/\d+ · ★ 0\/4$/)
    expect(dexRows(v, 10)[1]).toMatch(/^Starters 0\/\d+ · Common 0\/\d+ · Uncommon 0\/\d+ · Rare 0\/\d+$/)
    expect(dexRows(v, 4)).toHaveLength(4)
    // header and the counts line always stay
    expect(dexRows(v, 1)).toHaveLength(2)
    expect(dexRows(v, 0)).toHaveLength(2)
    expect(dexRows(v, 2)[1]).toMatch(/^Starters/)
  })

  test('recolourPng swaps the palette and mends the checksum; a palette that does not fit changes nothing', async () => {
    expect(recolourPng(PALETTE_PNG, 'aabbccddeeff')).toBe(PALETTE_PNG_SHINY)
    expect(recolourPng(PALETTE_PNG, 'aabbcc')).toBe(PALETTE_PNG)
    expect(recolourPng(PALETTE_PNG, 'zzbbccddeeff')).toBe(PALETTE_PNG)
    const noPalette = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
    expect(recolourPng(noPalette, 'aabbccddeeff')).toBe(noPalette)
  })

  test('a shiny gets five stars, still ones when nothing moves; others get none', async () => {
    const svg = (shiny: boolean, animate: boolean) => spriteSvg({ base64: 'AAAA', bounds: [28, 30, 35, 33], size: 80, animate, shiny })
    expect((svg(true, true).match(/class="shiny"/g) ?? []).length).toBe(5)
    expect(svg(true, true)).toMatch(/prefers-reduced-motion: reduce\)\{\.shiny/)
    expect(svg(true, false)).not.toMatch(/shiny/)
    expect(svg(true, false).length).toBeGreaterThan(svg(false, false).length)
    expect(svg(false, true)).not.toMatch(/shiny/)
  })

  test('every type has a scene; it sits behind the sprite, keeps its size and fits the limit with every layer on', async () => {
    const all = ['normal', 'fire', 'water', 'grass', 'electric', 'ice', 'fighting', 'poison', 'ground', 'flying', 'psychic', 'bug', 'rock', 'ghost', 'dragon', 'steel', 'fairy']
    const base = { base64: 'A'.repeat(2200), bounds: [28, 30, 35, 33] as const, size: 80, animate: true }
    const plain = spriteSvg({ ...base, types: ['water'] })
    const head = (s: string) => s.slice(0, s.indexOf('<style>'))
    for (const type of all) {
      expect(SCENE_OF[type]).toBeDefined()
      for (const scene of ['day', 'dusk', 'night'] as const) {
        const svg = spriteSvg({ ...base, types: [type], aura: 4, shiny: true, scene, owner: { rarity: 'rare', extras: { shooting: 7, twinkle: 7 } } })
        expect(head(svg)).toBe(head(plain))
        expect(svg.indexOf('url(#scene)')).toBeGreaterThan(0)
        expect(svg.indexOf('url(#scene)')).toBeLessThan(svg.indexOf('<image'))
        expect(svg.length).toBeLessThan(131_072)
      }
    }
    expect(plain).not.toMatch(/#scene/)
    const at = (type: string, scene: 'day' | 'night') => spriteSvg({ ...base, types: [type], scene })
    expect(at('water', 'day')).not.toBe(at('water', 'night'))
    expect(at('rock', 'day')).toBe(at('rock', 'night'))
  })

  test('the part of the day by local hour', async () => {
    const parts = Array.from({ length: 24 }, (_, h) => dayPart(h)[0]).join('')
    expect(parts).toBe('nnnnn' + 'dd' + 'dddddddddd' + 'ddd' + 'nnnn')
    expect([4, 5, 6, 7, 16, 17, 19, 20].map(dayPart)).toEqual(['night', 'dusk', 'dusk', 'day', 'day', 'dusk', 'dusk', 'night'])
  })

  test('the hatch toast names a shiny', async () => {
    expect(eventToast({ kind: 'hatch', speciesId: 25, rarity: 'common', shiny: true }, DEX)).toBe('✨ Shiny! The egg hatched: Pikachu (Common)!')
  })

  test('pages never pass the budget, cover every item once, and clamp the page asked for', async () => {
    const heights = [1, 1, 3, 3, 3, 3, 3]
    for (let budget = 1; budget < 20; budget++) {
      const { pages } = pageSlice(heights, budget, 0)
      let next = 0
      for (let p = 0; p < pages; p++) {
        const { from, to } = pageSlice(heights, budget, p)
        expect(from).toBe(next)
        expect(to).toBeGreaterThan(from)
        const rows = heights.slice(from, to).reduce((a, b) => a + b, 0)
        expect(rows <= budget || to - from === 1).toBe(true)
        next = to
      }
      expect(next).toBe(heights.length)
    }
    expect(pageSlice(heights, 8, 99).page).toBe(pageSlice(heights, 8, 0).pages - 1)
    expect(pageSlice(heights, 8, -1).page).toBe(0)
    expect(pageSlice([], 8, 0)).toEqual({ from: 0, to: 0, page: 0, pages: 1 })
    expect(wrappedRows('', 10)).toBe(1)
    expect(wrappedRows('x'.repeat(21), 10)).toBe(3)
  })

  test('the silhouette is a black fill of the same cropped sprite and stays small', async () => {
    const png = 'A'.repeat(8000)
    const sil = spriteSvg({ base64: png, bounds: [28, 30, 35, 33], size: 48, animate: false, silhouette: true })
    expect(sil).toMatch(/<filter id="sil"/)
    expect(sil).toMatch(/feColorMatrix/)
    expect(sil).toMatch(/filter="url\(#sil\)"/)
    expect(sil).toMatch(/viewBox="/)
    expect(sil.length).toBeLessThan(131_072)
    expect(spriteSvg({ base64: png, size: 48, animate: false })).not.toMatch(/filter/)
  })
})

describe('actions tab', () => {
  const act = (extra: Partial<ClawdMonActivity> = {}): ClawdMonActivity => ({ doing: {}, busy: false, task: null, tasks: {}, ...extra })
  const agent = (id: string, status: ClawdMonAgent['status'], extra: Partial<ClawdMonAgent> = {}): ClawdMonAgent => ({
    id,
    type: 'Explore',
    description: '',
    status,
    ...extra,
  })
  const doing = (tool: string, extra: Record<string, unknown> = {}) => ({ callId: 'c', tool, ...extra })

  test('activityLabel maps every tool family to a few words', async () => {
    const table: Array<[string, string]> = [
      ['Read', 'Gathering context'],
      ['Grep', 'Gathering context'],
      ['Glob', 'Gathering context'],
      ['LSP', 'Gathering context'],
      ['ToolSearch', 'Gathering context'],
      ['Edit', 'Editing files'],
      ['MultiEdit', 'Editing files'],
      ['Write', 'Editing files'],
      ['NotebookEdit', 'Editing files'],
      ['Bash', 'Running commands'],
      ['PowerShell', 'Running commands'],
      ['Monitor', 'Running commands'],
      ['WebSearch', 'Researching'],
      ['WebFetch', 'Researching'],
      ['mcp__srv__thing', 'Researching'],
      ['Agent', 'Delegating to agents'],
      ['Task', 'Delegating to agents'],
      ['TodoWrite', 'Planning'],
      ['TaskCreate', 'Planning'],
      ['TaskUpdate', 'Planning'],
      ['TaskList', 'Planning'],
      ['TaskGet', 'Planning'],
      ['Frobnicate', 'Using Frobnicate'],
    ]
    for (const [tool, label] of table) expect(activityLabel(tool)).toBe(label)
    expect(activityLabel('Skill', 'pdf')).toBe('Using pdf skill')
    expect(activityLabel('Skill')).toBe('Using a skill')
    expect(activityLabel('Read', 'pdf')).toBe('Gathering context') // a skill name only matters for Skill
  })

  test('main row: Idle, Thinking, then a tool, then waiting on an agent, then the task', async () => {
    expect(actionsRows(act(), [], 3, 72)).toEqual(['Current action - Idle'])
    expect(actionsRows(act({ busy: true }), [], 3, 72)).toEqual(['Current action - Thinking'])
    expect(actionsRows(act({ busy: true, doing: { '': doing('Edit') } }), [], 3, 72)).toEqual(['Current action - Editing files'])
    expect(actionsRows(act({ doing: { '': doing('Skill', { skill: 'pdf' }) } }), [], 3, 72)).toEqual(['Current action - Using pdf skill'])
    const agents = [agent('x', 'running'), agent('y', 'running')]
    expect(actionsRows(act({ busy: true, doing: { '': doing('Agent', { waitingOn: 'y' }) } }), agents, 3, 72)[0]).toBe(
      'Current action - Waiting on Agent 2',
    )
    expect(
      actionsRows(act({ task: 'Fixing the bug', busy: true, doing: { '': doing('Agent', { waitingOn: 'x' }) } }), agents, 3, 72)[0],
    ).toBe('Current action - Fixing the bug')
  })

  test('waiting on an agent that is no longer live names no number', async () => {
    const rows = actionsRows(act({ doing: { '': doing('Agent', { waitingOn: 'gone' }) } }), [agent('gone', 'completed')], 3, 72)
    expect(rows).toEqual(['Current action - Waiting on an agent'])
  })

  test('agent rows: name, skill, tool, waiting on Agent N, and the states without a tool', async () => {
    const agents = [
      agent('a', 'running', { name: 'scout', description: 'Scan the repo' }),
      agent('b', 'running', { description: 'Write docs' }),
      agent('c', 'running', { description: 'Plan work' }),
      agent('d', 'running', { description: 'Parent' }),
      agent('e', 'idle', { description: 'x' }),
      agent('f', 'waiting', { description: 'x' }),
      agent('g', 'pending', { description: 'x' }),
      agent('h', 'running'),
      agent('i', 'running', { description: 'Just a description' }),
    ]
    const state = act({
      doing: {
        a: doing('Grep'),
        b: doing('Skill', { skill: 'docs' }),
        c: doing('Edit'),
        d: doing('Agent', { waitingOn: 'a' }),
      },
    })
    expect(actionsRows(state, agents, 99, 200)).toEqual([
      'Current action - Idle',
      'Agent 1 - scout - Gathering context · Scan the repo',
      'Agent 2 - Using docs skill to write docs',
      'Agent 3 - Editing files · Plan work',
      'Agent 4 - Waiting on Agent 1',
      'Agent 5 - Waiting',
      'Agent 6 - Waiting',
      'Agent 7 - Starting',
      'Agent 8 - Working',
      'Agent 9 - Just a description',
    ])
  })

  test('a tool with no description shows the label alone; a skill with none shows the skill', async () => {
    const rows = actionsRows(act({ doing: { a: doing('Bash'), b: doing('Skill', { skill: 'pdf' }) } }), [agent('a', 'running'), agent('b', 'running')], 9, 72)
    expect(rows.slice(1)).toEqual(['Agent 1 - Running commands', 'Agent 2 - Using pdf skill'])
  })

  test('completed, failed and killed agents get no row and no number', async () => {
    const agents = [
      agent('a', 'completed', { description: 'done' }),
      agent('b', 'failed', { description: 'broke' }),
      agent('c', 'killed', { description: 'stopped' }),
      agent('d', 'running', { description: 'live' }),
    ]
    expect(actionsRows(act(), agents, 9, 72)).toEqual(['Current action - Idle', 'Agent 1 - live'])
  })

  test('the budget caps the rows and folds the rest into (+N more) on the last row', async () => {
    const agents = ['a', 'b', 'c', 'd', 'e'].map(id => agent(id, 'running', { description: `job ${id}` }))
    expect(actionsRows(act(), agents, 3, 72)).toEqual(['Current action - Idle', 'Agent 1 - job a', 'Agent 2 - job b (+3 more)'])
    expect(actionsRows(act(), agents.slice(0, 2), 3, 72)).toHaveLength(3) // exactly the budget: no fold
    expect(actionsRows(act(), agents.slice(0, 2), 3, 72).join('')).not.toMatch(/more/)
    expect(actionsRows(act(), agents, 1, 72)).toEqual(['Current action - Idle (+5 more)'])
    expect(actionsRows(act(), agents, 0, 72)).toHaveLength(1) // a budget under one still shows the main row
  })

  test('every row fits the width, folded or not; a clipped row ends in an ellipsis', async () => {
    const long = 'x'.repeat(200)
    const agents = ['a', 'b', 'c', 'd'].map(id => agent(id, 'running', { name: 'n', description: long }))
    for (const width of [20, 40, 72]) {
      for (const budget of [1, 2, 3, 6]) {
        const rows = actionsRows(act({ task: long }), agents, budget, width)
        expect(rows.length).toBeLessThanOrEqual(budget)
        for (const r of rows) expect(r.length).toBeLessThanOrEqual(width)
      }
    }
    const rows = actionsRows(act({ task: long }), agents, 3, 72)
    expect(rows[0]!.endsWith('…')).toBe(true)
    expect(rows[2]!).toMatch(/… \(\+2 more\)$/)
  })

  test('a row that already fits is not clipped', async () => {
    expect(actionsRows(act(), [], 3, 72)[0]).toBe('Current action - Idle')
    expect(actionsRows(act(), [], 3, 'Current action - Idle'.length)[0]).toBe('Current action - Idle')
  })
})
