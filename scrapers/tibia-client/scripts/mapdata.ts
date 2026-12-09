/**
 * The Cyclopedia map's static data, as shipped with qtclient (tibiajs `apps/qtclient`): `map-*.dat`
 * (`Map` in `client/upstream/proto/map.proto`) gives the areas, their subareas and the NPCs; each
 * subarea's `subarea-*.bmp.lzma` gives the fields it covers on its floor. No satellite or minimap
 * images: the site draws TibiaMaps' floors under this.
 *
 * Masks are written as runs, `[row, column, length]` from the subarea's top-left field, so the site
 * can outline, fill and hit-test a subarea without the images.
 *
 * The `.bmp.lzma` files are a 32-byte CipSoft header, then an LZMA-alone stream (its size field left
 * unset) holding a 32-bit Windows BMP; a field is in the subarea where the pixel is opaque. Decoding
 * needs the `xz` command.
 *
 * Usage: `bun run mapdata [path to apps/qtclient]` (default: a tibiajs checkout next to this repo).
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ROOT = resolve(process.argv[2] ?? join(import.meta.dir, '../../../../tibiajs/apps/qtclient'))
const ASSETS = join(ROOT, 'data', 'assets')
const OUT = join(import.meta.dir, '..', '..', '..', 'data', 'tibia-client', 'mapdata.json')

type Fields = Map<number, (number | Uint8Array)[]>

/** Field number → values (varints as numbers, length-delimited as bytes) of one protobuf message. */
function fields(buf: Uint8Array): Fields {
  const out: Fields = new Map()
  let i = 0
  const varint = () => {
    let v = 0
    let mul = 1
    for (;;) {
      const b = buf[i++]!
      v += (b & 0x7f) * mul
      if (b < 0x80) return v
      mul *= 128
    }
  }
  while (i < buf.length) {
    const tag = varint()
    const field = Math.floor(tag / 8)
    const wire = tag & 7
    let value: number | Uint8Array
    if (wire === 0) value = varint()
    else if (wire === 2) {
      const len = varint()
      value = buf.subarray(i, i + len)
      i += len
    } else if (wire === 1) {
      value = new DataView(buf.buffer, buf.byteOffset + i, 8).getFloat64(0, true)
      i += 8
    } else if (wire === 5) (value = 0), (i += 4)
    else throw new Error(`unsupported wire type ${wire} at ${i}`)
    out.set(field, [...(out.get(field) ?? []), value])
  }
  return out
}

const text = new TextDecoder()
const num = (f: Fields, n: number) => (f.get(n)?.[0] as number | undefined) ?? 0
const str = (f: Fields, n: number) => {
  const v = f.get(n)?.[0]
  return v instanceof Uint8Array ? text.decode(v) : ''
}
const msg = (f: Fields, n: number) => {
  const v = f.get(n)?.[0]
  return v instanceof Uint8Array ? fields(v) : null
}
/** `Coordinate` (x 1, y 2, z 3); null when absent. */
const coord = (f: Fields | null): [number, number, number] | null => (f ? [num(f, 1), num(f, 2), num(f, 3)] : null)
/** A repeated uint32: one varint per entry, or one packed run. */
function uints(f: Fields, n: number): number[] {
  const out: number[] = []
  for (const v of f.get(n) ?? []) {
    if (typeof v === 'number') out.push(v)
    else {
      let i = 0
      while (i < v.length) {
        let x = 0
        let mul = 1
        for (;;) {
          const b = v[i++]!
          x += (b & 0x7f) * mul
          if (b < 0x80) break
          mul *= 128
        }
        out.push(x)
      }
    }
  }
  return out
}

/** A `.bmp.lzma` file's BMP. */
function unpackBmp(path: string): Uint8Array {
  const packed = readFileSync(path).subarray(32)
  const stream = Buffer.concat([packed.subarray(0, 5), Buffer.alloc(8, 0xff), packed.subarray(13)])
  const xz = spawnSync('xz', ['--format=lzma', '-dc'], { input: stream, maxBuffer: 256 * 1024 * 1024 })
  if (xz.error) throw new Error(`xz: ${xz.error.message} (is xz installed?)`)
  if (xz.status !== 0) throw new Error(`xz failed on ${path}: ${xz.stderr.toString()}`)
  return new Uint8Array(xz.stdout)
}

/** The opaque pixels of a 32-bit BMP as runs `[row, column, length]`, row 0 at the top. */
function maskRuns(bmp: Uint8Array): { width: number; height: number; runs: number[][] } {
  const dv = new DataView(bmp.buffer, bmp.byteOffset, bmp.byteLength)
  if (dv.getUint16(0, true) !== 0x4d42) throw new Error('not a BMP')
  const offset = dv.getUint32(10, true)
  const headerSize = dv.getUint32(14, true)
  const width = dv.getInt32(18, true)
  const rawHeight = dv.getInt32(22, true)
  const bpp = dv.getUint16(28, true)
  if (bpp !== 32) throw new Error(`expected a 32-bit BMP, got ${bpp} bits`)
  // BI_BITFIELDS headers name the alpha channel's mask; plain 32-bit BMPs keep it in the top byte.
  const alphaMask = headerSize >= 56 ? dv.getUint32(14 + 52, true) : 0xff000000
  if (!alphaMask) throw new Error('BMP has no alpha channel')
  const shift = Math.log2(alphaMask & -alphaMask)
  const height = Math.abs(rawHeight)
  const bottomUp = rawHeight > 0
  const runs: number[][] = []
  for (let row = 0; row < height; row++) {
    const line = offset + (bottomUp ? height - 1 - row : row) * width * 4
    let start = -1
    for (let col = 0; col <= width; col++) {
      const opaque = col < width && ((dv.getUint32(line + col * 4, true) & alphaMask) >>> shift) >= 128
      if (opaque && start < 0) start = col
      else if (!opaque && start >= 0) {
        runs.push([row, start, col - start])
        start = -1
      }
    }
  }
  return { width, height, runs }
}

const index = JSON.parse(readFileSync(join(ASSETS, 'catalog-content.json'), 'utf8')) as { type: string; file: string }[]
const file = index.find((e) => e.type === 'map')?.file
if (!file) throw new Error(`no map entry in ${ASSETS}/catalog-content.json`)
const map = fields(new Uint8Array(readFileSync(join(ASSETS, file))))

// Map: 1 areas, 2 npcs, 3 resource_files, 4 top_left_tile_coordinate, 5 bottom_right_tile_coordinate.
// Area: 1 area_id, 2 name, 3 area_type (1 area, 2 subarea), 4 subarea_ids, 5 label_coordinate, 6 reject_donations, 7 alias.
// Npc: 1 name, 2 tile_coordinate, 3 subarea_id.
// MapFile: 1 file_type (0 subarea), 2 top_left_coordinate, 3 file_name, 4 fields_width, 5 fields_height, 6 area_id, 7 scale_factor.
type Area = { id: number; name: string; alias?: string; label: [number, number, number] | null; subareas: number[] }
type SubArea = {
  id: number
  name: string
  alias?: string
  area: number
  label: [number, number, number] | null
  /** The mask's top-left field and size in fields; null without a mask file. */
  origin: [number, number, number] | null
  size: [number, number] | null
  runs: number[][]
}
const areas: Area[] = []
const subareas = new Map<number, SubArea>()
for (const raw of map.get(1) ?? []) {
  const a = fields(raw as Uint8Array)
  const id = num(a, 1)
  const name = str(a, 2)
  const alias = str(a, 7) || undefined
  const label = coord(msg(a, 5))
  if (num(a, 3) === 1) areas.push({ id, name, ...(alias && { alias }), label, subareas: uints(a, 4).sort((x, y) => x - y) })
  else if (num(a, 3) === 2) subareas.set(id, { id, name, ...(alias && { alias }), area: 0, label, origin: null, size: null, runs: [] })
}
// A subarea listed by several areas (Tibiadrome) keeps the first; each area still lists it.
for (const area of areas) for (const id of area.subareas) if (subareas.get(id)?.area === 0) subareas.get(id)!.area = area.id

const npcs = (map.get(2) ?? []).map((raw) => {
  const n = fields(raw as Uint8Array)
  return { name: str(n, 1), at: coord(msg(n, 2)), subarea: num(n, 3) }
})

let masks = 0
let missing = 0
for (const raw of map.get(3) ?? []) {
  const f = fields(raw as Uint8Array)
  if (num(f, 1) !== 0) continue
  const sub = subareas.get(num(f, 6))
  if (!sub) continue
  const name = str(f, 3)
  const scale = (f.get(7)?.[0] as number | undefined) ?? 1
  if (scale !== 1) throw new Error(`${name}: scale ${scale}, expected 1 pixel per field`)
  // map.dat names the asset file itself (`subarea-NNNN-<sha256>.bmp.lzma`).
  if (!existsSync(join(ASSETS, name))) {
    missing++
    continue
  }
  const { width, height, runs } = maskRuns(unpackBmp(join(ASSETS, name)))
  const [w, h] = [num(f, 4), num(f, 5)]
  if (width !== w || height !== h) throw new Error(`${name}: image ${width}×${height}, map.dat says ${w}×${h}`)
  sub.origin = coord(msg(f, 2))
  sub.size = [w, h]
  sub.runs = runs
  masks++
}
if (areas.length < 20 || masks < 100) throw new Error(`map.dat changed shape: ${areas.length} areas, ${masks} masks`)

const result = {
  source: { map: file },
  bounds: [coord(msg(map, 4)), coord(msg(map, 5))],
  area: areas.sort((a, b) => a.id - b.id),
  subarea: [...subareas.values()].sort((a, b) => a.id - b.id),
  npc: npcs.sort((a, b) => a.name.localeCompare(b.name) || a.subarea - b.subarea),
}
// One row per line: an update's diff reads as the list of what changed.
const body = Object.entries(result)
  .map(([k, v]) =>
    Array.isArray(v) && typeof v[0] === 'object' && !Array.isArray(v[0])
      ? `"${k}": [\n${v.map((r) => `  ${JSON.stringify(r)}`).join(',\n')}\n]`
      : `"${k}": ${JSON.stringify(v)}`,
  )
  .join(',\n')
writeFileSync(OUT, `{\n${body}\n}\n`)
console.log(
  `${areas.length} areas, ${subareas.size} subareas (${masks} with masks${missing ? `, ${missing} mask files missing` : ''}), ${npcs.length} NPCs →`,
  OUT,
)
