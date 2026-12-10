/**
 * The map's files: `creatures.json`, `spawns.json`, `areas.json` and `spawn-chances.json`. They come
 * from Crystal Server, the client's map data, the grown subareas, the kill statistics and the wiki's
 * creatures, never from auctions, so the build writes them as their own stage (see `lock.ts`):
 * changing one of them doesn't redo the auction pass.
 */
import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import bestiaryWiki from '@tibia100/data/tibia-wiki/bestiary'
import bosstiaryWiki from '@tibia100/data/tibia-wiki/bosstiary'
import crystalSpawns from '@tibia100/data/crystal-server/spawns'
import crystalBosses from '@tibia100/data/crystal-server/bosses'
import wikiBosses from '@tibia100/data/tibia-wiki/boss-positions'
import mapdata from '@tibia100/data/tibia-client/mapdata'
import npcLooks from '@tibia100/data/crystal-server/npcs'
import killStats from '@tibia100/data/kill-stats/bosses'
import grownSubareas from '@tibia100/data/subareas'
import type { SubareasFile } from '@tibia100/subareas'
import type {
  AreasFile,
  CreatureStats,
  CreaturesFile,
  MapTile,
  SpawnChancesFile,
  SpawnSquare,
  SpawnsFile,
} from '@tibia100/shared/siteData'
import { creatureKey } from '@tibia100/tibia-bazaar/canon'
import { wikiPlaces } from './wikiText.ts'
import { bossPins, type CrystalPoint, type WikiPoint } from './bossPins.ts'

/** `creatures.json`: each bestiary and bosstiary creature's stats, by catalog key. */
function creatureStatsFile(): CreaturesFile {
  const out: CreaturesFile = {}
  for (const c of [...bestiaryWiki, ...bosstiaryWiki]) {
    const { hp, exp, armor, speed, mitigation, res, loot } = c
    const stats: CreatureStats = { hp, exp, armor, speed, mitigation, res, loot: loot as CreatureStats['loot'] }
    for (const k of Object.keys(stats) as (keyof CreatureStats)[]) if (stats[k] == null) delete stats[k]
    if (Object.keys(stats).length) out[creatureKey(c.name)] = { ...out[creatureKey(c.name)], ...stats }
  }
  return out
}

/**
 * `spawns.json`: where each bestiary and bosstiary creature spawns (Crystal Server's world map,
 * counted per square), by catalog key, for the map, with each bosstiary boss's pins (`bossPins`).
 * Lazy-loaded like `creatures.json`.
 */
function spawnsFile(): SpawnsFile {
  const known = new Set([...bestiaryWiki, ...bosstiaryWiki].map((c) => creatureKey(c.name)))
  const sqSubs = ((grownSubareas as unknown as SubareasFile).squares ?? {}) as Record<string, number>
  const spawns: SpawnsFile['spawns'] = {}
  for (const [name, squares] of Object.entries(crystalSpawns.spawns)) {
    const key = creatureKey(name)
    if (!known.has(key)) continue
    const tagged = (squares as SpawnSquare[]).map(([x, y, z, n]): SpawnSquare => {
      const sub = sqSubs[`${x},${y},${z}`]
      return sub ? [x, y, z, n, sub] : [x, y, z, n]
    })
    spawns[key] = [...(spawns[key] ?? []), ...tagged]
  }
  const bosses: SpawnsFile['bosses'] = {}
  const crystal = crystalBosses.bosses as unknown as Record<string, CrystalPoint[]>
  const wiki = wikiBosses.bosses as unknown as Record<string, WikiPoint[]>
  let dropped = 0
  for (const { name } of bosstiaryWiki) {
    const r = bossPins(crystal[name] ?? [], wiki[name] ?? [])
    if (r.pins.length) bosses[creatureKey(name)] = r.pins
    dropped += r.dropped.length
    for (const p of r.dropped) console.log(`[spawns] ${name}: Crystal ${p[3]} at ${p.slice(0, 3).join(',')} is far from the place TibiaWiki names, left out`)
  }
  console.log(`[spawns] boss pins for ${Object.keys(bosses).length}/${bosstiaryWiki.length} bosses (${dropped} Crystal pins left out)`)
  return { source: crystalSpawns.source, cell: crystalSpawns.cell, spawns, bosses }
}

/** Lower case letters and digits only: how a wiki name and a kill-statistics race name compare. */
const nameKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

const SMALL_WORDS = new Set(['a', 'an', 'and', 'of', 'the'])
/** The race names the kill statistics use: "crustaceae giganticae" → "Crustaceae Giganticae", "fahim the wise" → "Fahim the Wise". */
const titleCase = (s: string) =>
  s
    .split(' ')
    .map((w, i) => (i > 0 && SMALL_WORDS.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ')

/** Wiki creatures by `nameKey`: a bosstiary creature wins over a bestiary one with the same name. */
function wikiCreatures(): Map<string, { key: string; name: string }> {
  const index = new Map<string, { key: string; name: string }>()
  for (const c of [...bosstiaryWiki, ...bestiaryWiki]) {
    const k = nameKey(c.name)
    if (!index.has(k)) index.set(k, { key: creatureKey(c.name), name: c.name })
  }
  return index
}

/**
 * `spawn-chances.json`: how world-spawning creatures respawn and when each world last killed them (the
 * kill statistics, `@tibia100/kill-stats`), by catalog key. Lazy-loaded by the spawn chances tool. A race the
 * wiki lists (bosstiary or bestiary) takes its key; the statistics name races in the game's plural
 * ("midnight panthers"), so an "s" or "es" ending matches too. Other races (no wiki page) keep their
 * own name.
 */
export function spawnChancesFile(): SpawnChancesFile {
  const wiki = wikiCreatures()
  const asOf = killStats.to
  const creatures: SpawnChancesFile['creatures'] = {}
  const names: SpawnChancesFile['names'] = {}
  const races: SpawnChancesFile['races'] = {}
  for (const [race, stats] of Object.entries(killStats.bosses)) {
    const n = nameKey(race)
    const hit = wiki.get(n) ?? wiki.get(n.replace(/es$/, '')) ?? wiki.get(n.replace(/s$/, ''))
    const key = hit?.key ?? creatureKey(race)
    races[race] = key
    names[key] = hit?.name ?? titleCase(race)
    creatures[key] = stats as SpawnChancesFile['creatures'][string]
  }
  const day = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86_400_000
  const lastKill: SpawnChancesFile['lastKill'] = {}
  for (const [world, kills] of Object.entries(killStats.lastKill as Record<string, Record<string, string>>)) {
    const out: Record<string, number> = {}
    for (const [race, date] of Object.entries(kills)) {
      const key = races[race]
      if (key) out[key] = Math.round(day(asOf) - day(date))
    }
    lastKill[world] = out
  }
  return { source: killStats.source, asOf, creatures, names, races, lastKill }
}

/** Name for matching wiki places to subareas: lowercase letters and digits. */
const placeKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/**
 * The creatures TibiaWiki's locations put in each subarea, by subarea id: a `[[link]]` in a
 * creature's location named like a subarea ("Port Hope" also finds "Port Hope City"). A subarea
 * named like a whole area ("Edron") is left out: the wiki means the area, not that small subarea.
 */
function wikiSubareaCreatures(known: Set<string>): Map<number, Set<string>> {
  const byName = new Map<string, number>()
  for (const s of mapdata.subarea) {
    const n = placeKey(s.name)
    if (!byName.has(n)) byName.set(n, s.id)
    if (n.endsWith('city') && !byName.has(n.slice(0, -4))) byName.set(n.slice(0, -4), s.id)
  }
  const areaNames = new Set(mapdata.area.map((a) => placeKey(a.name)))
  const subName = new Map(mapdata.subarea.map((s) => [s.id, s.name]))
  const out = new Map<number, Set<string>>()
  for (const c of [...bestiaryWiki, ...bosstiaryWiki] as { name: string; location?: string | null }[]) {
    const key = creatureKey(c.name)
    if (!known.has(key)) continue
    for (const place of wikiPlaces(c.location, 12) ?? []) {
      const id = byName.get(placeKey(place))
      if (!id || areaNames.has(placeKey(subName.get(id)!))) continue
      const set = out.get(id) ?? new Set<string>()
      set.add(key)
      out.set(id, set)
    }
  }
  return out
}

/**
 * `areas.json`: the Cyclopedia map's areas, subareas (with their shapes and estimated sizes, from
 * `scrapers/subareas`) and NPCs, and the bestiary and bosstiary creatures of each subarea, by
 * catalog key: the ones Crystal Server spawns there (with their count), then the ones only
 * TibiaWiki's locations put there (count 0). The site reads creatures per subarea only from here,
 * so the map's lists, its shading and Echo Wardens agree. Lazy-loaded by the map.
 */
function areasFile(): AreasFile {
  const known = new Set([...bestiaryWiki, ...bosstiaryWiki].map((c) => creatureKey(c.name)))
  const wikiIn = wikiSubareaCreatures(known)
  const grown = grownSubareas.subareas as unknown as SubareasFile['subareas']
  const tile = (t: number[] | null) => (t ? (t as MapTile) : null)
  const looks = new Map(Object.entries(npcLooks.npcs as Record<string, number[]>).map(([name, look]) => [name.toLowerCase(), look]))
  return {
    source: { map: mapdata.source.map, spawns: crystalSpawns.source, npcs: npcLooks.source },
    subareaFloor: 7,
    areas: mapdata.area.map((a) => ({ id: a.id, name: a.name, label: tile(a.label), subareas: a.subareas })),
    subareas: mapdata.subarea.map((s) => {
      const creatures = new Map<string, number>()
      const g = grown[s.id]
      for (const [name, n] of Object.entries(g?.creatures ?? {})) {
        const key = creatureKey(name)
        if (known.has(key)) creatures.set(key, (creatures.get(key) ?? 0) + n)
      }
      const wiki = [...(wikiIn.get(s.id) ?? [])].filter((k) => !creatures.has(k)).sort()
      return {
        id: s.id,
        name: s.name,
        area: s.area,
        label: tile(s.label),
        origin: tile(s.origin),
        runs: (s.runs as number[][]).flat(),
        size: g ? { tiles: g.tiles, basis: g.basis } : null,
        creatures: [...[...creatures].sort(([a, n], [b, m]) => m - n || a.localeCompare(b)), ...wiki.map((k): [string, number] => [k, 0])],
      }
    }),
    npcs: mapdata.npc.flatMap((n): AreasFile['npcs'] => {
      if (!n.at) return []
      const look = looks.get(n.name.toLowerCase())
      return [look ? [n.name, n.at[0]!, n.at[1]!, n.at[2]!, n.subarea, look] : [n.name, n.at[0]!, n.at[1]!, n.at[2]!, n.subarea]]
    }),
    travelers: Object.entries(npcLooks.travelers as Record<string, { at: number[]; town: string; day?: number }[]>).map(
      ([name, spots]) => ({
        name,
        look: looks.get(name.toLowerCase()) ?? null,
        spots: spots.map((p) => ({ ...p, at: p.at as MapTile })),
      }),
    ),
  }
}

/** The map's files, each written beside its final name first and renamed over it. */
export const WORLD_FILES = ['creatures.json', 'spawns.json', 'areas.json', 'spawn-chances.json'] as const

/** Write the map's files to `outDir`. */
export function writeWorld(outDir: string): void {
  mkdirSync(outDir, { recursive: true })
  const files: Record<(typeof WORLD_FILES)[number], unknown> = {
    'creatures.json': creatureStatsFile(),
    'spawns.json': spawnsFile(),
    'areas.json': areasFile(),
    'spawn-chances.json': spawnChancesFile(),
  }
  const tag = `.${process.pid}-${Date.now()}.tmp`
  for (const [name, body] of Object.entries(files)) writeFileSync(join(outDir, name + tag), JSON.stringify(body))
  for (const name of WORLD_FILES) renameSync(join(outDir, name + tag), join(outDir, name))
}
