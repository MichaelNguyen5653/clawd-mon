// Checks data/forms.json against docs/specs/form-progression.md: every final species has its count of forms,
// levels rise and stay <= 100, and every form file exists, is a 96x96 PNG, is <= 90 KB and has a crop box.
// Also: no form file ships that forms.json does not name. Plain Node, no dependencies: `node tools/check-forms.mjs`.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = f => JSON.parse(readFileSync(join(root, f), 'utf8'))
const dex = read('data/pokedex.json')
const forms = read('data/forms.json')
const bounds = read('data/sprite-bounds.json')
const sprites = join(root, 'assets', 'sprites')
const MAX_BYTES = 90_000
const errors = []

const named = new Set()
let total = 0
for (const s of dex) {
  const steps = forms[String(s.id)] ?? []
  const want = s.evolutions.length > 0 ? 0 : 4 - (s.stage + 1) + (s.legendary ? 2 : 0)
  if (steps.length !== want) errors.push(`${s.name}: ${steps.length} forms, want ${want}`)
  let last = 0
  for (const f of steps) {
    if (!(f.level > last && f.level <= 100)) errors.push(`${s.name}: level ${f.level} after ${last}`)
    last = f.level
    for (const key of [f.sprite, f.shiny].filter(Boolean)) {
      named.add(key)
      const file = join(sprites, `${key}.png`)
      if (!existsSync(file)) { errors.push(`${key}.png missing`); continue }
      const buf = readFileSync(file)
      total += buf.length
      if (buf.readUInt32BE(0) !== 0x89504e47) errors.push(`${key}.png is not a PNG`)
      else if (buf.readUInt32BE(16) !== 96 || buf.readUInt32BE(20) !== 96) errors.push(`${key}.png is ${buf.readUInt32BE(16)}x${buf.readUInt32BE(20)}, want 96x96`)
      if (statSync(file).size > MAX_BYTES) errors.push(`${key}.png is ${statSync(file).size} B, over ${MAX_BYTES}`)
      if (!bounds[key]) errors.push(`${key}: no crop box in data/sprite-bounds.json`)
    }
  }
}
for (const f of readdirSync(sprites)) {
  if (/-f\d+(-shiny)?\.png$/.test(f) && !named.has(f.slice(0, -4))) errors.push(`${f} ships but forms.json does not name it`)
}

const count = Object.values(forms).reduce((n, steps) => n + steps.length, 0)
console.log(`${count} forms, ${named.size} files, ${(total / 1048576).toFixed(2)} MB`)
if (errors.length) {
  console.error(errors.join('\n'))
  process.exit(1)
}
console.log('ok')
