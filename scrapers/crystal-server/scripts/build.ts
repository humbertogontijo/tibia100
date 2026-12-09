/**
 * How to get around Crystal Server's world map, as static data: `generated/links.json`
 * (`LinksFile`), from the same commit as `@tibia100/game-ids/spawns`.
 *
 * - `floor`: stairs, ramps and holes (items.xml `floorchange`), with the engine's destinations.
 * - `ladder`: ladders and rope spots, up one floor and one tile south.
 * - `teleport`: items with a teleport destination.
 * - `script`: action / unique ids that quest scripts move players from (levers, magic walls,
 *   scripted teleports), read from the Lua with patterns. The ids sit on items in the map, or (on
 *   Canary servers like Crystal) in startup tables that set them by position.
 * - `travel`: NPC travel (boats, carpets) from the NPC's spot to each destination.
 * - `doors`: tiles holding a door, which a minimap may draw closed.
 *
 * Crystal is a community rebuild of the real map: the links are evidence, not truth.
 *
 * Usage: `bun run build` (keeps a sparse checkout in `.cache/crystalserver`).
 */
import spawnsFile from '@tibia100/data/crystal-server/spawns'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseItems } from '../src/items'
import { floorChangeDestination, key, upstairs, type Pos } from '../src/links'
import { readTiles, type MapItem } from '../src/otbm'
import { readScript, readStartupTable, readTravel } from '../src/scripts'
import { KINDS, type Kind, type LinksFile } from '../src/types'

const [repo, commit] = (spawnsFile.source as string).split('@') as [string, string]
const CACHE = join(import.meta.dir, '..', '.cache', 'crystalserver')
const OUT = join(import.meta.dir, '..', '..', '..', 'data', 'crystal-server', 'links.json')
const PATHS = ['data/items/items.xml', 'data/global.lua', 'data-global/scripts', 'data-global/startup', 'data-global/npc', 'data-global/world/world.otbm', 'data-global/world/world-npc.xml']

function git(...args: string[]) {
  const r = spawnSync('git', args, { cwd: CACHE, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`)
  return r.stdout.trim()
}

function checkout() {
  mkdirSync(CACHE, { recursive: true })
  if (!existsSync(join(CACHE, '.git'))) {
    git('init', '-q')
    git('remote', 'add', 'origin', `https://github.com/${repo}.git`)
  }
  // Setting the paths first also brings in any added since the last checkout.
  git('sparse-checkout', 'set', '--no-cone', ...PATHS)
  if ((spawnSync('git', ['rev-parse', 'HEAD'], { cwd: CACHE, encoding: 'utf8' }).stdout ?? '').trim() === commit) return
  git('fetch', '-q', '--depth', '1', '--filter=blob:none', 'origin', commit)
  git('checkout', '-q', commit)
}

function files(dir: string, out: string[] = []): string[] {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f)
    if (statSync(p).isDirectory()) files(p, out)
    else if (f.endsWith('.lua')) out.push(p)
  }
  return out
}

checkout()
const at = (p: string) => join(CACHE, p)
const items = parseItems(readFileSync(at('data/items/items.xml'), 'utf8'))
const ropeSpots = new Set(
  [...readFileSync(at('data/global.lua'), 'utf8').matchAll(/^\s*(?:specialR|r)opeSpots\s*=\s*\{([^}]*)\}/gm)].flatMap((m) => m[1]!.split(',').map(Number)),
)

let otbm = new Uint8Array(readFileSync(at('data-global/world/world.otbm')))
// Crystal ships the map gzipped.
if (otbm[0] === 0x1f && otbm[1] === 0x8b) otbm = Bun.gunzipSync(otbm)

// One pass over the map: floor-change flags per tile, and the tiles holding anything else of use.
const flags = new Map<number, number>()
const special: { x: number; y: number; z: number; items: MapItem[] }[] = []
const doors: Pos[] = []
let tiles = 0
readTiles(otbm, (t) => {
  tiles++
  let f = 0
  let keep = false
  let door = false
  for (const it of t.items) {
    f |= items.floorChange.get(it.id) ?? 0
    const type = items.types.get(it.id)
    if (type === 'door') door = true
    if (it.dest || it.aid || it.uid || type === 'ladder' || ropeSpots.has(it.id)) keep = true
  }
  if (f) flags.set(key(t.x, t.y, t.z), f)
  if (keep) special.push(t)
  if (door) doors.push([t.x, t.y, t.z])
})

const links: [number, number, number, number, number, number, number][] = []
const counts = Object.fromEntries(KINDS.map((k) => [k, 0])) as Record<Kind, number>
const link = (from: Pos, to: Pos, kind: Kind) => {
  if (from[0] === to[0] && from[1] === to[1] && from[2] === to[2]) return
  links.push([...from, ...to, KINDS.indexOf(kind)])
  counts[kind]++
}

for (const [k, f] of flags) {
  const x = k % 65536
  const y = Math.floor(k / 65536) % 65536
  const z = Math.floor(k / 65536 / 65536)
  link([x, y, z], floorChangeDestination(x, y, z, f, flags), 'floor')
}

// Scripts: ids → destinations.
const keyed = new Map<number, Pos[]>()
const registered = new Map<number, Pos[]>()
for (const f of files(at('data-global/scripts'))) {
  const s = readScript(readFileSync(f, 'utf8'))
  for (const [id, ps] of s.keyed) keyed.set(id, [...(keyed.get(id) ?? []), ...ps])
  // A script that teleports, registers ids and names only a few places: those are where it sends.
  if (s.teleports && s.ids.length && s.all.length && s.all.length <= 3) for (const id of s.ids) registered.set(id, s.all)
}

// Ids the startup tables set by position.
for (const f of files(at('data-global/startup/tables'))) {
  for (const [id, ps] of readStartupTable(readFileSync(f, 'utf8'))) {
    for (const from of ps) for (const to of keyed.get(id) ?? registered.get(id) ?? []) link(from, to, 'script')
  }
}

for (const t of special) {
  const from: Pos = [t.x, t.y, t.z]
  for (const it of t.items) {
    if (it.dest) link(from, it.dest, 'teleport')
    const type = items.types.get(it.id)
    if (type === 'ladder' || ropeSpots.has(it.id)) link(from, upstairs(t.x, t.y, t.z), 'ladder')
    for (const id of [it.aid, it.uid]) {
      if (!id) continue
      for (const to of keyed.get(id) ?? registered.get(id) ?? []) link(from, to, 'script')
    }
  }
}

// NPC travel: from where the NPC stands to each destination.
const npcAt = new Map<string, Pos>()
const npcXml = readFileSync(at('data-global/world/world-npc.xml'), 'utf8')
for (const block of npcXml.matchAll(/<npc\s+centerx="(\d+)"\s+centery="(\d+)"\s+centerz="(\d+)"[^>]*>([\s\S]*?)<\/npc>/g)) {
  for (const n of block[4]!.matchAll(/<npc\s+name="([^"]+)"\s+x="(-?\d+)"\s+y="(-?\d+)"\s+z="(\d+)"/g)) {
    npcAt.set(n[1]!.toLowerCase(), [Number(block[1]) + Number(n[2]), Number(block[2]) + Number(n[3]), Number(n[4])])
  }
}
for (const f of files(at('data-global/npc'))) {
  const tr = readTravel(readFileSync(f, 'utf8'))
  const from = tr && npcAt.get(tr.name.toLowerCase())
  if (from) for (const to of tr.to) link(from, to, 'travel')
}

links.sort((a, b) => a[6] - b[6] || a[2] - b[2] || a[1] - b[1] || a[0] - b[0])
doors.sort((a, b) => a[2] - b[2] || a[1] - b[1] || a[0] - b[0])
const out: LinksFile = { source: `${repo}@${commit}`, kinds: [...KINDS], links: links.flat(), doors: doors.flat() }
writeFileSync(OUT, JSON.stringify(out) + '\n')
console.log(`links.json: ${tiles} tiles read; ${JSON.stringify(counts)}; ${doors.length} door tiles`)
