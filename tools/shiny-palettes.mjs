// Writes data/shiny.json: for each species, the palette (hex, in index order) that turns its sprite in
// assets/sprites into the shiny. Checks every pixel against the official shiny. Where the shiny is another
// picture, copies it to assets/sprites/<id>-shiny.png instead. Plain Node, no dependencies:
//   node tools/shiny-palettes.mjs <folder of PokeAPI sprites/pokemon/shiny/<id>.png>
// Then: node tools/sprite-bounds.mjs

import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { decodeAlpha } from './sprite-bounds.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const from = process.argv[2]
if (!from) throw new Error('usage: node tools/shiny-palettes.mjs <folder of shiny PNGs>')

/** An opaque pixel's colour as hex. */
const colourAt = (img, x, y) => {
  const p = img.pixel(x, y)
  const rgb = img.color === 3 ? img.palette.subarray(p * 3, p * 3 + 3) : img.color === 0 ? [p[0], p[0], p[0]] : p.slice(0, 3)
  return Buffer.from(rgb).toString('hex')
}

/** Up to this many pixels off, the palette (each index takes its most common shiny colour) is close enough. */
const CLOSE_PIXELS = 50

const out = {}
const close = []
const own = []
for (const { id } of JSON.parse(readFileSync(join(root, 'data', 'pokedex.json'), 'utf8'))) {
  const file = join(from, `${id}.png`)
  const normal = decodeAlpha(readFileSync(join(root, 'assets', 'sprites', `${id}.png`)))
  const shiny = decodeAlpha(readFileSync(file))
  if (normal.color !== 3 || normal.width !== shiny.width || normal.height !== shiny.height) throw new Error(`${id}: not comparable`)
  let off = 0
  const votes = new Map()
  for (let i = 0; i < normal.alpha.length; i++) {
    if (normal.alpha[i] !== shiny.alpha[i]) off++
    else if (normal.alpha[i] > 0) {
      const [x, y] = [i % normal.width, Math.floor(i / normal.width)]
      const index = normal.pixel(x, y)
      const colour = colourAt(shiny, x, y)
      if (!votes.has(index)) votes.set(index, new Map())
      votes.get(index).set(colour, (votes.get(index).get(colour) ?? 0) + 1)
    }
  }
  const palette = normal.palette.toString('hex').match(/.{6}/g)
  for (const [index, colours] of votes) {
    const [top, ...rest] = [...colours].sort((a, b) => b[1] - a[1])
    palette[index] = top[0]
    for (const [, n] of rest) off += n
  }
  if (off <= CLOSE_PIXELS) {
    out[id] = palette.join('')
    if (off > 0) close.push(`${id} (${off} px)`)
  } else {
    own.push(id)
    copyFileSync(file, join(root, 'assets', 'sprites', `${id}-shiny.png`))
  }
}
writeFileSync(join(root, 'data', 'shiny.json'), JSON.stringify(out) + '\n')
console.log(`wrote data/shiny.json (${Object.keys(out).length} palettes); close, not exact: ${close.join(', ') || 'none'}; own picture: ${own.join(', ') || 'none'}`)
