/**
 * Write the bundle: name and auction shards, holder files, and the catalog with the files the web
 * app lazy-loads (`creatures.json`, `spawns.json`, `areas.json`, `spawn-chances.json`).
 */
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import bestiaryWiki from '@tibia100/data/tibia-wiki/bestiary'
import bosstiaryWiki from '@tibia100/data/tibia-wiki/bosstiary'
import crystalSpawns from '@tibia100/data/crystal-server/spawns'
import mapdata from '@tibia100/data/tibia-client/mapdata'
import npcLooks from '@tibia100/data/crystal-server/npcs'
import killStats from '@tibia100/data/kill-stats/bosses'
import grownSubareas from '@tibia100/data/subareas'
import type { SubareasFile } from '@tibia100/subareas'
import {
  AUCTION_CHUNK,
  auctionShard,
  AUCTION_SHARD_COUNT,
  type AreasFile,
  type SpawnChancesFile,
  type MapTile,
  holderFileKey,
  METRICS,
  nameShard,
  SHARD_COUNT,
  type BazaarSnapshot,
  type CreatureStats,
  type CreaturesFile,
  type EntryBase as Base,
  type HolderFile,
  type Metric,
  type SiteCatalog,
  type SpawnSquare,
  type SpawnsFile,
} from '@tibia100/shared/siteData'
import { creatureKey } from '@tibia100/tibia-bazaar/canon'
import { INLINE_MAX } from './encode.ts'
import { wikiPlaces } from './wikiText.ts'
import { cleanStaleBuildDirs } from './lock.ts'
import type { Holders } from './tally.ts'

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
 * counted per square), by catalog key, for the map. Lazy-loaded like `creatures.json`.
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
  return { source: crystalSpawns.source, cell: crystalSpawns.cell, spawns }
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

/** "Who had it" (see `HolderFile`): the auction rows inline when few, else row deltas or the bitset. */
function holderFile(bits: Uint8Array, holders: Holders): HolderFile {
  const indices: number[] = []
  for (let byte = 0; byte < holders.bitBytes; byte++) {
    const v = bits[byte]!
    if (!v) continue
    for (let bit = 0; bit < 8; bit++) if (v & (1 << bit)) indices.push(byte * 8 + bit)
  }
  const n = indices.length
  if (n <= INLINE_MAX) return { n, rows: indices.map((r) => holders.rows[r]!) }
  const d = indices.map((r, k) => (k ? r - indices[k - 1]! : r))
  const bitsetChars = Math.ceil((holders.bitBytes * 4) / 3)
  return JSON.stringify(d).length < bitsetChars ? { n, d } : { n, b: Buffer.from(bits).toString('base64url') }
}

/** Write the bundle to `outDir`; returns the shards' sizes in bytes. */
export function writeBundle(
  outDir: string,
  b: {
    catalog: SiteCatalog
    lists: Record<Metric, Base[]>
    latestByName: Map<string, BazaarSnapshot>
    byAuctionId: Map<number, BazaarSnapshot>
    holders: Holders
  },
) {
  const { version } = b.catalog
  // Everything goes to a private staging folder first and is swapped in at the end, so a build
  // running at the same time (the dev server rebuilds on its own) or a page loading mid-build never
  // sees a half-written bundle.
  mkdirSync(outDir, { recursive: true })
  cleanStaleBuildDirs(outDir)
  const stage = join(outDir, `.build-${process.pid}-${Date.now()}`)
  mkdirSync(stage)
  try {
    const shardDir = join(stage, 'bazaar')
    mkdirSync(shardDir, { recursive: true })
    // Names point at the auction's snapshot rather than repeating it: the snapshot already lives in
    // `auctions/`, and the name shards stay a few KB.
    const shards = new Map<string, Record<string, number>>()
    for (const [nameKey, snap] of b.latestByName) {
      const shard = nameShard(nameKey)
      const bucket = shards.get(shard) ?? {}
      bucket[nameKey] = snap.i
      shards.set(shard, bucket)
    }
    const auctionDir = join(stage, 'auctions')
    mkdirSync(auctionDir, { recursive: true })
    const auctionShards = new Map<string, Record<string, BazaarSnapshot>>()
    for (const [id, snap] of b.byAuctionId) {
      const shard = auctionShard(id)
      const bucket = auctionShards.get(shard) ?? {}
      bucket[String(id)] = snap
      auctionShards.set(shard, bucket)
    }
    // "Who had it" lists, fetched when an entry is opened.
    const holdersDir = join(stage, 'holders')
    mkdirSync(join(holdersDir, 'auctions'), { recursive: true })
    const { rows } = b.holders
    for (let c = 0; c * AUCTION_CHUNK < rows.length; c++) {
      writeFileSync(
        join(holdersDir, 'auctions', `${c}.json`),
        JSON.stringify(rows.slice(c * AUCTION_CHUNK, (c + 1) * AUCTION_CHUNK)),
      )
    }
    for (const metric of METRICS) {
      mkdirSync(join(holdersDir, metric), { recursive: true })
      for (const [i, bits] of b.holders.bits[metric]) {
        const file = holderFile(bits, b.holders)
        writeFileSync(join(holdersDir, metric, `${holderFileKey(b.lists[metric][i]!.key)}.json`), JSON.stringify(file))
      }
    }

    let shardBytes = 0
    for (let i = 0; i < SHARD_COUNT; i++) {
      const id = i.toString(16).padStart(2, '0')
      const body = JSON.stringify({ version, characters: shards.get(id) ?? {} })
      shardBytes += body.length
      writeFileSync(join(shardDir, `${id}.json`), body)
    }
    let auctionBytes = 0
    for (let i = 0; i < AUCTION_SHARD_COUNT; i++) {
      const id = i.toString(16).padStart(3, '0')
      const body = JSON.stringify({ version, auctions: auctionShards.get(id) ?? {} })
      auctionBytes += body.length
      writeFileSync(join(auctionDir, `${id}.json`), body)
    }
    writeFileSync(join(stage, 'catalog.json'), JSON.stringify(b.catalog))
    writeFileSync(join(stage, 'creatures.json'), JSON.stringify(creatureStatsFile()))
    writeFileSync(join(stage, 'spawns.json'), JSON.stringify(spawnsFile()))
    writeFileSync(join(stage, 'areas.json'), JSON.stringify(areasFile()))
    writeFileSync(join(stage, 'spawn-chances.json'), JSON.stringify(spawnChancesFile()))

    // Swap in: folders first, the catalog (which names the version the shards carry) last.
    for (const dir of ['bazaar', 'auctions', 'holders']) {
      const live = join(outDir, dir)
      const old = join(stage, `${dir}.old`)
      if (existsSync(live)) renameSync(live, old)
      renameSync(join(stage, dir), live)
    }
    renameSync(join(stage, 'creatures.json'), join(outDir, 'creatures.json'))
    renameSync(join(stage, 'spawns.json'), join(outDir, 'spawns.json'))
    renameSync(join(stage, 'areas.json'), join(outDir, 'areas.json'))
    renameSync(join(stage, 'spawn-chances.json'), join(outDir, 'spawn-chances.json'))
    renameSync(join(stage, 'catalog.json'), join(outDir, 'catalog.json'))
    rmSync(stage, { recursive: true, force: true })

    return { shardBytes, auctionBytes }
  } catch (err) {
    rmSync(stage, { recursive: true, force: true })
    throw err
  }
}
