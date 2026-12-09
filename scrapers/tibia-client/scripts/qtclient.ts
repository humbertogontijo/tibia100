/**
 * Game ids from the Tibia client's own data, as shipped with qtclient (tibiajs `apps/qtclient`):
 * the `staticdata-*.dat` protobuf (`StaticData` in `client/tibia/protobuf/staticdata.proto`) gives
 * creature race ids, boss race ids, achievement ids and quest log ids; `game-tables/charms.json`
 * gives charm ids. This is the source we trust first; Crystal (`crystal.ts`) only fills what the
 * client doesn't ship (title ids).
 *
 * Monsters and bosses also carry the look the Cyclopedia draws them with (`look`: look type, head,
 * body, legs, feet, addons; or `lookEx`: an item id), which `apps/web/scripts/outfit-sprites.py`
 * takes first. Asset files are found through `catalog-content.json`, the client's own index: an
 * update leaves stale hashed files beside the current ones.
 *
 * Usage: `bun run qtclient [path to apps/qtclient]` (default: a tibiajs checkout next to this repo).
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ROOT = resolve(process.argv[2] ?? join(import.meta.dir, '../../../../tibiajs/apps/qtclient'))
const ASSETS = join(ROOT, 'data', 'assets')
const OUT = join(import.meta.dir, '..', '..', '..', 'data', 'tibia-client', 'qtclient.json')

/** Field number → values (varints as numbers, length-delimited as bytes) of one protobuf message. */
function fields(buf: Uint8Array): Map<number, (number | Uint8Array)[]> {
  const out = new Map<number, (number | Uint8Array)[]>()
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
    } else if (wire === 1) (value = 0), (i += 8)
    else if (wire === 5) (value = 0), (i += 4)
    else throw new Error(`unsupported wire type ${wire} at ${i}`)
    out.set(field, [...(out.get(field) ?? []), value])
  }
  return out
}

const text = new TextDecoder()
const first = (f: Map<number, (number | Uint8Array)[]>, n: number) => f.get(n)?.[0]

type Look = { look?: [number, number, number, number, number, number]; lookEx?: number }

/** `Outfit` (look_type 1, colors 2 {head, body, legs, feet}, addons 3, look_type_ex 4). */
function look(buf: Uint8Array | undefined): Look {
  if (!buf) return {}
  const o = fields(buf)
  const type = (first(o, 1) as number) ?? 0
  if (type) {
    const c = first(o, 2) ? fields(first(o, 2) as Uint8Array) : new Map()
    const n = (k: number) => (first(c, k) as number) ?? 0
    return { look: [type, n(1), n(2), n(3), n(4), (first(o, 3) as number) ?? 0] }
  }
  const ex = (first(o, 4) as number) ?? 0
  return ex ? { lookEx: ex } : {}
}

/** `{id, name}` rows of a repeated `StaticData` field whose messages start `id = 1; name = 2`;
 * `withLook`: the message's field 3 is an `Outfit` (monsters and bosses). */
function rows(data: Map<number, (number | Uint8Array)[]>, field: number, withLook = false) {
  return (data.get(field) ?? []).map((m) => {
    const f = fields(m as Uint8Array)
    const row = { id: (first(f, 1) as number) ?? 0, name: text.decode(first(f, 2) as Uint8Array) }
    return withLook ? { ...row, ...look(first(f, 3) as Uint8Array | undefined) } : row
  })
}

const index = JSON.parse(readFileSync(join(ASSETS, 'catalog-content.json'), 'utf8')) as { type: string; file: string }[]
const file = index.find((e) => e.type === 'staticdata')?.file
if (!file) throw new Error(`no staticdata entry in ${ASSETS}/catalog-content.json`)
const data = fields(new Uint8Array(readFileSync(join(ASSETS, file))))
const agents = readFileSync(join(ROOT, 'AGENTS.md'), 'utf8')
const version = agents.match(/\b(\d+\.\d+\.[0-9a-f]+)\b/)?.[1] ?? null

const charms = JSON.parse(readFileSync(join(ASSETS, 'game-tables', 'charms.json'), 'utf8')) as {
  id: number
  name: string
  kind: string
}[]

const result = {
  source: { client: version, staticdata: file },
  // StaticData: 1 monster, 2 monster_class, 3 achievement, 4 house, 5 boss, 6 quest.
  monster: rows(data, 1, true),
  achievement: rows(data, 3),
  boss: rows(data, 5, true),
  quest: rows(data, 6),
  charm: charms.map((c) => ({ id: c.id, name: c.name, kind: c.kind })),
}
// One row per line: an update's diff reads as the list of what changed.
const body = Object.entries(result)
  .map(([k, v]) =>
    Array.isArray(v)
      ? `"${k}": [\n${v.map((r) => `  ${JSON.stringify(r)}`).join(',\n')}\n]`
      : `"${k}": ${JSON.stringify(v)}`,
  )
  .join(',\n')
writeFileSync(OUT, `{\n${body}\n}\n`)
console.log(
  Object.entries(result)
    .filter(([k]) => k !== 'source')
    .map(([k, v]) => `${k} ${(v as unknown[]).length}`)
    .join(', '),
  '→',
  OUT,
)
