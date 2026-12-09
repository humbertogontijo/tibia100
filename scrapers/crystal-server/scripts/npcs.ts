/**
 * How NPCs look, from Crystal Server's NPC scripts (`data-global/npc/*.lua` and `data-crystal/npc/*.lua`,
 * github.com/zimbadev/crystalserver): each sets `npcConfig.outfit = { lookType, lookHead, lookBody,
 * lookLegs, lookFeet, lookAddons }`. Written as `{ NPC name: [look type, head, body, legs, feet, addons] }`,
 * the creature look shape of `staticdata.json`; the map draws its NPC markers with them. NPCs dressed as
 * an item (`lookTypeEx`) are left out.
 *
 * Also where the travelling traders stand, from the scripts that place them: Rashid by weekday
 * (`scripts/globalevents/spawn/rashid.lua`) and Yasir, who may visit one of a few towns during the
 * Oriental Trader mini world change (`scripts/world_changes/oriental_trader.lua`). Written as
 * `travelers: { name: [{ at: [x, y, z], town, day? }] }`, `day` 0 for Sunday as in JavaScript.
 *
 * Crystal is an emulator: an NPC it dresses differently, or doesn't have, is off or missing.
 * Usage: `bun run npcs [commit]` (default: the commit `spawns.ts` pins).
 */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

const REPO = 'zimbadev/crystalserver'
const COMMIT = process.argv[2] ?? 'b2b95bb4ac9320f7061be25f64e0ee5b30dec89c'
const OUT = join(import.meta.dir, '..', '..', '..', 'data', 'crystal-server', 'npcs.json')
const DIRS = ['data-global/npc/', 'data-crystal/npc/']

const tree = (await (await fetch(`https://api.github.com/repos/${REPO}/git/trees/${COMMIT}?recursive=1`)).json()) as {
  truncated: boolean
  tree: { path: string; type: string }[]
}
if (tree.truncated) throw new Error('GitHub truncated the file tree')
const files = tree.tree.filter((f) => f.type === 'blob' && f.path.endsWith('.lua') && DIRS.some((d) => f.path.startsWith(d) && !f.path.slice(d.length).includes('/')))
if (files.length < 500) throw new Error(`only ${files.length} NPC scripts found`)

/** The NPC's name and look; null for a script without either. */
function parse(lua: string): [string, number[]] | null {
  const internal = lua.match(/local\s+internalNpcName\s*=\s*"([^"]+)"/)?.[1]
  const named = lua.match(/npcConfig\.name\s*=\s*"([^"]+)"/)?.[1]
  const name = named ?? internal
  const outfit = lua.match(/npcConfig\.outfit\s*=\s*\{([^}]*)\}/)?.[1]
  if (!name || !outfit) return null
  const n = (k: string) => Number(outfit.match(new RegExp(`\\b${k}\\s*=\\s*(\\d+)`))?.[1] ?? 0)
  const type = n('lookType')
  return type ? [name, [type, n('lookHead'), n('lookBody'), n('lookLegs'), n('lookFeet'), n('lookAddons')]] : null
}

const looks = new Map<string, number[]>()
let skipped = 0
const queue = [...files]
await Promise.all(
  Array.from({ length: 16 }, async () => {
    for (let f = queue.shift(); f; f = queue.shift()) {
      const res = await fetch(`https://raw.githubusercontent.com/${REPO}/${COMMIT}/${f.path}`)
      if (!res.ok) throw new Error(`${f.path}: HTTP ${res.status}`)
      const hit = parse(await res.text())
      // data-global comes first in the tree: Crystal's own copy of an NPC doesn't override it.
      if (hit && !looks.has(hit[0])) looks.set(hit[0], hit[1])
      else if (!hit) skipped++
    }
  }),
)

type Spot = { at: [number, number, number]; town: string; day?: number }
const raw = async (path: string) => {
  const res = await fetch(`https://raw.githubusercontent.com/${REPO}/${COMMIT}/${path}`)
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`)
  return res.text()
}
/** Crystal's misspellings of town names. */
const TOWN: Record<string, string> = { Svarground: 'Svargrond' }
const town = (s: string) => TOWN[s] ?? s
const pos = (s: string) => s.split(',').map((n) => Number(n.trim())) as [number, number, number]

// `[1] = { position = Position(32328, 31782, 6), city = "Carlin" }, -- Sunday` (Lua's wday: 1 is Sunday)
const rashid: Spot[] = [
  ...(await raw('data-global/scripts/globalevents/spawn/rashid.lua')).matchAll(
    /\[(\d)\]\s*=\s*\{\s*position\s*=\s*Position\(([^)]+)\),\s*city\s*=\s*"([^"]+)"/g,
  ),
].map((m) => ({ at: pos(m[2]!), town: town(m[3]!), day: Number(m[1]) - 1 }))
if (rashid.length !== 7) throw new Error(`Rashid: ${rashid.length} weekdays found`)

// `yasirPosition = Position(33102, 32884, 6), mapName = "Ankrahmun",`
const yasir: Spot[] = [
  ...(await raw('data-global/scripts/world_changes/oriental_trader.lua')).matchAll(
    /yasirPosition\s*=\s*Position\(([^)]+)\),\s*mapName\s*=\s*"([^"]+)"/g,
  ),
].map((m) => ({ at: pos(m[1]!), town: town(m[2]!) }))
if (yasir.length < 2) throw new Error(`Yasir: ${yasir.length} towns found`)

const sorted = [...looks].sort(([a], [b]) => a.localeCompare(b))
const travelers: Record<string, Spot[]> = { Rashid: rashid.sort((a, b) => a.day! - b.day!), Yasir: yasir }
for (const name of Object.keys(travelers)) if (!looks.has(name)) throw new Error(`no look for ${name}`)
writeFileSync(
  OUT,
  `{\n"source": ${JSON.stringify(`${REPO}@${COMMIT}`)},\n"npcs": {\n${sorted.map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')}\n},\n"travelers": ${JSON.stringify(travelers)}\n}\n`,
)
console.log(`npcs.json: ${looks.size} NPC looks (${skipped} scripts without one), ${Object.keys(travelers).join(' and ')} →`, OUT)
