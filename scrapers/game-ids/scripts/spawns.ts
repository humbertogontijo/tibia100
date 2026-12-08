/**
 * Where creatures spawn, from Crystal Server's world map (`data-global/world/world-monster.xml`,
 * github.com/zimbadev/crystalserver), which follows the real Tibia map. Spawns are counted per
 * CELL × CELL square of each floor so the file stays small enough for the site's map:
 * `{ creature name: [[x, y, z, count], ...] }`, x/y the square's top-left tile.
 *
 * Crystal is an emulator: areas it hasn't mapped, and spawns it places differently, are off.
 * Usage: `bun run spawns [commit]` (default: the pinned commit below).
 */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

const REPO = 'zimbadev/crystalserver'
const COMMIT = process.argv[2] ?? 'b2b95bb4ac9320f7061be25f64e0ee5b30dec89c'
const OUT = join(import.meta.dir, '..', 'generated', 'spawns.json')
export const CELL = 16

const res = await fetch(`https://raw.githubusercontent.com/${REPO}/${COMMIT}/data-global/world/world-monster.xml`)
if (!res.ok) throw new Error(`world-monster.xml: HTTP ${res.status}`)
const xml = await res.text()

const attr = (tag: string, name: string) => tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1]
const counts = new Map<string, Map<string, number>>()
let total = 0
for (const block of xml.matchAll(/<monster\s+centerx="(\d+)"\s+centery="(\d+)"\s+centerz="(\d+)"[^>]*>([\s\S]*?)<\/monster>\s*(?=<monster\s+centerx|<\/monsters>)/g)) {
  const [cx, cy, cz] = [Number(block[1]), Number(block[2]), Number(block[3])]
  for (const m of block[4]!.matchAll(/<monster\s[^>]*\/>/g)) {
    const name = attr(m[0], 'name')
    if (!name) continue
    const x = cx + Number(attr(m[0], 'x') ?? 0)
    const y = cy + Number(attr(m[0], 'y') ?? 0)
    // x and y are offsets from the spawn's center; z is the floor itself.
    const z = Number(attr(m[0], 'z') ?? cz)
    const cell = `${x - (x % CELL)},${y - (y % CELL)},${z}`
    const byCell = counts.get(name) ?? new Map<string, number>()
    byCell.set(cell, (byCell.get(cell) ?? 0) + 1)
    counts.set(name, byCell)
    total++
  }
}
if (total < 1000) throw new Error(`world-monster.xml changed shape: only ${total} spawns parsed`)

const out: Record<string, number[][]> = {}
for (const name of [...counts.keys()].sort()) {
  out[name] = [...counts.get(name)!].map(([cell, n]) => [...cell.split(',').map(Number), n])
}
writeFileSync(OUT, JSON.stringify({ source: `${REPO}@${COMMIT}`, cell: CELL, spawns: out }) + '\n')
console.log(`spawns.json: ${total} spawns of ${counts.size} creatures in ${Object.values(out).reduce((s, v) => s + v.length, 0)} squares`)
