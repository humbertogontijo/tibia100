/**
 * Write the bundle: name and auction shards, holder files, and the catalog with the files the web
 * app lazy-loads (`creatures.json`, `spawns.json`, `areas.json`).
 */
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import bestiaryWiki from '@tibia100/tibia-wiki/generated/v1/bestiary'
import bosstiaryWiki from '@tibia100/tibia-wiki/generated/v1/bosstiary'
import crystalSpawns from '@tibia100/game-ids/spawns'
import mapdata from '@tibia100/game-ids/mapdata'
import npcLooks from '@tibia100/game-ids/npcs'
import {
  AUCTION_CHUNK,
  auctionShard,
  AUCTION_SHARD_COUNT,
  type AreasFile,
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
import { creatureKey } from '../canon.ts'
import { INLINE_MAX } from './encode.ts'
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
  const spawns: SpawnsFile['spawns'] = {}
  for (const [name, squares] of Object.entries(crystalSpawns.spawns)) {
    const key = creatureKey(name)
    if (known.has(key)) spawns[key] = [...(spawns[key] ?? []), ...(squares as SpawnSquare[])]
  }
  return { source: crystalSpawns.source, cell: crystalSpawns.cell, spawns }
}

/**
 * `areas.json`: the Cyclopedia map's areas, subareas (with their shapes) and NPCs, and the bestiary
 * and bosstiary creatures spawning in each subarea, by catalog key. Lazy-loaded by the map.
 */
function areasFile(): AreasFile {
  const known = new Set([...bestiaryWiki, ...bosstiaryWiki].map((c) => creatureKey(c.name)))
  const bySubarea = crystalSpawns.subareas as Record<string, Record<string, number>>
  const tile = (t: number[] | null) => (t ? (t as MapTile) : null)
  const looks = new Map(Object.entries(npcLooks.npcs as Record<string, number[]>).map(([name, look]) => [name.toLowerCase(), look]))
  return {
    source: { map: mapdata.source.map, spawns: crystalSpawns.source, npcs: npcLooks.source },
    subareaFloor: 7,
    areas: mapdata.area.map((a) => ({ id: a.id, name: a.name, label: tile(a.label), subareas: a.subareas })),
    subareas: mapdata.subarea.map((s) => {
      const creatures = new Map<string, number>()
      for (const [name, n] of Object.entries(bySubarea[s.id] ?? {})) {
        const key = creatureKey(name)
        if (known.has(key)) creatures.set(key, (creatures.get(key) ?? 0) + n)
      }
      return {
        id: s.id,
        name: s.name,
        area: s.area,
        label: tile(s.label),
        origin: tile(s.origin),
        runs: (s.runs as number[][]).flat(),
        creatures: [...creatures].sort(([a, n], [b, m]) => m - n || a.localeCompare(b)),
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
  const stage = join(outDir, `.build-${process.pid}-${Date.now()}`)
  mkdirSync(stage)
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
  renameSync(join(stage, 'catalog.json'), join(outDir, 'catalog.json'))
  rmSync(stage, { recursive: true, force: true })

  return { shardBytes, auctionBytes }
}
