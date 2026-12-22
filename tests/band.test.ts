import { describe, expect, mock, test, type Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import { activeEntry, encodeSync, newEntry, newSave, type Entry, type Save } from '../hooks/engine'
import { AMBER, GREEN, RED, XP_BLUE } from '../hooks/view'
import { GROWTH, PALETTE_PNG, PALETTE_PNG_SHINY, SPECIES } from './fixtures'

const PLUGIN = 'clawd-mon'
// A 1x1 PNG, base64.
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

const BAND = {
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isWorking: false,
    maxRows: 6,
    bodyColumns: 120,
    scroll: { offset: 0, bodyRows: 6 },
    view: {},
  },
} as const

const WORKING = { ...BAND, props: { ...BAND.props, isWorking: true } } as const

const COMMAND = {
  origin: { kind: 'composer' },
  presentation: { isFullscreen: true, columns: 120 },
} as const

const BOUNDS = { '1': [28, 30, 35, 33], egg: [34, 34, 28, 30] }
const MESSAGES = [{ role: 'user' as const, text: 'hello', toolUses: [] }]

type Counters = { compacts: number; percent?: number; compactWindow?: number; readFile?: (e: { path: string; offset?: number; length?: number }) => string | undefined; spriteReads: string[]; toasts: string[]; saveReads: number; onSaveRead?: (n: number) => void; store: Map<string, unknown>; agents?: Array<{ id: string; name?: string; description: string; type: string; status: 'pending' | 'running' | 'waiting' | 'idle' | 'completed' | 'failed' | 'killed' }>; toolGate?: Promise<void>; toolResult?: (e: { tool: string }) => unknown }

/** The engine beneath the plugin: fixed usage, the data files, a sprite, a compact that works. */
function world(on: On, percent = 62, options: { noSprites?: boolean; noLists?: boolean; shinyData?: boolean } = {}): Counters {
  const seen: Counters = { compacts: 0, spriteReads: [], toasts: [], saveReads: 0, store: new Map() }
  on('store.get', (_$, e) => {
    if (e.key === 'save') seen.onSaveRead?.(++seen.saveReads)
    return { value: seen.store.get(e.key) }
  })
  on('store.set', (_$, e) => {
    seen.store.set(e.key, JSON.parse(JSON.stringify(e.value)))
    return { value: undefined }
  })
  on('store.delete', (_$, e) => {
    seen.store.delete(e.key)
    return { value: undefined }
  })
  on('store.keys', () => ({ value: [...seen.store.keys()] }))
  mock.clock(on)
  on('session.usage', (_$, e) => ({
    value: {
      startedAt: 0,
      // The reading stays at its pre-compact figures until a test sets the next response's percent.
      context: {
        tokens: (seen.percent ?? percent) * 2000,
        window: 200_000,
        percent: seen.percent ?? percent,
        // /context's breakdown, only when asked: its window is the auto-compact window.
        ...(e.breakdown && seen.compactWindow ? { breakdown: { rawMaxTokens: seen.compactWindow } as never } : {}),
      },
      rateLimits: [],
    },
  }))
  on('tool.list', () => {
    if (options.noLists) throw new Error('no tool list')
    return {
      value: [
        { name: 'Read', description: 'reads', mcp: false },
        { name: 'Bash', description: 'runs', mcp: false },
        { name: 'mcp__srv__thing', description: 'thing', mcp: true },
      ],
    }
  })
  on('agent.list', () => {
    if (options.noLists) throw new Error('no agent list')
    return {
      value: seen.agents ?? [
        { id: 'a1', description: 'scan', type: 'Explore', status: 'running' },
        { id: 'a2', description: 'plan', type: 'Plan', status: 'completed' },
      ],
    }
  })
  on('session.messages', () => ({
    value: [
      {
        role: 'assistant',
        text: '',
        toolUses: [
          { tool_use_id: 't1', tool: 'Bash', input: {} },
          { tool_use_id: 't2', tool: 'Read', input: {} },
          { tool_use_id: 't3', tool: 'Read', input: {} },
        ],
      },
    ],
  }))
  on('tool.call', async (_$, e) => {
    await seen.toolGate // a test holds a call in flight by setting this
    return (seen.toolResult?.(e) ?? { result: { text: 'ok' } }) as { result: { text: string } }
  })
  on('config.list', () => ({ value: [] }))
  on('fs.read', (_$, e) => {
    const served = seen.readFile?.(e)
    if (served !== undefined) return { value: served }
    if (e.path.endsWith('pokedex.json')) return { value: JSON.stringify(SPECIES) }
    if (e.path.endsWith('growth.json')) return { value: JSON.stringify(GROWTH) }
    if (e.path.endsWith('sprite-bounds.json')) return { value: JSON.stringify(BOUNDS) }
    if (e.path.endsWith('.png')) {
      if (options.noSprites) throw new Error('no such file')
      if (e.path.endsWith('-shiny.png')) throw new Error('no such file')
      seen.spriteReads.push(e.path)
      return { value: { base64: options.shinyData === undefined ? PNG : PALETTE_PNG } }
    }
    if (e.path.endsWith('shiny.json') && options.shinyData) return { value: JSON.stringify({ '1': 'aabbccddeeff' }) }
    throw new Error(`unexpected read ${e.path}`)
  })
  on('session.compact', () => {
    seen.compacts += 1
    return { messages: [{ role: 'user' as const, text: 'summary', toolUses: [] }] }
  })
  on('ui.render', ($, e) => {
    const { Box } = $.ui.resolve(e)
    return Box({})
  })
  on('session.start', (_$, e) => ({ cwd: e.cwd }))
  on('session.measure', (_$, e) => ({ changed: e.changed }))
  on('ui.toast', (_$, e) => {
    seen.toasts.push(e.text)
    return { value: undefined }
  })
  on('turn.complete', (_$, e) => ({ text: e.answer }))
  return seen
}

const A = activeEntry

/** session.start loads in the background: give that work a moment to land. */
function settle(): Promise<void> {
  const timers = globalThis as unknown as { setTimeout: (fn: () => void, ms: number) => void }
  return new Promise(r => timers.setTimeout(r, 20))
}
const ENTRY_KEYS = new Set(['phase', 'target', 'speciesId', 'chosen', 'xp', 'eggStage', 'compacts', 'branch', 'origin', 'eggClaimed'])

/** A one-entry save; `extra` mixes entry and save fields. */
function make(entry: Partial<Entry>, extra: Record<string, unknown> = {}): Save {
  const base = newSave()
  const saveExtra: Record<string, unknown> = {}
  const entryExtra: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(extra)) (ENTRY_KEYS.has(k) ? entryExtra : saveExtra)[k] = v
  return { ...base, ...saveExtra, box: [{ ...base.box[0]!, ...entry, ...entryExtra }] }
}

function mon(id: number, xp: number, extra: Record<string, unknown> = {}): Save {
  return make({ phase: 'mon', speciesId: id, xp }, extra)
}

function hatchedEntry(id: string, speciesId: number, xp: number): Entry {
  return { ...newEntry(id, 'starter'), phase: 'mon', speciesId, xp }
}

describe('band', () => {
  test('desktop draws the sprite and a name plate: name, level, the HP-style XP bar and its numbers; no /compact hint', async ($, on) => {
    const seen = world(on)
    seen.store.set('save', mon(1, 5000, { pending: 321 }))
    await $.session.start({ cwd: '.', surface: 'desktop', isInteractive: true })
    const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...BAND })
    const svgs = (await ui.findAll({ type: 'Svg' })) as unknown as Array<{ props: { alt: string; source: string } }>
    expect(svgs.map(s => s.props.alt)).toEqual([
      expect.stringMatching(/^Bulbasaur Lv \d+/),
      expect.stringMatching(/^5-hour limit usage: no reading · XP \d+\/\d+$/),
    ])
    expect(svgs[1]!.props.source).toContain('>HP</text>')
    expect(svgs[1]!.props.source).toContain('>XP</text>')
    expect(await ui.find({ type: 'Text', text: /^Bulbasaur$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^Lv \d+$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^\d+\/\d+$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^Pending \+321 XP$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /\/compact to level up/ })).toBeUndefined()
    expect(await ui.find({ key: 'hide' })).toBeDefined()
    expect(seen.spriteReads.some(p => p.endsWith('1.png'))).toBe(true)
    await ui.unmount()
  })

  test('terminal draws the Image and the same facts as text', async ($, on) => {
    const seen = world(on)
    seen.store.set('save', mon(1, 5000, { pending: 321 }))
    await $.session.start({ cwd: '.', surface: 'terminal', isInteractive: true })
    const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
    expect(await ui.find({ type: 'Image' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^Bulbasaur$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^ HP $/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^█{24}$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^ xp $/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^━+$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /321/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /\/compact to level up/ })).toBeUndefined()
    await ui.unmount()
  })

  test('a hatched mon shows its rarity banner on both surfaces', async ($, on) => {
    const seen = world(on)
    for (const [id, label] of [[1, 'Starter'], [133, 'Rare']] as const) {
      seen.store.set('save', mon(id, 5000))
      for (const surface of ['terminal', 'desktop'] as const) {
        await $.session.start({ cwd: '.', surface, isInteractive: true })
        const ui = await $.ui.mount({ plugin: PLUGIN, surface, ...BAND })
        const text = surface === 'terminal' ? new RegExp('^\\[' + label + '\\]$') : new RegExp('^ ' + label + ' $')
        expect(await ui.find({ type: 'Text', text })).toBeDefined()
        await ui.unmount()
      }
    }
  })

  test('an egg shows no rarity banner', async ($, on) => {
    const seen = world(on)
    seen.store.set('save', make({ target: 133, chosen: true, eggStage: 0, xp: 100 }))
    for (const surface of ['terminal', 'desktop'] as const) {
      await $.session.start({ cwd: '.', surface, isInteractive: true })
      const ui = await $.ui.mount({ plugin: PLUGIN, surface, ...BAND })
      expect(await ui.find({ type: 'Text', text: /^Egg \(Eevee\)$/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /Starter|Common|Uncommon|Rare|Legendary/ })).toBeUndefined()
      await ui.unmount()
    }
  })

  test('an egg shows its crack stage and the egg sprite', async ($, on) => {
    const seen = world(on)
    seen.store.set('save', make({ target: 1, chosen: true, eggStage: 1, xp: 900 }))
    await $.session.start({ cwd: '.', surface: 'terminal', isInteractive: true })
    const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
    expect(await ui.find({ type: 'Text', text: /^Egg \(Bulbasaur\)$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^Lv 2$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /\d\/3|crack|hatch at/i })).toBeUndefined()
    expect(seen.spriteReads.some(p => p.endsWith('egg.png'))).toBe(true)
    await ui.unmount()
  })

  test('the context line shows real counts on both surfaces', async ($, on) => {
    const seen = world(on, 62)
    seen.store.set('save', mon(1, 5000))
    for (const surface of ['desktop', 'terminal'] as const) {
      await $.session.start({ cwd: '.', surface, isInteractive: true })
      const ui = await $.ui.mount({ plugin: PLUGIN, surface, ...BAND })
      expect(await ui.find({ type: 'Text', text: /Context 62% · 124K \/ 200K/ })).toBeDefined()
      await ui.unmount()
    }
  })

  test('a shiny is drawn in its own colours with ✨ on both surfaces; without the data it keeps the normal ones', async ($, on) => {
    const seen = world(on, 20, { shinyData: true })
    for (const surface of ['desktop', 'terminal'] as const) {
      seen.store.set('save', make({ phase: 'mon', speciesId: 1, xp: 5000, shiny: true }))
      await $.session.start({ cwd: '.', surface, isInteractive: true })
      const ui = await $.ui.mount({ plugin: PLUGIN, surface, ...BAND })
      expect(await ui.find({ type: 'Text', text: /^Bulbasaur ✨$/ })).toBeDefined()
      const drawn = JSON.stringify(await ui.find({ type: surface === 'desktop' ? 'Svg' : 'Image' }))
      expect(drawn).toContain(PALETTE_PNG_SHINY)
      if (surface === 'desktop') expect(drawn).toContain('shiny')
      await ui.unmount()
    }
  })

  test('with no shiny data a shiny still shows, in the normal colours', async ($, on) => {
    const seen = world(on, 20, { shinyData: false })
    seen.store.set('save', make({ phase: 'mon', speciesId: 1, xp: 5000, shiny: true }))
    await $.session.start({ cwd: '.', surface: 'desktop', isInteractive: true })
    const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...BAND })
    expect(JSON.stringify(await ui.find({ type: 'Svg' }))).toContain(PALETTE_PNG)
    await ui.unmount()
  })

  test('the background shows from Lv 15, never on an egg', async ($, on) => {
    const seen = world(on, 20)
    const lv = (n: number) => GROWTH['medium-slow'][n]!
    for (const [save, has] of [[mon(1, lv(14)), false], [mon(1, lv(15)), true], [make({}), false]] as const) {
      seen.store.set('save', save)
      await $.session.start({ cwd: '.', surface: 'desktop', isInteractive: true })
      const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...BAND })
      expect(JSON.stringify(await ui.find({ type: 'Svg' })).includes('#scene')).toBe(has)
      await ui.unmount()
    }
  })

  test('the plate shows !hint, milestone progress, and the box size when it holds more than one', async ($, on) => {
    const seen = world(on)
    for (const surface of ['desktop', 'terminal'] as const) {
      seen.store.set('save', { ...mon(1, 5000, { milestone: 14 }), box: [hatchedEntry('a1', 1, 5000), newEntry('a2', 'milestone', 4), newEntry('a3', 'milestone', 4)], activeId: 'a1' })
      await $.session.start({ cwd: '.', surface, isInteractive: true })
      const ui = await $.ui.mount({ plugin: PLUGIN, surface, ...BAND })
      expect(await ui.find({ key: 'hint' })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /New egg \(14\/15\) · Box 3/ })).toBeDefined()
      await ui.unmount()
    }
  })

  test('a single entry shows no box count', async ($, on) => {
    const seen = world(on)
    seen.store.set('save', mon(1, 5000))
    await $.session.start({ cwd: '.', surface: 'desktop', isInteractive: true })
    const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...BAND })
    expect(await ui.find({ type: 'Text', text: /^New egg \(0\/15\)$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Box \d/ })).toBeUndefined()
    await ui.unmount()
  })

  test('!hint opens the help with the configured decay line, Cancel closes it, on both surfaces', async ($, on) => {
    const seen = world(on, 20)
    for (const surface of ['desktop', 'terminal'] as const) {
      seen.store.set('save', mon(1, 5000))
      await $.session.start({ cwd: '.', surface, isInteractive: true })
      const ui = await $.ui.mount({ plugin: PLUGIN, surface, ...BAND, props: { ...BAND.props, maxRows: 40 } })
      expect(await ui.find({ key: 'hint-cancel' })).toBeUndefined()
      expect(await ui.find({ type: 'Text', text: /\/compact to level up:/ })).toBeUndefined()
      await ui.press({ key: 'hint' })
      expect(await ui.find({ type: 'Text', text: /\/compact to level up: it applies pending XP/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /decays 2%\/turn at 80%\+/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /\/clawd-mon switch <name\|#>/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /\/clawd-mon reset-all confirm/ })).toBeDefined()
      expect(await ui.find({ key: 'hint-cancel' })).toBeDefined()
      await ui.press({ key: 'hint-cancel' })
      expect(await ui.find({ key: 'hint-cancel' })).toBeUndefined()
      expect(await ui.find({ type: 'Text', text: /\/compact to level up:/ })).toBeUndefined()
      await ui.unmount()
    }
  })

  test('/clawd-mon hint opens the help', async ($, on) => {
    const seen = world(on, 20)
    seen.store.set('save', mon(1, 5000))
    await $.session.start({ cwd: '.', surface: 'desktop', isInteractive: true })
    await $.command.run({ command: PLUGIN, args: 'hint', ...COMMAND })
    const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...BAND })
    expect(await ui.find({ key: 'hint-cancel' })).toBeDefined()
    await ui.unmount()
  })

  // The desktop app hands maxRows 12 and shows no more than that; the fixture is a 6-row terminal.
  const SIZES = [['desktop', 12], ['terminal', 6]] as const

  for (const panel of ['hint', 'dex'] as const) {
    test(`every row of a tall ${panel} is reached with the pager, and Cancel is on every page`, async ($, on) => {
      const seen = world(on, 20)
      for (const [surface, maxRows] of SIZES) {
        seen.store.set('save', mon(1, 5000))
        await $.session.start({ cwd: '.', surface, isInteractive: true })
        const want = panel === 'hint'
          ? [/\/compact to level up/, /New egg: fully evolve/, /\/clawd-mon show/, /\/clawd-mon sync|\/clawd-mon reset-all confirm/]
          : [/^Dex \d+\/\d+ · ★/, /^Starters/, /Stay cool/, /Strike first/, /Rebirth/, /Needs all three birds/]
        const ui = await $.ui.mount({ plugin: PLUGIN, surface, ...BAND, props: { ...BAND.props, maxRows } })
        await ui.press({ key: panel })
        let pages = 1
        while (pages < 20 && !(await ui.find({ type: 'Text', text: new RegExp(`^1/${pages}$`) }))) pages++
        expect(pages).toBeGreaterThan(1)
        const met = new Set<number>()
        for (let i = 0; i < pages; i++) {
          expect(await ui.find({ type: 'Text', text: new RegExp(`^${i + 1}/${pages}$`) })).toBeDefined()
          for (const [n, text] of want.entries()) if (await ui.find({ type: 'Text', text })) met.add(n)
          expect(await ui.find({ key: `${panel}-cancel` })).toBeDefined()
          await ui.press({ key: 'page-down' })
        }
        expect(met.size).toBe(want.length)
        // Past the end stays on the last page; reopening starts at the first.
        expect(await ui.find({ type: 'Text', text: new RegExp(`^${pages}/${pages}$`) })).toBeDefined()
        await ui.press({ key: 'page-up' })
        expect(await ui.find({ type: 'Text', text: new RegExp(`^${pages - 1}/${pages}$`) })).toBeDefined()
        await ui.press({ key: panel })
        await ui.press({ key: panel })
        expect(await ui.find({ type: 'Text', text: new RegExp(`^1/${pages}$`) })).toBeDefined()
        await ui.press({ key: panel })
        await ui.unmount()
      }
    })

    test(`clicking ${panel} again hides it and brings the agents back; the name plate stays throughout`, async ($, on) => {
      const seen = world(on, 20)
      for (const [surface, maxRows] of SIZES) {
        seen.store.set('save', mon(1, 5000))
        await $.session.start({ cwd: '.', surface, isInteractive: true })
        const ui = await $.ui.mount({ plugin: PLUGIN, surface, ...BAND, props: { ...BAND.props, maxRows } })
        expect(await ui.find({ type: 'Text', text: /Idle/ })).toBeDefined()
        await ui.press({ key: panel })
        expect(await ui.find({ key: `${panel}-cancel` })).toBeDefined()
        expect(await ui.find({ type: 'Text', text: /Idle/ })).toBeUndefined()
        expect(await ui.find({ type: 'Text', text: /^Bulbasaur$/ })).toBeDefined()
        await ui.press({ key: panel })
        expect(await ui.find({ key: `${panel}-cancel` })).toBeUndefined()
        expect(await ui.find({ type: 'Text', text: /Idle/ })).toBeDefined()
        expect(await ui.find({ type: 'Text', text: /^Bulbasaur$/ })).toBeDefined()
        await ui.unmount()
      }
    })
  }

  test('the dex view opens from the command on both surfaces: header, legendary rows, Cancel; Mew unmentioned', async ($, on) => {
    const seen = world(on, 20)
    for (const surface of ['desktop', 'terminal'] as const) {
      seen.store.set('save', mon(1, 5000, { dex: [1, 2, 3] }))
      await $.session.start({ cwd: '.', surface, isInteractive: true })
      const ui = await $.ui.mount({ plugin: PLUGIN, surface, ...BAND, props: { ...BAND.props, maxRows: 40 } })
      expect(await ui.find({ key: 'dex-cancel' })).toBeUndefined()
      await $.command.run({ command: PLUGIN, args: 'dex', ...COMMAND })
      const row = (re: RegExp) => ui.find({ type: 'Text', text: re })
      expect(await row(/Dex 3\/\d+ · ★ 0\/4/)).toBeDefined()
      expect(await row(/^Starters 3\/\d+ · Common 0\/\d+ · Uncommon 0\/\d+ · Rare 0\/\d+$/)).toBeDefined()
      expect(await row(/\?\?\?/)).toBeDefined()
      expect(await row(/Frozen bird of legend/)).toBeDefined()
      expect(await row(/Stay cool: 14 days without reaching 80% context/)).toBeDefined()
      expect(await row(/Born in a lab from a legend’s DNA/)).toBeDefined()
      expect(await row(/Mew\b/)).toBeUndefined()
      expect(await ui.find({ key: 'dex-cancel' })).toBeDefined()
      await ui.press({ key: 'dex-cancel' })
      expect(await ui.find({ key: 'dex-cancel' })).toBeUndefined()
      await ui.unmount()
    }
  })

  test('the dex and the help never open together: opening one closes the other', async ($, on) => {
    const seen = world(on, 20)
    seen.store.set('save', mon(1, 5000))
    await $.session.start({ cwd: '.', surface: 'desktop', isInteractive: true })
    const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...BAND })
    await ui.press({ key: 'hint' })
    expect(await ui.find({ key: 'hint-cancel' })).toBeDefined()
    await ui.press({ key: 'dex' })
    expect(await ui.find({ key: 'dex-cancel' })).toBeDefined()
    expect(await ui.find({ key: 'hint-cancel' })).toBeUndefined()
    await ui.press({ key: 'hint' })
    expect(await ui.find({ key: 'hint-cancel' })).toBeDefined()
    expect(await ui.find({ key: 'dex-cancel' })).toBeUndefined()
    await $.command.run({ command: PLUGIN, args: 'dex', ...COMMAND })
    expect(await ui.find({ key: 'hint-cancel' })).toBeUndefined()
    expect(await ui.find({ key: 'dex-cancel' })).toBeDefined()
    await ui.unmount()
  })

  test('an earned legendary shows its name and star; desktop draws a sprite for every row', async ($, on) => {
    const seen = world(on, 20)
    seen.store.set('save', mon(1, 5000, { legendsEarned: [145] }))
    await $.session.start({ cwd: '.', surface: 'desktop', isInteractive: true })
    await $.command.run({ command: PLUGIN, args: 'dex', ...COMMAND })
    const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...BAND, props: { ...BAND.props, maxRows: 40 } })
    expect(await ui.find({ type: 'Text', text: /★ Zapdos/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Dex 0\/\d+ · ★ 1\/4/ })).toBeDefined()
    expect((await ui.findAll({ type: 'Svg' })).length).toBeGreaterThanOrEqual(5)
    await ui.unmount()
  })

  test('a cool day streak that completes earns Articuno at turn.complete, with its toast', async ($, on) => {
    const seen = world(on, 20)
    seen.store.set('save', mon(25, 0, { streaks: { coolDays: 13, coolDay: '1969-12-31', coolBroken: false, strike: 0 } }))
    await $.session.start({ cwd: '.', surface: 'terminal', isInteractive: true })
    await $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: 't', reason: 'answer' })
    const saved = seen.store.get('save') as Save
    expect(saved.legendsEarned).toEqual([144])
    expect(saved.box.some(e => e.origin === 'legendary' && e.target === 144)).toBe(true)
    expect(seen.toasts).toContain('A legendary egg arrived ★ — /clawd-mon switch to hatch it')
  })

  test('a turn at the danger percent breaks the cool streak', async ($, on) => {
    const seen = world(on, 85)
    seen.store.set('save', mon(25, 0, { streaks: { coolDays: 13, coolDay: '1969-12-31', coolBroken: false, strike: 0 } }))
    await $.session.start({ cwd: '.', surface: 'terminal', isInteractive: true })
    await $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: 't', reason: 'answer' })
    const saved = seen.store.get('save') as Save
    expect(saved.streaks.coolDays).toBe(0)
    expect(saved.legendsEarned).toEqual([])
  })

  test('the 30th strike compact earns Zapdos; an auto-compact resets it', async ($, on) => {
    const seen = world(on, 70)
    seen.store.set('save', mon(25, 0, { streaks: { coolDays: 0, coolDay: null, coolBroken: false, strike: 29 } }))
    await $.session.start({ cwd: '.', surface: 'terminal', isInteractive: true })
    await $.session.compact({ trigger: 'manual', messages: MESSAGES })
    let saved = seen.store.get('save') as Save
    expect(saved.legendsEarned).toEqual([145])
    expect(seen.toasts).toContain('A legendary egg arrived ★ — /clawd-mon switch to hatch it')
    await $.session.compact({ trigger: 'auto', messages: MESSAGES })
    saved = seen.store.get('save') as Save
    expect(saved.streaks.strike).toBe(0)
  })

  test('a legendary egg shows a star in the band title', async ($, on) => {
    const seen = world(on, 20)
    const base = make({}, {})
    seen.store.set('save', { ...base, box: [{ ...base.box[0]!, origin: 'legendary', target: 144 }] })
    await $.session.start({ cwd: '.', surface: 'desktop', isInteractive: true })
    const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...BAND })
    expect(await ui.find({ type: 'Text', text: /^Egg ★$/ })).toBeDefined()
    await ui.unmount()
  })

  test('agents head the right column; the stats line under them shows context and tools, seeded from the transcript, on both surfaces', async ($, on) => {
    const seen = world(on, 62)
    seen.store.set('save', mon(1, 5000))
    for (const surface of ['desktop', 'terminal'] as const) {
      await $.session.start({ cwd: '.', surface, isInteractive: true })
      const ui = await $.ui.mount({ plugin: PLUGIN, surface, ...BAND })
      expect(await ui.find({ type: 'Text', text: /^🤖 1 running$/ })).toBeDefined()
      const line = /^Context 62% · 124K \/ 200K · Tools 2 used · 3 calls$/
      expect(await ui.find({ type: 'Text', text: line })).toBeDefined()
      await ui.unmount()
    }
  })

  test('tool calls bump the call count and the distinct tools used', async ($, on) => {
    const seen = world(on, 62)
    seen.store.set('save', mon(1, 5000))
    await $.session.start({ cwd: '.', surface: 'desktop', isInteractive: true })
    await $.tool.call({ tool: 'Grep', pattern: 'x' })
    await $.tool.call({ tool: 'Read', file_path: 'a' })
    await settle()
    const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...BAND })
    expect(await ui.find({ type: 'Text', text: /3 used · 5 calls/ })).toBeDefined()
    await ui.unmount()
  })

  test('the transcript is seeded once, not again on the next session.start', async ($, on) => {
    const seen = world(on, 62)
    seen.store.set('save', mon(1, 5000))
    await $.session.start({ cwd: '.', surface: 'desktop', isInteractive: true })
    await $.session.start({ cwd: '.', surface: 'desktop', isInteractive: true })
    await settle()
    const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...BAND })
    expect(await ui.find({ type: 'Text', text: /2 used · 3 calls/ })).toBeDefined()
    await ui.unmount()
  })

  test('agents read n/a when the engine will not list them; tools still count', async ($, on) => {
    const seen = world(on, 62, { noLists: true })
    seen.store.set('save', mon(1, 5000))
    await $.session.start({ cwd: '.', surface: 'terminal', isInteractive: true })
    const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
    expect(await ui.find({ type: 'Text', text: /^🤖 n\/a$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /· Tools \d+ used · \d+ calls$/ })).toBeDefined()
    await ui.unmount()
  })

  test('a random egg stays a surprise: no species name, and the species is stored', async ($, on) => {
    const seen = world(on)
    await $.session.start({ cwd: '.', surface: 'desktop', isInteractive: true })
    await settle()
    const stored = seen.store.get('save') as Save
    expect(A(stored).target).not.toBeNull()
    expect(A(stored).chosen).toBe(false)
    const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...BAND })
    expect(await ui.find({ type: 'Text', text: /^Egg$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^Lv 1$/ })).toBeDefined()
    await ui.unmount()
  })

  test('a missing sprite file still draws the band, with no picture', async ($, on) => {
    const seen = world(on, 62, { noSprites: true })
    seen.store.set('save', mon(1, 5000))
    await $.session.start({ cwd: '.', surface: 'desktop', isInteractive: true })
    const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...BAND })
    const svgs = (await ui.findAll({ type: 'Svg' })) as unknown as Array<{ props: { alt: string } }>
    expect(svgs.map(s => s.props.alt)).toEqual([expect.stringMatching(/^5-hour limit usage: no reading · XP /)])
    expect(await ui.find({ type: 'Text', text: /Bulbasaur/ })).toBeDefined()
    await ui.unmount()
  })

  test('context is measured against the auto-compact window, not the model window', async ($, on) => {
    const seen = world(on, 23) // 46K tokens of a 200K model window
    seen.compactWindow = 100_000
    seen.store.set('save', mon(1, 5000))
    await $.session.start({ cwd: '.', surface: 'desktop', isInteractive: true })
    await settle()
    const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...BAND })
    expect(await ui.find({ type: 'Text', text: /Context 46% · 46K \/ 100K/ })).toBeDefined()
    await ui.unmount()
    seen.compactWindow = undefined
    await $.session.start({ cwd: '.', surface: 'desktop', isInteractive: true })
    await settle()
  })

  test('recommends evolving at 60% context, not below', async ($, on) => {
    const seen = world(on, 62)
    seen.store.set('save', mon(1, 5000))
    await $.session.start({ cwd: '.', surface: 'desktop', isInteractive: true })
    let ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...BAND })
    expect(await ui.find({ type: 'Text', text: /\/compact recommended/ })).toBeDefined()
    await ui.unmount()
    await $.session.measure({
      context: { tokens: 40_000, window: 200_000, percent: 20 },
      rateLimits: [],
      changed: ['context'],
    })
    ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...BAND })
    expect(await ui.find({ type: 'Text', text: /\/compact recommended/ })).toBeUndefined()
    await ui.unmount()
  })

  test('x hides the band and /clawd-mon show brings it back', async ($, on) => {
    const seen = world(on)
    seen.store.set('save', mon(1, 5000))
    await $.session.start({ cwd: '.', surface: 'desktop', isInteractive: true })
    let ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...BAND })
    await ui.press({ key: 'hide' })
    expect(seen.store.get('isHidden')).toBe(true)
    await ui.unmount()
    ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...BAND })
    expect(await ui.find({ key: 'hide' })).toBeUndefined()
    await $.command.run({ command: PLUGIN, args: 'show', ...COMMAND })
    await ui.unmount()
    ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...BAND })
    expect(await ui.find({ key: 'hide' })).toBeDefined()
    await ui.unmount()
  })

  // The desktop app lays a band row that holds a role="dismiss" Button out as a note, and takes notes away while its
  // own card (the task list, the next step) shows: the band would be gone for as long as Claude works.
  test('no Button has the dismiss role, so the desktop app keeps the band up while Claude works', async ($, on) => {
    const seen = world(on)
    seen.store.set('save', mon(1, 5000))
    for (const surface of ['desktop', 'terminal'] as const) {
      await $.session.start({ cwd: '.', surface, isInteractive: true })
      for (const band of [BAND, WORKING]) {
        const ui = await $.ui.mount({ plugin: PLUGIN, surface, ...band })
        const buttons = await ui.findAll({ type: 'Button' })
        expect(buttons.map(b => b.key)).toContain('hide')
        expect(buttons.filter(b => b.props.role !== undefined)).toEqual([])
        await ui.unmount()
      }
    }
  })

  test('a survey in the band slot gets out of the way', async ($, on) => {
    const seen = world(on)
    seen.store.set('save', mon(1, 5000))
    await $.session.start({ cwd: '.', surface: 'desktop', isInteractive: true })
    const ui = await $.ui.mount({
      plugin: PLUGIN,
      surface: 'desktop',
      ...BAND,
      props: { ...BAND.props, hasSurvey: true },
    })
    expect(await ui.find({ type: 'Text', text: /^\/compact to level up$/ })).toBeUndefined()
    await ui.unmount()
  })
})

describe('hooks', () => {
  test('turn.complete banks real token usage as pending XP, not applied XP', async ($, on) => {
    const seen = world(on, 20)
    seen.store.set('save', mon(25, 0))
    await $.session.start({ cwd: '.', surface: 'terminal', isInteractive: true })
    await $.turn.complete({
      answer: 'ok',
      durationMs: 10,
      isAborted: false,
      turnId: 't1',
      reason: 'answer',
      usage: {
        model: 'm',
        input_tokens: 1000,
        output_tokens: 500,
        cache_creation_input_tokens: 500,
        cache_read_input_tokens: 900_000,
      },
    })
    const saved = seen.store.get('save') as Save
    expect(saved.pending).toBe(2) // 2,000 new tokens; cache reads do not count
    expect(A(saved).xp).toBe(0)
  })

  test('a turn at 80%+ context decays pending by 2%', async ($, on) => {
    const seen = world(on, 85)
    seen.store.set('save', mon(25, 0, { pending: 1000 }))
    await $.session.start({ cwd: '.', surface: 'terminal', isInteractive: true })
    await $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: 't', reason: 'answer' })
    const saved = seen.store.get('save') as Save
    expect(saved.pending).toBeLessThan(1000)
    expect(saved.pending).toBeGreaterThan(970)
  })

  test('a compact from another plugin applies the bank through the session.compact hook', async ($, on) => {
    const seen = world(on, 70)
    seen.store.set('save', mon(25, 0, { pending: 400 }))
    await $.session.start({ cwd: '.', surface: 'terminal', isInteractive: true })
    await $.session.compact({ trigger: 'manual', messages: MESSAGES })
    const saved = seen.store.get('save') as Save
    expect(saved.pending).toBe(0)
    expect(A(saved).xp).toBe(400)
  })

  test('a plugin-trigger compact through the hook applies once', async ($, on) => {
    const seen = world(on, 70)
    seen.store.set('save', mon(25, 0, { pending: 400 }))
    await $.session.start({ cwd: '.', surface: 'terminal', isInteractive: true })
    await $.session.compact({ trigger: 'plugin', messages: MESSAGES })
    const saved = seen.store.get('save') as Save
    expect(A(saved).xp).toBe(400)
    expect(saved.lifetime.compacts).toBe(1)
  })

  test('an auto-compact applies half of the pending XP', async ($, on) => {
    const seen = world(on, 70)
    seen.store.set('save', mon(25, 0, { pending: 400 }))
    await $.session.start({ cwd: '.', surface: 'terminal', isInteractive: true })
    await $.session.compact({ trigger: 'auto', messages: MESSAGES })
    const saved = seen.store.get('save') as Save
    expect(saved.pending).toBe(0)
    expect(A(saved).xp).toBe(200)
  })

  /**
   * The main transcript, as a JSONL file the engine appends to. On a managed machine sec-default sends
   * session.compact on past clawd-mon, so a compact (auto or /compact) shows only as a compact_boundary row.
   */
  function transcript(on: On, seen: Counters, initial = '{"type":"user","message":{"role":"user","content":"héllo ✓"}}\n') {
    const PATH = '/t/session.jsonl'
    const file = { text: initial }
    const bytes = (s: string) => new TextEncoder().encode(s)
    // fs hooks get the path resolved and with native separators: /t/... on macOS and Linux, C:\t\... on Windows
    const isPath = (p: string) => p.replace(/\\/g, '/').endsWith(PATH)
    on('session.info', () => ({ value: { transcriptPath: PATH } as never }))
    on('fs.stat', (_$, e) => {
      if (!isPath(e.path)) throw new Error(`unexpected stat ${e.path}`)
      return { value: { kind: 'file', size: bytes(file.text).length, mtimeMs: 0, isLink: false } }
    })
    seen.readFile = e => {
      if (!isPath(e.path)) return undefined
      const all = bytes(file.text)
      const from = e.offset ?? 0
      return new TextDecoder().decode(all.slice(from, e.length === undefined ? undefined : from + e.length))
    }
    let n = 0
    return {
      /** Appends a compact_boundary row as Claude Code writes it, plus the summary row after it. */
      compact(trigger: 'auto' | 'manual', preTokens: number) {
        n += 1
        const meta = { trigger, preTokens, postTokens: 9000, precomputed: trigger === 'auto' }
        file.text +=
          JSON.stringify({ type: 'system', subtype: 'compact_boundary', content: 'Conversation compacted', compactMetadata: meta, uuid: `b${n}`, timestamp: '2026-12-03T00:00:00.000Z' }) +
          '\n' +
          JSON.stringify({ type: 'user', message: { role: 'user', content: 'This session is being continued… ✓' } }) +
          '\n'
      },
      append(row: string) {
        file.text += row
      },
    }
  }

  const TURN = { answer: '', durationMs: 1, isAborted: false, turnId: 't', reason: 'answer' } as const

  test('an auto-compact the hook never saw applies half the bank from the transcript, once', async ($, on) => {
    const seen = world(on, 70)
    const t = transcript(on, seen)
    seen.store.set('save', mon(25, 0, { pending: 400, streaks: { coolDays: 0, coolDay: null, coolBroken: false, strike: 5 } }))
    await $.session.start({ cwd: '.', surface: 'terminal', isInteractive: true })
    await settle()
    t.compact('auto', 140_000) // 70% of the 200K window
    await $.turn.complete(TURN)
    let saved = seen.store.get('save') as Save
    expect(saved.pending).toBe(0)
    expect(A(saved).xp).toBe(200)
    expect(A(saved).compacts).toBe(1)
    expect(saved.lifetime.compacts).toBe(1)
    expect(saved.streaks.strike).toBe(0) // an auto-compact breaks the Zapdos run
    await $.turn.complete(TURN)
    saved = seen.store.get('save') as Save
    expect(A(saved).xp).toBe(200)
    expect(saved.lifetime.compacts).toBe(1)
  })

  test('a /compact the hook never saw applies the whole bank from the transcript, once', async ($, on) => {
    const seen = world(on, 70)
    const t = transcript(on, seen)
    seen.store.set('save', mon(25, 0, { pending: 400, streaks: { coolDays: 0, coolDay: null, coolBroken: false, strike: 5 } }))
    await $.session.start({ cwd: '.', surface: 'terminal', isInteractive: true })
    await settle()
    t.compact('manual', 140_000)
    await $.turn.complete(TURN)
    await $.turn.complete(TURN)
    const saved = seen.store.get('save') as Save
    expect(saved.pending).toBe(0)
    expect(A(saved).xp).toBe(400)
    expect(saved.lifetime.compacts).toBe(1)
    expect(saved.streaks.strike).toBe(6)
  })

  test('compacts already in the transcript when the session starts are history', async ($, on) => {
    const seen = world(on, 70)
    const t = transcript(on, seen)
    t.compact('auto', 140_000)
    seen.store.set('save', mon(25, 0, { pending: 400 }))
    await $.session.start({ cwd: '.', surface: 'terminal', isInteractive: true })
    await settle()
    await $.turn.complete(TURN)
    const saved = seen.store.get('save') as Save
    expect(A(saved).xp).toBe(0)
    expect(saved.lifetime.compacts).toBe(0)
  })

  test('a compact the session.compact hook saw is not applied again from the transcript', async ($, on) => {
    const seen = world(on, 70)
    const t = transcript(on, seen)
    seen.store.set('save', mon(25, 0, { pending: 400 }))
    await $.session.start({ cwd: '.', surface: 'terminal', isInteractive: true })
    await settle()
    await $.session.compact({ trigger: 'auto', messages: MESSAGES })
    t.compact('auto', 140_000)
    await $.turn.complete(TURN)
    let saved = seen.store.get('save') as Save
    expect(A(saved).xp).toBe(200)
    expect(saved.lifetime.compacts).toBe(1)
    // The next compact the hook does not see still counts.
    seen.store.set('save', { ...saved, pending: 100 })
    t.compact('manual', 140_000)
    await $.turn.complete(TURN)
    saved = seen.store.get('save') as Save
    expect(A(saved).xp).toBe(300)
    expect(saved.lifetime.compacts).toBe(2)
  })

  test('a boundary row still being written is read whole at the next turn', async ($, on) => {
    const seen = world(on, 70)
    const t = transcript(on, seen)
    seen.store.set('save', mon(25, 0, { pending: 400 }))
    await $.session.start({ cwd: '.', surface: 'terminal', isInteractive: true })
    await settle()
    const row = JSON.stringify({ type: 'system', subtype: 'compact_boundary', compactMetadata: { trigger: 'auto', preTokens: 140_000 }, uuid: 'bx' })
    t.append(row.slice(0, 40))
    await $.turn.complete(TURN)
    expect(A(seen.store.get('save') as Save).xp).toBe(0)
    t.append(row.slice(40) + '\n')
    await $.turn.complete(TURN)
    expect(A(seen.store.get('save') as Save).xp).toBe(200)
  })

  test('the old /compact reading left in the store is cleared at session.start', async ($, on) => {
    const seen = world(on, 70)
    seen.store.set('compactAwaited', { tokens: 1, percent: 1 })
    await $.session.start({ cwd: '.', surface: 'terminal', isInteractive: true })
    await settle()
    expect(seen.store.has('compactAwaited')).toBe(false)
  })


  test('a precompute applies nothing', async ($, on) => {
    const seen = world(on, 70)
    seen.store.set('save', mon(25, 0, { pending: 400 }))
    await $.session.start({ cwd: '.', surface: 'terminal', isInteractive: true })
    await $.session.compact({ trigger: 'precompute', messages: MESSAGES })
    expect((seen.store.get('save') as Save).pending).toBe(400)
  })

  test('a write by another session between load and set is not lost', async ($, on) => {
    const seen = world(on, 20)
    seen.store.set('save', mon(25, 0, { pending: 100 }))
    await $.session.start({ cwd: '.', surface: 'terminal', isInteractive: true })
    // The second read of the save in the next mutation is the re-check: another session
    // writes just before it answers.
    seen.saveReads = 0
    seen.onSaveRead = n => {
      if (n !== 2) return
      const other = seen.store.get('save') as Save
      seen.store.set('save', { ...other, rev: other.rev + 1, pending: other.pending + 500 })
    }
    await $.turn.complete({
      answer: '',
      durationMs: 1,
      isAborted: false,
      turnId: 't',
      reason: 'answer',
      usage: { model: 'm', input_tokens: 2000, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
    })
    const saved = seen.store.get('save') as Save
    expect(saved.pending).toBe(602) // 100 + the other session's 500 + our 2
    expect(saved.rev).toBeGreaterThanOrEqual(2)
  })

  test('the command registers and reset-all needs confirm, then wipes the store', async ($, on) => {
    const seen = world(on)
    seen.store.set('save', mon(3, 99_999, { pending: 5 }))
    seen.store.set('isHidden', true)
    await $.session.start({ cwd: '.', surface: 'terminal', isInteractive: true })
    const ask = await $.command.run({ command: PLUGIN, args: 'reset-all', ...COMMAND })
    expect(ask.text).toMatch(/confirm/)
    expect(A(seen.store.get('save') as Save).speciesId).toBe(3)
    const done = await $.command.run({ command: PLUGIN, args: 'reset-all confirm', ...COMMAND })
    expect(done.text).toMatch(/fresh/i)
    const after = seen.store.get('save') as Save | undefined
    expect(after === undefined || A(after).phase === 'egg').toBe(true)
    expect(seen.store.get('isHidden')).toBeUndefined()
  })

  test('release removes an entry and keeps the totals in the store', async ($, on) => {
    const seen = world(on)
    seen.store.set('save', {
      ...make({}, {}),
      lifetime: { tokens: 9, xp: 9, compacts: 9, hatches: 1, evolutions: 2 },
      box: [hatchedEntry('a1', 3, 99_999), hatchedEntry('a2', 25, 5000)],
    })
    await $.session.start({ cwd: '.', surface: 'terminal', isInteractive: true })
    const ask = await $.command.run({ command: PLUGIN, args: 'release 1', ...COMMAND })
    expect(ask.text).toMatch(/confirm/)
    expect((seen.store.get('save') as Save).box).toHaveLength(2)
    await $.command.run({ command: PLUGIN, args: 'release 1 confirm', ...COMMAND })
    const saved = seen.store.get('save') as Save
    expect(saved.box.map(e => e.id)).toEqual(['a2'])
    expect(saved.activeId).toBe('a2')
    expect(saved.lifetime.evolutions).toBe(2)
  })

  test('switch changes who gains xp on the next compact', async ($, on) => {
    const seen = world(on, 70)
    seen.store.set('save', { ...make({}, { pending: 400 }), box: [hatchedEntry('a1', 25, 0), hatchedEntry('a2', 4, 0)] })
    await $.session.start({ cwd: '.', surface: 'terminal', isInteractive: true })
    const r = await $.command.run({ command: PLUGIN, args: 'switch charmander', ...COMMAND })
    expect(r.text).toMatch(/Active: Charmander/)
    await $.session.compact({ trigger: 'manual', messages: MESSAGES })
    const saved = seen.store.get('save') as Save
    expect(saved.box[0]!.xp).toBe(0)
    expect(saved.box[1]!.xp).toBeGreaterThan(0)
  })

  test('box command lists the entries', async ($, on) => {
    const seen = world(on)
    seen.store.set('save', { ...make({}, {}), box: [hatchedEntry('a1', 25, 5000), { ...newEntry('a2', 'milestone', 4) }] })
    await $.session.start({ cwd: '.', surface: 'terminal', isInteractive: true })
    const r = await $.command.run({ command: PLUGIN, args: 'box', ...COMMAND })
    expect(r.text).toMatch(/Box \(2\)/)
    expect(r.text).toMatch(/1\. \* Pikachu Lv \d+/)
    expect(r.text).toMatch(/2\.   Egg Lv 1/)
  })

  test('a milestone compact toasts the new egg and adds it to the box', async ($, on) => {
    const seen = world(on, 70)
    seen.store.set('save', mon(25, 0, { pending: 10, milestone: 14 }))
    await $.session.start({ cwd: '.', surface: 'terminal', isInteractive: true })
    await $.session.compact({ trigger: 'manual', messages: MESSAGES })
    const saved = seen.store.get('save') as Save
    expect(saved.box).toHaveLength(2)
    expect(saved.milestone).toBe(0)
    expect(saved.activeId).toBe(saved.box[0]!.id)
    expect(seen.toasts).toContain('A new egg arrived — /clawd-mon switch to hatch it')
  })

  test('first run with an empty store starts an egg', async ($, on) => {
    const seen = world(on)
    await $.session.start({ cwd: '.', surface: 'desktop', isInteractive: true })
    const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...BAND })
    expect(await ui.find({ type: 'Text', text: /^Egg$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^Lv 1$/ })).toBeDefined()
    await ui.unmount()
  })
})

describe('agents column', () => {
  const STATS = /^Context 62% · 124K \/ 200K · Tools/
  const ACTION_ROWS = /^(Current action|Agent \d+) - /

  const agentRows = async (ui: { findAll: (q: object) => Promise<unknown[]> }) => (await ui.findAll({ type: 'Text', text: ACTION_ROWS })).length

  test('no tabs: the name plate and the agents show together, the context as numbers with no bar, on both surfaces', async ($, on) => {
    const seen = world(on, 62)
    seen.store.set('save', mon(1, 5000, { pending: 321 }))
    for (const surface of ['desktop', 'terminal'] as const) {
      await $.session.start({ cwd: '.', surface, isInteractive: true })
      const ui = await $.ui.mount({ plugin: PLUGIN, surface, ...BAND })
      expect(await ui.find({ key: 'tab-actions' })).toBeUndefined()
      expect(await ui.find({ key: 'tab-levels' })).toBeUndefined()
      expect(await ui.find({ type: 'Text', text: /^Current action - Idle$/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: STATS })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /^Pending \+321 XP$/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /^New egg \(0\/15\)$/ })).toBeDefined()
      // Only the XP bar is a bar: no context bar, in blocks or as an Svg.
      expect(await ui.findAll({ type: 'Text', text: /[█░]{5}/ })).toHaveLength(surface === 'terminal' ? 1 : 0)
      if (surface === 'desktop') expect(await ui.findAll({ type: 'Svg' })).toHaveLength(2)
      await ui.unmount()
    }
  })

  test('the plate has name, rarity and level; the header has agents, !hint, dex and ×; on both surfaces', async ($, on) => {
    const seen = world(on)
    seen.store.set('save', mon(1, 5000))
    for (const surface of ['desktop', 'terminal'] as const) {
      await $.session.start({ cwd: '.', surface, isInteractive: true })
      const ui = await $.ui.mount({ plugin: PLUGIN, surface, ...BAND })
      expect(await ui.find({ type: 'Text', text: /^Bulbasaur$/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /Starter/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /^Lv \d+$/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /^🤖 \d+ running$/ })).toBeDefined()
      expect(await ui.find({ key: 'hint' })).toBeDefined()
      expect(await ui.find({ key: 'dex' })).toBeDefined()
      expect(await ui.find({ key: 'hide' })).toBeDefined()
      await ui.unmount()
    }
  })

  test('the Advice row shows when a compact is recommended', async ($, on) => {
    const seen = world(on, 62)
    seen.store.set('save', mon(1, 5000))
    for (const surface of ['desktop', 'terminal'] as const) {
      await $.session.start({ cwd: '.', surface, isInteractive: true })
      const ui = await $.ui.mount({ plugin: PLUGIN, surface, ...BAND })
      expect(await ui.find({ type: 'Text', text: /\/compact recommended/ })).toBeDefined()
      await ui.unmount()
    }
  })

  test('the context numbers follow the thresholds in colour, now that there is no bar', async ($, on) => {
    const seen = world(on, 20)
    seen.store.set('save', mon(1, 5000))
    const colour = async () => {
      const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
      const stats = (await ui.find({ type: 'Text', text: /^Context \d+%/ })) as unknown as { props: { color?: string } } | undefined
      await ui.unmount()
      return stats?.props.color
    }
    await $.session.start({ cwd: '.', surface: 'terminal', isInteractive: true })
    expect(await colour()).toBe(GREEN)
    await $.session.measure({ context: { tokens: 170_000, window: 200_000, percent: 85 }, rateLimits: [], changed: ['context'] })
    expect(await colour()).toBe(RED)
  })

  test('HP is the 5-hour window left: green, orange at half, red at 10 and below; the last reading stays', async ($, on) => {
    const seen = world(on, 20)
    seen.store.set('save', mon(1, 5000))
    const fiveHour = (percentUsed: number) => [{ kind: 'seven_day', percentUsed: 1 }, { kind: 'five_hour', percentUsed, resetsAt: new Date(2026, 11, 20, 15, 40).toISOString() }]
    const terminal = async () => {
      const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
      const bar = (await ui.find({ type: 'Text', text: /^█*░*$/ })) as unknown as { props: { color?: string } }
      const full = await ui.find({ type: 'Text', text: /^█{24}$/ })
      const two = await ui.find({ type: 'Text', text: /^█{2}░{22}$/ })
      await ui.unmount()
      return { color: bar.props.color, filled: full ? 24 : two ? 2 : -1 }
    }
    const desktop = async () => {
      const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...BAND })
      const svgs = (await ui.findAll({ type: 'Svg' })) as unknown as Array<{ props: { alt: string; source: string } }>
      // The hover card: a hidden absolute Box under the bar; the surface shows it while the pointer is on the bar.
      const card = ((await ui.findAll({ type: 'Box' })) as unknown as Array<{ props: { position?: string; display?: string }; text?: string }>)
        .find(b => b.props.position === 'absolute' && b.props.display === 'none')
      const tip = card?.text
      await ui.unmount()
      const bar = svgs.find(s => s.props.source.includes('>HP</text>'))!
      return { alt: bar.props.alt, tip, fill: bar.props.source.match(/data-bar="hp-fill"[^>]*fill="([^"]+)"/)?.[1], xp: bar.props.source.match(/data-bar="xp-fill"[^>]*fill="([^"]+)"/)?.[1] }
    }
    const measure = (rateLimits: Array<{ kind: string; percentUsed: number; resetsAt?: string }>) =>
      $.session.measure({ context: { tokens: 40_000, window: 200_000, percent: 20 }, rateLimits, changed: ['rateLimits'] })
    await $.session.start({ cwd: '.', surface: 'terminal', isInteractive: true })
    expect((await terminal()).color).toBe(GREEN)
    expect((await terminal()).filled).toBe(24)
    await measure(fiveHour(30))
    expect((await terminal()).color).toBe(GREEN)
    expect((await desktop()).fill).toBe(GREEN)
    expect((await desktop()).alt).toMatch(/^HP 70% · 5-hour limit usage 30% · resets 3:40 PM · XP \d+\/\d+$/)
    expect((await desktop()).tip).toBe('HP 70% · 5-hour limit usage 30% · resets 3:40 PM')
    await measure(fiveHour(50))
    expect((await terminal()).color).toBe(AMBER)
    expect((await desktop()).fill).toBe(AMBER)
    await measure(fiveHour(89))
    expect((await terminal()).color).toBe(AMBER)
    await measure(fiveHour(92))
    expect((await terminal()).color).toBe(RED)
    expect((await terminal()).filled).toBe(2)
    expect((await desktop()).fill).toBe(RED)
    expect((await desktop()).xp).toBe(XP_BLUE)
    // A measurement with no 5-hour reading keeps the last one.
    await measure([])
    expect((await terminal()).color).toBe(RED)
  })

  test('XP numbers take the pending text style: dim, not bold, on both surfaces', async ($, on) => {
    const seen = world(on)
    seen.store.set('save', mon(1, 5000, { pending: 321 }))
    for (const surface of ['terminal', 'desktop'] as const) {
      await $.session.start({ cwd: '.', surface, isInteractive: true })
      const ui = await $.ui.mount({ plugin: PLUGIN, surface, ...BAND })
      const numbers = (await ui.find({ type: 'Text', text: /^\d+\/\d+$/ })) as unknown as { props: { bold?: boolean; dimColor?: boolean } }
      expect(numbers.props.bold).toBeFalsy()
      expect(numbers.props.dimColor).toBe(true)
      await ui.unmount()
    }
  })

  test('terminal: at most three action rows; the rest fold into (+N more)', async ($, on) => {
    const seen = world(on, 62)
    seen.agents = ['a', 'b', 'c', 'd', 'e', 'f'].map(id => ({ id, description: `job ${id}`, type: 'Explore', status: 'running' as const }))
    seen.store.set('save', mon(1, 5000))
    await $.session.start({ cwd: '.', surface: 'terminal', isInteractive: true })
    const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
    expect(await agentRows(ui)).toBe(3)
    expect(await ui.find({ type: 'Text', text: /\(\+4 more\)$/ })).toBeDefined()
    await ui.unmount()
  })

  test('agents from $.agent.list show as rows; finished ones do not', async ($, on) => {
    const seen = world(on)
    seen.agents = [
      { id: 'a1', name: 'scout', description: 'scan', type: 'Explore', status: 'running' },
      { id: 'a2', description: 'plan', type: 'Plan', status: 'completed' },
      { id: 'a3', description: 'review', type: 'Plan', status: 'idle' },
    ]
    seen.store.set('save', mon(1, 5000))
    for (const surface of ['desktop', 'terminal'] as const) {
      await $.session.start({ cwd: '.', surface, isInteractive: true })
      const ui = await $.ui.mount({ plugin: PLUGIN, surface, ...BAND })
      expect(await ui.find({ type: 'Text', text: /^Agent 1 - scout - scan$/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /^Agent 2 - Waiting$/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /plan/ })).toBeUndefined()
      expect(await agentRows(ui)).toBe(3)
      await ui.unmount()
    }
  })

  test('a tool call shows its label while in flight and clears after, on both surfaces', async ($, on) => {
    const seen = world(on)
    seen.store.set('save', mon(1, 5000))
    for (const surface of ['desktop', 'terminal'] as const) {
      await $.session.start({ cwd: '.', surface, isInteractive: true })
      let release: () => void = () => undefined
      seen.toolGate = new Promise<void>(r => (release = r))
      const call = $.tool.call({ tool: 'Grep', pattern: 'x', tool_use_id: 'tu-grep' })
      await new Promise(r => setTimeout(r, 20))
      const busy = await $.ui.mount({ plugin: PLUGIN, surface, ...WORKING })
      expect(await busy.find({ type: 'Text', text: /^Current action - Gathering context$/ })).toBeDefined()
      await busy.unmount()
      release()
      await call
      const after = await $.ui.mount({ plugin: PLUGIN, surface, ...BAND })
      expect(await after.find({ type: 'Text', text: /^Current action - Idle$/ })).toBeDefined()
      expect(await after.find({ type: 'Text', text: /Gathering context/ })).toBeUndefined()
      await after.unmount()
      seen.toolGate = undefined
    }
  })

  test('a failing tool call still clears the label', async ($, on) => {
    const seen = world(on)
    seen.store.set('save', mon(1, 5000))
    await $.session.start({ cwd: '.', surface: 'terminal', isInteractive: true })
    seen.toolResult = () => {
      throw new Error('tool exploded')
    }
    await $.tool.call({ tool: 'Bash', command: 'x', tool_use_id: 'tu-bash' }).catch(() => undefined)
    const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
    expect(await ui.find({ type: 'Text', text: /^Current action - Idle$/ })).toBeDefined()
    await ui.unmount()
  })

  test('a Skill call names the skill', async ($, on) => {
    const seen = world(on)
    seen.store.set('save', mon(1, 5000))
    await $.session.start({ cwd: '.', surface: 'terminal', isInteractive: true })
    let release: () => void = () => undefined
    seen.toolGate = new Promise<void>(r => (release = r))
    const call = $.tool.call({ tool: 'Skill', skill: 'pdf', tool_use_id: 'tu-skill' })
    await new Promise(r => setTimeout(r, 20))
    const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...WORKING })
    expect(await ui.find({ type: 'Text', text: /^Current action - Using pdf skill$/ })).toBeDefined()
    await ui.unmount()
    release()
    await call
  })

  test('a TodoWrite in_progress item shows as the Current action; none left goes back to Idle', async ($, on) => {
    const seen = world(on)
    seen.store.set('save', mon(1, 5000))
    for (const surface of ['desktop', 'terminal'] as const) {
      await $.session.start({ cwd: '.', surface, isInteractive: true })
      await $.tool.call({
        tool: 'TodoWrite',
        tool_use_id: 'tu-todo',
        todos: [
          { content: 'Write tests', activeForm: 'Writing tests', status: 'in_progress' },
          { content: 'Ship it', activeForm: 'Shipping it', status: 'pending' },
        ],
      })
      let ui = await $.ui.mount({ plugin: PLUGIN, surface, ...BAND })
      expect(await ui.find({ type: 'Text', text: /^Current action - Writing tests$/ })).toBeDefined()
      await ui.unmount()
      await $.tool.call({
        tool: 'TodoWrite',
        tool_use_id: 'tu-todo2',
        todos: [{ content: 'Write tests', activeForm: 'Writing tests', status: 'completed' }],
      })
      ui = await $.ui.mount({ plugin: PLUGIN, surface, ...BAND })
      expect(await ui.find({ type: 'Text', text: /^Current action - Idle$/ })).toBeDefined()
      await ui.unmount()
    }
  })

  test('a TodoWrite item with no activeForm uses its content', async ($, on) => {
    const seen = world(on)
    seen.store.set('save', mon(1, 5000))
    await $.session.start({ cwd: '.', surface: 'terminal', isInteractive: true })
    await $.tool.call({ tool: 'TodoWrite', tool_use_id: 'tu', todos: [{ content: 'Fix the bug', status: 'in_progress' }] })
    const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
    expect(await ui.find({ type: 'Text', text: /^Current action - Fix the bug$/ })).toBeDefined()
    await ui.unmount()
  })

  test('TaskCreate then TaskUpdate in_progress names the task; completing it clears it', async ($, on) => {
    const seen = world(on)
    seen.store.set('save', mon(1, 5000))
    await $.session.start({ cwd: '.', surface: 'terminal', isInteractive: true })
    seen.toolResult = e => (e.tool === 'TaskCreate' ? { result: { task: { id: '7' } } } : { result: { text: 'ok' } })
    await $.tool.call({ tool: 'TaskCreate', tool_use_id: 'tc', subject: 'Port the parser', activeForm: 'Porting the parser' })
    let ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
    expect(await ui.find({ type: 'Text', text: /^Current action - Idle$/ })).toBeDefined() // pending, not started
    await ui.unmount()
    await $.tool.call({ tool: 'TaskUpdate', tool_use_id: 'tu', taskId: '7', status: 'in_progress' })
    ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
    expect(await ui.find({ type: 'Text', text: /^Current action - Porting the parser$/ })).toBeDefined()
    await ui.unmount()
    await $.tool.call({ tool: 'TaskUpdate', tool_use_id: 'tu2', taskId: '7', status: 'completed' })
    ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
    expect(await ui.find({ type: 'Text', text: /^Current action - Idle$/ })).toBeDefined()
    await ui.unmount()
  })

  test('a subagent tool call is not mistaken for the main loop, and its TodoWrite sets no task', async ($, on) => {
    const seen = world(on)
    seen.agents = [{ id: 'a1', description: 'scan', type: 'Explore', status: 'running' }]
    seen.store.set('save', mon(1, 5000))
    await $.session.start({ cwd: '.', surface: 'terminal', isInteractive: true })
    let release: () => void = () => undefined
    seen.toolGate = new Promise<void>(r => (release = r))
    const call = $.tool.call({ tool: 'Edit', tool_use_id: 'tu-sub', agentId: 'a1' })
    await new Promise(r => setTimeout(r, 20))
    const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...WORKING })
    expect(await ui.find({ type: 'Text', text: /^Current action - Idle$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^Agent 1 - Editing files · scan$/ })).toBeDefined()
    await ui.unmount()
    release()
    await call
    seen.toolGate = undefined
    await $.tool.call({ tool: 'TodoWrite', tool_use_id: 'tu-sub2', agentId: 'a1', todos: [{ content: 'x', activeForm: 'Sub work', status: 'in_progress' }] })
    const after = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
    expect(await after.find({ type: 'Text', text: /Sub work/ })).toBeUndefined()
    await after.unmount()
  })

  test('the Actions tab stays quiet when the engine will not list agents', async ($, on) => {
    const seen = world(on, 62, { noLists: true })
    seen.store.set('save', mon(1, 5000))
    await $.session.start({ cwd: '.', surface: 'terminal', isInteractive: true })
    const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...BAND })
    expect(await ui.find({ type: 'Text', text: /^Current action - Idle$/ })).toBeDefined()
    expect(await agentRows(ui)).toBe(1)
    await ui.unmount()
  })
})

describe('sync over Remote Control', () => {
  const LISTING = ['Peer sessions (2):', '  snowflake [3bd685]  ·  Remote Control  ·  idle', '  FL27 [8bf7d5]  ·  Remote Control  ·  offline'].join('\n')
  const mine = (): Save => ({ ...mon(1, 5000), box: [{ ...hatchedEntry('a1', 1, 5000), uid: 'u-bulba' }] })
  const theirs = (): Save => ({ ...mon(1, 5000), box: [{ ...hatchedEntry('a1', 1, 5000), uid: 'u-bulba' }, { ...hatchedEntry('a2', 25, 900), uid: 'u-pika' }] })
  const envelope = (body: string) => `<cross-session-message from="bridge:session_A" from-name="snowflake" from-mode="prompting">${body}</cross-session-message>`
  const receive = ($: Engine, text: string) => $.session.receive({ origin: { kind: 'peer' }, text } as never) as Promise<{ text?: string; consumed?: string }>
  /** The sends and asks a test sees; `answer` is what the user picks in the dialog. */
  function wire(on: On, seen: Counters, answer: string) {
    const sent: { to: string; text: string }[] = []
    const asked: string[] = []
    on('session.send', (_$, e) => {
      sent.push({ to: e.to, text: e.text })
      return { isDelivered: true }
    })
    seen.toolResult = e => {
      if (e.tool === 'ListAgents') return { result: { text: LISTING } }
      if (e.tool === 'AskUserQuestion') {
        const q = (e as unknown as { questions: { question: string }[] }).questions[0]!.question
        asked.push(q)
        return { result: { questions: [], answers: { [q]: answer } } }
      }
      return undefined
    }
    return { sent, asked }
  }
  const boxUids = (seen: Counters) => (seen.store.get('save') as Save).box.map(e => e.uid).sort()

  test('an offer asks this user once; Sync merges and sends this box back to the sender', async ($, on) => {
    const seen = world(on)
    const { sent, asked } = wire(on, seen, 'Sync')
    seen.store.set('save', mine())
    await $.session.start({ cwd: '.', surface: 'desktop', isInteractive: true })
    await settle()
    const r = await receive($, envelope(encodeSync({ kind: 'offer', save: theirs() })))
    expect(r.consumed).toBeDefined()
    await settle()
    expect(asked).toHaveLength(1)
    expect(asked[0]).toMatch(/snowflake/)
    expect(asked[0]).toMatch(/1 new/)
    expect(boxUids(seen)).toEqual(['u-bulba', 'u-pika'])
    expect(sent).toHaveLength(1)
    expect(sent[0]!.to).toBe('bridge:session_A')
    expect(sent[0]!.text).toMatch(/"kind":"reply"/)
    expect(sent[0]!.text).not.toMatch(/u-pika/) // the box as it was before the merge
  })

  test('Cancel changes nothing and tells the sender', async ($, on) => {
    const seen = world(on)
    const { sent } = wire(on, seen, 'Cancel')
    seen.store.set('save', mine())
    await $.session.start({ cwd: '.', surface: 'desktop', isInteractive: true })
    await settle()
    await receive($, envelope(encodeSync({ kind: 'offer', save: theirs() })))
    await settle()
    expect(boxUids(seen)).toEqual(['u-bulba'])
    expect(sent[0]!.text).toMatch(/"kind":"declined"/)
  })

  test('the starting side lists, offers, then merges the reply without asking', async ($, on) => {
    const seen = world(on)
    const { sent, asked } = wire(on, seen, 'Sync')
    seen.store.set('save', mine())
    await $.session.start({ cwd: '.', surface: 'desktop', isInteractive: true })
    await settle()
    const listed = await $.command.run({ command: PLUGIN, args: 'sync', ...COMMAND })
    expect(JSON.stringify(listed)).toMatch(/1\. snowflake/)
    expect(JSON.stringify(listed)).not.toMatch(/FL27/)
    await $.command.run({ command: PLUGIN, args: 'sync 1', ...COMMAND })
    expect(sent[0]!.to).toBe('snowflake [3bd685]')
    expect(sent[0]!.text).toMatch(/"kind":"offer"/)
    await receive($, envelope(encodeSync({ kind: 'reply', save: theirs() })))
    await settle()
    expect(asked).toHaveLength(0)
    expect(boxUids(seen)).toEqual(['u-bulba', 'u-pika'])
    expect(seen.toasts.some(t => /synced with snowflake: 1 new/.test(t))).toBe(true)
  })

  test('a reply nobody here is waiting for changes nothing', async ($, on) => {
    const seen = world(on)
    wire(on, seen, 'Sync')
    seen.store.set('save', mine())
    await $.session.start({ cwd: '.', surface: 'desktop', isInteractive: true })
    await settle()
    const r = await receive($, envelope(encodeSync({ kind: 'reply', save: theirs() })))
    await settle()
    expect(r.consumed).toBeDefined()
    expect(boxUids(seen)).toEqual(['u-bulba'])
    expect(seen.toasts.some(t => /ignored/.test(t))).toBe(true)
  })

  test('ordinary messages pass through untouched', async ($, on) => {
    world(on)
    on('session.receive', (_$, e) => ({ text: e.text })) // core queues it as received
    await $.session.start({ cwd: '.', surface: 'desktop', isInteractive: true })
    const r = await receive($, 'please send the CLAWDMON-SYNC-PROBE small one')
    expect(r.consumed).toBeUndefined()
    expect(r.text).toBe('please send the CLAWDMON-SYNC-PROBE small one')
  })
})

describe('form progression in the band', () => {
  const FORMS = { '3': [{ level: 42, sprite: '3-f1', shiny: '3-f1-shiny' }] }
  const lv = (n: number) => GROWTH['medium-slow'][n]!
  /** Serves data/forms.json, and the form's shiny file when `shinyFile`; records reads of form files. */
  function serveForms(seen: ReturnType<typeof world>, shinyFile: boolean): string[] {
    const reads: string[] = []
    seen.readFile = e => {
      if (e.path.endsWith('forms.json')) return JSON.stringify(FORMS)
      if (e.path.endsWith('3-f1-shiny.png')) {
        reads.push(e.path)
        return shinyFile ? ({ base64: PNG } as never) : undefined
      }
      return undefined
    }
    return reads
  }

  for (const surface of ['desktop', 'terminal'] as const) {
    test(`${surface}: a final species shows its own sprite before its first form's level, the form from it`, async ($, on) => {
      const seen = world(on)
      serveForms(seen, false)
      seen.store.set('save', mon(3, lv(41)))
      await $.session.start({ cwd: '.', surface, isInteractive: true })
      let ui = await $.ui.mount({ plugin: PLUGIN, surface, ...BAND })
      expect(seen.spriteReads.some(p => p.endsWith('/3.png'))).toBe(true)
      expect(seen.spriteReads.some(p => p.endsWith('-f1.png'))).toBe(false)
      await ui.unmount()
      seen.store.set('save', mon(3, lv(45)))
      await $.session.start({ cwd: '.', surface, isInteractive: true })
      ui = await $.ui.mount({ plugin: PLUGIN, surface, ...BAND })
      expect(seen.spriteReads.some(p => p.endsWith('/3-f1.png'))).toBe(true)
      await ui.unmount()
    })
  }

  for (const shinyFile of [true, false]) {
    test(shinyFile ? 'a shiny form shows its own shiny picture' : "a shiny form without its shiny file shows the form's normal sprite", async ($, on) => {
      const seen = world(on)
      const reads = serveForms(seen, shinyFile)
      seen.store.set('save', make({ phase: 'mon', speciesId: 3, xp: lv(45), shiny: true }))
      await $.session.start({ cwd: '.', surface: 'desktop', isInteractive: true })
      const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...BAND })
      expect(reads.some(p => p.endsWith('3-f1-shiny.png'))).toBe(true)
      expect(seen.spriteReads.some(p => p.endsWith('/3-f1.png'))).toBe(!shinyFile)
      expect(await ui.find({ type: 'Svg' })).toBeDefined()
      await ui.unmount()
    })
  }

  test('missing forms data leaves the species sprite', async ($, on) => {
    const seen = world(on)
    seen.store.set('save', mon(3, lv(60)))
    await $.session.start({ cwd: '.', surface: 'desktop', isInteractive: true })
    const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...BAND })
    expect(seen.spriteReads.some(p => p.endsWith('/3.png'))).toBe(true)
    expect(seen.spriteReads.some(p => p.endsWith('-f1.png'))).toBe(false)
    await ui.unmount()
  })
})

describe('plate buttons', () => {
  test('New egg, !hint and dex sit in the plate under the XP bar; × stays in the agents header', async ($, on) => {
    const seen = world(on)
    for (const surface of ['desktop', 'terminal'] as const) {
      seen.store.set('save', mon(1, 5000, { milestone: 3 }))
      await $.session.start({ cwd: '.', surface, isInteractive: true })
      const ui = await $.ui.mount({ plugin: PLUGIN, surface, ...BAND })
      const plate = JSON.stringify(await ui.find({ key: 'plate-actions' }))
      expect(plate).toContain('New egg (3/15)')
      expect(plate).toContain('!hint')
      expect(plate).toContain('"dex"')
      expect(plate).not.toContain('×')
      expect(await ui.find({ key: 'hide' })).toBeDefined()
      await ui.unmount()
    }
  })
})
