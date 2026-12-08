/**
 * Game ids from the Tibia client's own data, as shipped with qtclient (tibiajs `apps/qtclient`):
 * the `staticdata-*.dat` protobuf (`StaticData` in `client/tibia/protobuf/staticdata.proto`) gives
 * creature race ids, boss race ids, achievement ids and quest log ids; `game-tables/charms.json`
 * gives charm ids. This is the source we trust first; Crystal (`crystal.ts`) only fills what the
 * client doesn't ship (title ids).
 *
 * Usage: `bun run qtclient [path to apps/qtclient]` (default: a tibiajs checkout next to this repo).
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ROOT = resolve(process.argv[2] ?? join(import.meta.dir, '../../../../tibiajs/apps/qtclient'))
const ASSETS = join(ROOT, 'data', 'assets')
const OUT = join(import.meta.dir, '..', 'generated', 'qtclient.json')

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
/** `{id, name}` rows of a repeated `StaticData` field whose messages start `id = 1; name = 2`. */
function rows(data: Map<number, (number | Uint8Array)[]>, field: number): { id: number; name: string }[] {
  return (data.get(field) ?? []).map((m) => {
    const f = fields(m as Uint8Array)
    return { id: (f.get(1)?.[0] as number) ?? 0, name: text.decode(f.get(2)?.[0] as Uint8Array) }
  })
}

const file = readdirSync(ASSETS).find((f) => /^staticdata-[0-9a-f]+\.dat$/.test(f))
if (!file) throw new Error(`no staticdata-*.dat in ${ASSETS}`)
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
  monster: rows(data, 1),
  achievement: rows(data, 3),
  boss: rows(data, 5),
  quest: rows(data, 6),
  charm: charms.map((c) => ({ id: c.id, name: c.name, kind: c.kind })),
}
writeFileSync(OUT, JSON.stringify(result, null, 1) + '\n')
console.log(
  Object.entries(result)
    .filter(([k]) => k !== 'source')
    .map(([k, v]) => `${k} ${(v as unknown[]).length}`)
    .join(', '),
  '→',
  OUT,
)
