/**
 * What the Tibia client doesn't ship, from Crystal Server (github.com/zimbadev/crystalserver):
 * title ids (`game.cpp`). The client's own data (`qtclient.ts`) is trusted first; Crystal's mount
 * ids, quest ids (`quests.lua`) and charm codes are kept here for reference only (we id mounts by
 * look type, and quests and charms by the client's ids).
 *
 * Crystal is an emulator: its title list lags behind the game, so titles it doesn't know get no
 * id. Usage: `bun run crystal [commit]` (default: the pinned commit below).
 */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

const REPO = 'zimbadev/crystalserver'
const COMMIT = process.argv[2] ?? 'b2b95bb4ac9320f7061be25f64e0ee5b30dec89c'
const OUT = join(import.meta.dir, '..', '..', '..', 'data', 'crystal-server', 'crystal.json')

async function raw(path: string): Promise<string> {
  const res = await fetch(`https://raw.githubusercontent.com/${REPO}/${COMMIT}/${path}`)
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`)
  return res.text()
}

const unescapeLua = (s: string) => s.replace(/\\"/g, '"').replace(/\\'/g, "'")

const [mountsXml, gameCpp, questsLua, creaturesHpp] = await Promise.all([
  raw('data/XML/mounts.xml'),
  raw('src/game/game.cpp'),
  raw('data-global/lib/core/quests.lua'),
  raw('src/creatures/creatures_definitions.hpp'),
])

const mount = [...mountsXml.matchAll(/<mount\s+id="(\d+)"\s+clientid="(\d+)"\s+name="([^"]+)"/g)].map((m) => ({
  id: Number(m[1]),
  look: Number(m[2]),
  name: m[3]!,
}))
const title = [...gameCpp.matchAll(/Title\((\d+),\s*\w+,\s*"((?:[^"\\]|\\.)+)"/g)].map((m) => ({
  id: Number(m[1]),
  name: unescapeLua(m[2]!),
}))
/** Quest log quests (Crystal's own ids; for reference). */
const quest = [...questsLua.matchAll(/^\t\t\[(\d+)\] = \{\s*\n\t\t\tname = "((?:[^"\\]|\\.)+)"/gm)].map((m) => ({
  id: Number(m[1]),
  name: unescapeLua(m[2]!),
}))

/** `CHARM_MAJOR_LOW_BLOW = 15` → `{ id: 15, type: 'Major', code: 'LOWBLOW' }` (names are joined up). */
const charm = [...creaturesHpp.matchAll(/^\s*CHARM_(MAJOR|MINOR)_(\w+) = (\d+),/gm)].map((m) => ({
  id: Number(m[3]),
  type: m[1] === 'MAJOR' ? 'Major' : 'Minor',
  code: m[2]!,
}))

if (!mount.length || !title.length || !quest.length || !charm.length) throw new Error('A Crystal source file changed shape: nothing parsed')
writeFileSync(OUT, JSON.stringify({ source: `${REPO}@${COMMIT}`, mount, title, quest, charm }, null, 1) + '\n')
console.log(`crystal.json: ${mount.length} mounts, ${title.length} titles, ${quest.length} quests, ${charm.length} charms`)
