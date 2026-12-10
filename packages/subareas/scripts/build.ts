/**
 * Every Cyclopedia subarea on every floor, grown with the recipe `bun run evaluate` scored best
 * (see README.md): CipSoft's floor-7 masks as they are, then every walkable tile to the nearest
 * start by walk, teleports included and doors open (map.dat labels and NPCs; behind a head start, TibiaWiki pins
 * never inside another subarea's mask, and pockets whose spawns match TibiaWiki's creatures for a
 * maskless subarea), then tiles no walk reaches to the nearest on their floor, then each pocket off
 * the surface wholly to its majority.
 *
 * Writes `generated/subareas.json` (`SubareasFile`): each subarea's walkable tiles per floor, what
 * its shape rests on (`basis`), and Crystal Server's spawns counted in the subarea they stand in
 * (the same spawn file and commit as `@tibia100/data/crystal-server/spawns`).
 *
 * Usage: `bun run build` (after `bun run fetch`).
 */
import mapdata from '@tibia100/data/tibia-client/mapdata'
import spawnsFile from '@tibia100/data/crystal-server/spawns'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { FINGERPRINT, areaBoxes, fingerprint } from '../src/fingerprint'
import { DEFAULTS, WALL, fillIslands, grow, indexOf, pockets, snap, votePockets, type GrowOptions, type Start } from '../src/grow'
import type { Basis, SubareasFile } from '../src/types'
import { loadSpawns } from './spawns'
import { jumps, openDoors } from './links'
import { loadWorld } from './world'

const OPTIONS: GrowOptions = { ...DEFAULTS, floorCost: 40 }
/** How far behind official starts TibiaWiki's pins and creature matches start. */
const WIKI_HEAD = 150
const AREA_MARGIN = 64
const SURFACE = 7
const OUT = join(import.meta.dir, '..', '..', '..', 'data', 'subareas', 'subareas.json')
const DATA_WIKI = join(import.meta.dir, '..', '..', '..', 'data', 'tibia-wiki', 'subarea-pins.json')
const LOCAL_WIKI = join(import.meta.dir, '..', '.cache', 'wiki-pins.json')
const WIKI = existsSync(DATA_WIKI) ? DATA_WIKI : LOCAL_WIKI

type Sub = { id: number; name: string; area: number; label: [number, number, number] | null; origin: [number, number, number] | null; runs: [number, number, number][] }
const subs = mapdata.subarea as Sub[]
const world = loadWorld()
// Door tiles a minimap drew closed (scrapers/crystal-map).
const doors = openDoors(world)
const plane = world.w * world.h

// Masks, largest first so the smallest wins an overlap (a city inside its surroundings).
const mask = new Uint16Array(plane)
for (const s of subs.filter((s) => s.origin).sort((a, b) => size(b) - size(a))) {
  const [ox, oy] = s.origin!
  for (const [row, col, len] of s.runs) {
    for (let k = 0; k < len; k++) {
      const i = indexOf(world, ox + col + k, oy + row, SURFACE)
      if (i >= 0) mask[i - SURFACE * plane] = s.id
    }
  }
}
function size(s: Sub) {
  return s.runs.reduce((n, r) => n + r[2], 0)
}

const basis = new Map<number, Basis>()
const starts: Start[] = []
for (let i = 0; i < plane; i++) {
  if (mask[i] && world.tiles[SURFACE * plane + i] !== WALL) starts.push({ sub: mask[i]!, i: SURFACE * plane + i })
}
for (const s of subs) if (s.origin) basis.set(s.id, 'mask')
const official = (sub: number, i: number) => {
  if (i < 0) return
  starts.push({ sub, i })
  if (!basis.has(sub)) basis.set(sub, 'official')
}
for (const s of subs) if (s.label) official(s.id, snap(world, ...s.label, 12))
for (const n of mapdata.npc as unknown as { at: [number, number, number] | null; subarea: number }[]) {
  if (n.at && n.subarea) official(n.subarea, snap(world, ...n.at, 2))
}
if (!existsSync(WIKI)) throw new Error('no wiki pins: run `bun run scripts/wiki.ts`')
const wiki = JSON.parse(readFileSync(WIKI, 'utf8')) as Record<string, { title: string; pins: [number, number, number][]; creatures: string[] }>
for (const [id, { pins }] of Object.entries(wiki)) {
  const sub = Number(id)
  for (const [x, y, z] of pins) {
    const i = snap(world, x, y, z, 4)
    if (i < 0) continue
    // On another subarea's mask the pin marks an entrance, not the place.
    if (z === SURFACE && mask[i - SURFACE * plane] && mask[i - SURFACE * plane] !== sub) continue
    starts.push({ sub, i, head: WIKI_HEAD })
    if (!basis.has(sub)) basis.set(sub, 'wiki')
  }
}

// Pockets off the surface whose spawns match a maskless subarea's TibiaWiki creatures.
const placements = await loadSpawns()
const pocketOf = pockets(world).id
for (let i = SURFACE * plane; i < (SURFACE + 1) * plane; i++) pocketOf[i] = 0
const boxes = areaBoxes(subs, mapdata.area as { id: number; label: number[] | null }[], AREA_MARGIN)
const candidates = subs
  .filter((s) => !s.origin && wiki[s.id]?.creatures.length && boxes.has(s.area))
  .map((s) => ({ sub: s.id, creatures: wiki[s.id]!.creatures, box: boxes.get(s.area)! }))
const lists = Object.values(wiki).map((w) => w.creatures).filter((l) => l.length)
const spawnTiles = placements.map((p) => ({ name: p.name, i: snap(world, p.x, p.y, p.z, 2) })).filter((s) => s.i >= 0)
const xy = (i: number): [number, number] => [world.x0 + ((i % plane) % world.w), world.y0 + Math.floor((i % plane) / world.w)]
const matches = fingerprint(candidates, lists, spawnTiles, pocketOf, xy, FINGERPRINT)
for (const m of matches) {
  starts.push({ sub: m.sub, i: m.i, head: WIKI_HEAD })
  if (!basis.has(m.sub)) basis.set(m.sub, 'wiki')
}

// Crystal Server's teleports (scrapers/crystal-map). Its stairs, ladders, scripted moves and NPC
// travel are left out: `bun run evaluate` scores each, and they made things worse.
const teleports = jumps(world, ['teleport'])
const { label } = grow(world, starts, { ...OPTIONS, jumps: teleports })
const islands = fillIslands(world, label)
const voted = votePockets(world, label, starts, 0, SURFACE - 1) + votePockets(world, label, starts, SURFACE + 1, world.floors - 1)

const floors = new Map<number, Map<number, number>>()
for (let i = 0; i < label.length; i++) {
  const sub = label[i]!
  if (!sub) continue
  const z = (i / plane) | 0
  const f = floors.get(sub) ?? new Map<number, number>()
  f.set(z, (f.get(z) ?? 0) + 1)
  floors.set(sub, f)
}

// Spawns, from the same Crystal Server commit as game-ids' spawns.json.
const cell = spawnsFile.cell as number
const spawns = new Map<number, Map<string, number>>()
const sqCounts = new Map<string, Map<number, number>>()
const total = placements.length
let placed = 0
for (const p of placements) {
  const i = snap(world, p.x, p.y, p.z, 2)
  const sub = i >= 0 ? label[i]! : 0
  if (!sub) continue
  placed++
  const names = spawns.get(sub) ?? new Map<string, number>()
  names.set(p.name, (names.get(p.name) ?? 0) + 1)
  spawns.set(sub, names)
  const sk = `${p.x - (p.x % cell)},${p.y - (p.y % cell)},${p.z}`
  const bySub = sqCounts.get(sk) ?? new Map<number, number>()
  bySub.set(sub, (bySub.get(sub) ?? 0) + 1)
  sqCounts.set(sk, bySub)
}

const squares: Record<string, number> = {}
for (const [sk, bySub] of sqCounts) {
  let best = 0
  let bestN = -1
  for (const [sub, n] of bySub) {
    if (n > bestN || (n === bestN && sub < best)) [best, bestN] = [sub, n]
  }
  if (best) squares[sk] = best
}

const out: SubareasFile = {
  source: {
    map: (mapdata.source as { map: string }).map,
    floors: 'tibiamaps/tibia-map-data + local client minimap; teleports and doors from @tibia100/crystal-server',
    wiki: 'tibia.fandom.com',
    spawns: spawnsFile.source as string,
  },
  subareas: Object.fromEntries(
    subs
      .filter((s) => floors.has(s.id))
      .map((s) => {
        const f = floors.get(s.id)!
        const byFloor = Object.fromEntries([...f].sort(([a], [b]) => a - b))
        const creatures = Object.fromEntries([...(spawns.get(s.id) ?? [])].sort(([a, n], [b, m]) => m - n || a.localeCompare(b)))
        return [s.id, { basis: basis.get(s.id)!, tiles: [...f.values()].reduce((a, b) => a + b, 0), floors: byFloor, creatures }]
      }),
  ),
  squares,
}
writeFileSync(OUT, JSON.stringify(out) + '\n')
const count = (b: Basis) => Object.values(out.subareas).filter((s) => s.basis === b).length
console.log(
  `subareas.json: ${Object.keys(out.subareas).length} of ${subs.length} subareas (${count('mask')} mask, ${count('official')} official points, ${count('wiki')} wiki only); ` +
    `${doors} doors opened; ${matches.length} pockets matched by creatures; ${islands} tiles by nearest, ${voted} by pocket vote; ${placed} of ${total} spawns placed`,
)
