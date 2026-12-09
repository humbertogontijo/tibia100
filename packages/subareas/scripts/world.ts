/**
 * The walkable world from TibiaMaps' floor images (github.com/tibiamaps/tibia-map-data, MIT), which
 * are built from real clients' minimaps: `floor-ZZ-path.png` is walkable where it is grey (yellow is
 * a wall, magenta unexplored), and `floor-ZZ-map.png` is yellow (#ffff00) on floor changes.
 *
 * A Tibia client's own minimap folder (`Minimap_Color_X_Y_Z.png` / `Minimap_WaypointCost_X_Y_Z.png`,
 * 256 × 256 fields each, same colours) is merged in when `TIBIA_MINIMAP` names it, or when the macOS
 * client's default folder exists: it reaches areas newer than TibiaMaps' images. A tile is walkable
 * (or a floor change) when either source says so.
 *
 * The world spans map.dat's bounds. The images are cached in `.cache/tibiamaps` (`bun run
 * scripts/world.ts` (re)downloads them) and the merged world in `.cache/world-<hash>.bin`. `TIBIA_MINIMAP=none` leaves the client out.
 */
import mapdata from '@tibia100/data/tibia-client/mapdata'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { decode } from 'fast-png'
import { CHANGE, WALK, WALL, type World } from '../src/grow'

const BASE = 'https://tibiamaps.github.io/tibia-map-data'
const DATA_CACHE = join(import.meta.dir, '..', '..', '..', 'data', 'tibiamaps')
const LOCAL_CACHE = join(import.meta.dir, '..', '.cache', 'tibiamaps')
export const CACHE = existsSync(join(DATA_CACHE, 'bounds.json')) ? DATA_CACHE : LOCAL_CACHE

type Bounds = { xMin: number; yMin: number; width: number; height: number; floorIDs: string[] }

async function download() {
  mkdirSync(CACHE, { recursive: true })
  const bounds = (await (await fetch(`${BASE}/bounds.json`)).json()) as Bounds
  writeFileSync(join(CACHE, 'bounds.json'), JSON.stringify(bounds))
  for (const id of bounds.floorIDs) {
    for (const kind of ['map', 'path']) {
      const res = await fetch(`${BASE}/floor-${id}-${kind}.png`)
      if (!res.ok) throw new Error(`floor-${id}-${kind}.png: HTTP ${res.status}`)
      writeFileSync(join(CACHE, `floor-${id}-${kind}.png`), new Uint8Array(await res.arrayBuffer()))
    }
  }
}

/** RGB of every pixel, as 0xrrggbb. */
function pixels(path: string): Uint32Array {
  const png = decode(readFileSync(path))
  const out = new Uint32Array(png.width * png.height)
  const data = png.data
  if (png.palette) {
    const pal = png.palette.map(([r, g, b]) => (r! << 16) | (g! << 8) | b!)
    // Indices below 8 bits are packed, each row starting on a byte.
    const depth = png.depth
    const perByte = 8 / depth
    const stride = Math.ceil(png.width / perByte)
    const max = (1 << depth) - 1
    for (let y = 0; y < png.height; y++) {
      for (let x = 0; x < png.width; x++) {
        const byte = data[y * stride + Math.floor(x / perByte)]!
        const idx = depth === 8 ? byte : (byte >> (8 - depth * ((x % perByte) + 1))) & max
        out[y * png.width + x] = pal[idx]!
      }
    }
  } else {
    const ch = png.channels
    for (let i = 0; i < out.length; i++) out[i] = (data[i * ch]! << 16) | (data[i * ch + 1]! << 8) | data[i * ch + 2]!
  }
  return out
}

const YELLOW = 0xffff00
const FLOORS = 16
const CLIENT_MINIMAP = process.env.TIBIA_MINIMAP ?? join(homedir(), 'Library/Application Support/Tibia/Tibia/minimap')

/** Raw flags per tile while merging sources: walkable (grey path) and yellow on the map. */
const GREY = 1
const YELLOW_FLAG = 2

/** Merge one image pair (top-left field `ax`, `ay`) into the world's raw flags (either source wins). */
function paint(world: World, z: number, ax: number, ay: number, w: number, map: Uint32Array, path: Uint32Array) {
  for (let y = 0; y < map.length / w; y++) {
    const wy = ay + y - world.y0
    if (wy < 0 || wy >= world.h) continue
    for (let x = 0; x < w; x++) {
      const wx = ax + x - world.x0
      if (wx < 0 || wx >= world.w) continue
      const c = path[y * w + x]!
      const grey = c >> 16 === ((c >> 8) & 0xff) && c >> 16 === (c & 0xff)
      const i = z * world.w * world.h + wy * world.w + wx
      world.tiles[i] = world.tiles[i]! | (grey ? GREY : 0) | (map[y * w + x] === YELLOW ? YELLOW_FLAG : 0)
    }
  }
}

export function loadWorld(maxStairs = MAX_STAIRS): World {
  if (!existsSync(join(CACHE, 'bounds.json'))) throw new Error('no TibiaMaps cache: run `bun run scripts/world.ts`')
  const [[x0, y0], [x1, y1]] = mapdata.bounds as [number[], number[]]
  const world: World = { x0: x0!, y0: y0!, w: x1! - x0! + 1, h: y1! - y0! + 1, floors: FLOORS, tiles: new Uint8Array(0) }
  const chunks = existsSync(CLIENT_MINIMAP) ? readdirSync(CLIENT_MINIMAP).filter((f) => /^Minimap_Color_\d+_\d+_\d+\.png$/.test(f)).sort() : []
  const key = createHash('sha256')
    .update(JSON.stringify([4, mapdata.bounds, readFileSync(join(CACHE, 'bounds.json'), 'utf8'), chunks.map((f) => [f, statSync(join(CLIENT_MINIMAP, f)).mtimeMs])]))
    .digest('hex')
    .slice(0, 16)
  const bin = join(CACHE, '..', `world-${key}.bin`)
  if (existsSync(bin)) return classify({ ...world, tiles: new Uint8Array(readFileSync(bin)) }, maxStairs)

  world.tiles = new Uint8Array(world.w * world.h * FLOORS)
  const b = JSON.parse(readFileSync(join(CACHE, 'bounds.json'), 'utf8')) as Bounds
  b.floorIDs.forEach((id, z) =>
    paint(world, z, b.xMin, b.yMin, b.width, pixels(join(CACHE, `floor-${id}-map.png`)), pixels(join(CACHE, `floor-${id}-path.png`))),
  )
  for (const f of chunks) {
    const [x, y, z] = f.match(/\d+/g)!.map(Number) as [number, number, number]
    const cost = join(CLIENT_MINIMAP, f.replace('Color', 'WaypointCost'))
    if (!existsSync(cost)) continue
    paint(world, z, x, y, 256, pixels(join(CLIENT_MINIMAP, f)), pixels(cost))
  }
  writeFileSync(bin, world.tiles)
  return classify(world, maxStairs)
}

/** Most tiles a patch of yellow may have and still be floor changes (stairs, ramps, holes). */
export const MAX_STAIRS = 12

/**
 * Raw flags to WALL / WALK / CHANGE. Yellow marks floor changes, but also some terrain: a yellow
 * patch (8 neighbours) bigger than `maxStairs` tiles is ground, walkable where the path is grey.
 */
function classify(world: World, maxStairs: number): World {
  const raw = world.tiles
  const tiles = new Uint8Array(raw.length)
  const plane = world.w * world.h
  const seen = new Uint8Array(plane)
  const patch: number[] = []
  for (let z = 0; z < world.floors; z++) {
    const base = z * plane
    seen.fill(0)
    for (let s = 0; s < plane; s++) {
      const f = raw[base + s]!
      if (!(f & YELLOW_FLAG)) {
        tiles[base + s] = f & GREY ? WALK : WALL
        continue
      }
      if (seen[s]) continue
      patch.length = 0
      patch.push(s)
      seen[s] = 1
      for (let k = 0; k < patch.length; k++) {
        const i = patch[k]!
        const x = i % world.w
        const y = (i / world.w) | 0
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx
            const ny = y + dy
            if (nx < 0 || ny < 0 || nx >= world.w || ny >= world.h) continue
            const n = ny * world.w + nx
            if (!seen[n] && raw[base + n]! & YELLOW_FLAG) (seen[n] = 1), patch.push(n)
          }
        }
      }
      const stairs = patch.length <= maxStairs
      for (const i of patch) tiles[base + i] = stairs ? CHANGE : raw[base + i]! & GREY ? WALK : WALL
    }
  }
  return { ...world, tiles }
}

if (import.meta.main) await download()
