/**
 * Where creatures spawn, from Crystal Server's world map (`data-global/world/world-monster.xml`,
 * github.com/zimbadev/crystalserver), which follows the real Tibia map. Spawns are counted per
 * CELL × CELL square of each floor so the file stays small enough for the site's map:
 * `{ creature name: [[x, y, z, count], ...] }`, x/y the square's top-left tile.
 *
 * Each spawn on floors 0-7 is also counted in the Cyclopedia subarea it falls in (`subareas`:
 * `{ subarea id: { creature name: count } }`), from `mapdata.json`'s floor 7 masks, which hold for
 * the floors above too. Floors 8-15 have no subareas. Run `bun run mapdata` first.
 *
 * Crystal is an emulator: areas it hasn't mapped, and spawns it places differently, are off.
 * Usage: `bun run spawns [commit]` (default: the pinned commit below).
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const REPO = 'zimbadev/crystalserver'
const COMMIT = process.argv[2] ?? 'b2b95bb4ac9320f7061be25f64e0ee5b30dec89c'
const OUT = join(import.meta.dir, '..', '..', '..', 'data', 'crystal-server', 'spawns.json')
export const CELL = 16
/** The deepest floor with subareas: the surface (7); its masks hold for the floors above too. */
const SUBAREA_FLOOR = 7

// The subarea of each surface field, on a grid over map.dat's bounds (0 = none).
const mapdata = JSON.parse(readFileSync(join(import.meta.dir, '..', '..', '..', 'data', 'tibia-client', 'mapdata.json'), 'utf8')) as {
  bounds: [[number, number, number], [number, number, number]]
  subarea: { id: number; origin: [number, number, number] | null; runs: [number, number, number][] }[]
}
const [[gx, gy], [gx1, gy1]] = mapdata.bounds
const gw = gx1 - gx + 1
const grid = new Uint16Array(gw * (gy1 - gy + 1))
for (const sub of mapdata.subarea) {
  if (!sub.origin) continue
  for (const [row, col, len] of sub.runs) grid.fill(sub.id, (sub.origin[1] + row - gy) * gw + sub.origin[0] + col - gx, (sub.origin[1] + row - gy) * gw + sub.origin[0] + col - gx + len)
}
const subareaAt = (x: number, y: number, z: number) =>
  z <= SUBAREA_FLOOR && x >= gx && x <= gx1 && y >= gy && y <= gy1 ? grid[(y - gy) * gw + x - gx]! : 0

const res = await fetch(`https://raw.githubusercontent.com/${REPO}/${COMMIT}/data-global/world/world-monster.xml`)
if (!res.ok) throw new Error(`world-monster.xml: HTTP ${res.status}`)
const xml = await res.text()

const attr = (tag: string, name: string) => tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1]
const counts = new Map<string, Map<string, number>>()
const bySubarea = new Map<number, Map<string, number>>()
let total = 0
let inSubarea = 0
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
    const sub = subareaAt(x, y, z)
    if (sub) {
      const names = bySubarea.get(sub) ?? new Map<string, number>()
      names.set(name, (names.get(name) ?? 0) + 1)
      bySubarea.set(sub, names)
      inSubarea++
    }
  }
}
if (total < 1000) throw new Error(`world-monster.xml changed shape: only ${total} spawns parsed`)

const out: Record<string, number[][]> = {}
for (const name of [...counts.keys()].sort()) {
  out[name] = [...counts.get(name)!].map(([cell, n]) => [...cell.split(',').map(Number), n])
}
const subareas: Record<number, Record<string, number>> = {}
for (const id of [...bySubarea.keys()].sort((a, b) => a - b)) {
  subareas[id] = Object.fromEntries([...bySubarea.get(id)!].sort(([a, n], [b, m]) => m - n || a.localeCompare(b)))
}
writeFileSync(OUT, JSON.stringify({ source: `${REPO}@${COMMIT}`, cell: CELL, spawns: out, subareas }) + '\n')
console.log(`spawns.json: ${total} spawns of ${counts.size} creatures in ${Object.values(out).reduce((s, v) => s + v.length, 0)} squares; ${inSubarea} in ${bySubarea.size} subareas`)
