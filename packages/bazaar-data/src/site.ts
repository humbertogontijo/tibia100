/**
 * Build the web app's static data bundle from auction facts + the TibiaWiki catalog.
 *
 *   <out>/catalog.json      every trackable thing, with readable names and bazaar holder counts
 *   <out>/bazaar/<xx>.json  latest auction snapshot per character name, sharded by name hash
 *
 * Shards reference catalog entries by **index** (bitsets), so a shard is only valid for the
 * catalog it was built with; both carry the same `version`.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import achievementsWiki from '../../../scrapers/tibia-wiki/generated/v1/achievements.ts'
import bestiaryWiki from '../../../scrapers/tibia-wiki/generated/v1/bestiary.ts'
import bosstiaryWiki from '../../../scrapers/tibia-wiki/generated/v1/bosstiary.ts'
import mountsWiki from '../../../scrapers/tibia-wiki/generated/v1/mounts.ts'
import outfitsWiki from '../../../scrapers/tibia-wiki/generated/v1/outfits.ts'
import questsWiki from '../../../scrapers/tibia-wiki/generated/v1/quests.ts'
import { CREATURE_IMAGES_PATH } from './creature_images.ts'
import { creatureKey, isJunkEntry, normalizeSex, normalizeVocation, questKey } from './canon.ts'
import { rowToAuctionFact, type AuctionFact } from './models.ts'
import { REPO_ROOT } from './paths.ts'
import { iterAllFactRows } from './store.ts'

export const SHARD_COUNT = 256

/** FNV-1a over the normalized name; the web app computes the same shard. */
export function nameShard(name: string): string {
  let h = 0x811c9dc5
  for (const ch of normalizeName(name)) {
    h ^= ch.codePointAt(0)!
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return (h % SHARD_COUNT).toString(16).padStart(2, '0')
}

export function normalizeName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ')
}

/** Strip TibiaWiki markup to plain text: `[[A|B]]`→B, `[[A]]`→A, templates/html removed. */
export function wikiText(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined
  const text = raw
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/\[https?:\/\/\S+\s([^\]]*)\]/g, '$1')
    .replace(/\{\{[^}]*\}\}/g, '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/'{2,}/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return text || undefined
}

const titleCaseQuest = (key: string) =>
  key
    .split('__')
    .map((part) =>
      part
        .split('_')
        .filter(Boolean)
        .map((w, i) =>
          i > 0 && ['of', 'the', 'a', 'an', 'in', 'and', 'to'].includes(w)
            ? w
            : w[0]!.toUpperCase() + w.slice(1),
        )
        .join(' '),
    )
    .join(' - ')

type Metric = 'achievement' | 'bestiary' | 'bosstiary' | 'quest' | 'outfit' | 'mount'
const METRICS: Metric[] = ['achievement', 'bestiary', 'bosstiary', 'quest', 'outfit', 'mount']

/**
 * `holders` is null when the bazaar data cannot say: store outfits/mounts were not captured by
 * the historic scrapers, so "nobody has it" would be a lie.
 */
type Base = { key: string; name: string; holders: number | null }

export type SiteCatalog = {
  version: string
  generatedAt: string
  window: { from: string | null; to: string | null }
  characters: number
  /** Auction table for "who had it" lists: `holders/auctions/0..chunks-1.json`. */
  auctions: { total: number; chunk: number; chunks: number }
  population: Record<Metric, number>
  /** Count of owned entries at percentiles 0..100 among bazaar characters, per metric. */
  distribution: Record<Metric, number[]>
  worlds: string[]
  achievement: (Base & {
    grade: number | null
    points: number | null
    secret: boolean
    category: string
    description?: string
    spoiler?: string
  })[]
  /** `img`: static.tibia.com image path (relative to /images/), see `creature_images.ts`. */
  bestiary: (Base & { class: string | null; difficulty: string | null; img?: string })[]
  bosstiary: (Base & { class: string | null; img?: string })[]
  quest: (Base & { premium: boolean | null; level: string | null; wiki?: string })[]
  outfit: (Base & {
    male: number | null
    female: number | null
    type: string | null
    /** Holders with addon 1, addon 2, both. */
    addons: [number, number, number]
  })[]
  mount: (Base & { ids: string[]; store: boolean })[]
}

/** Compact snapshot of one auctioned character (see `encodeBits`). */
export type BazaarSnapshot = {
  n: string
  w: string
  v: string
  l: number
  s: 'm' | 'f'
  /** Auction end date (YYYY-MM-DD). */
  d: string
  a?: string
  b?: string
  x?: string
  q?: string
  m?: string
  /** One char per outfit index: `.` not owned, `0`–`3` addons. Trailing `.` trimmed. */
  o?: string
  /** Metrics this snapshot could not capture. */
  u?: Metric[]
}

/**
 * "Who had it" lists. Every auction is stored once in `holders/auctions/<chunk>.json` (newest
 * first, `AUCTION_CHUNK` rows per file); each entry's `holders/<metric>/<key>.json` says which
 * auctions had it, in the cheapest of three encodings:
 *
 * - `{ n, rows }` — the rows themselves (rare entries; one fetch, no table needed)
 * - `{ n, d }`    — table indices as deltas (`d[0]` absolute, then gaps)
 * - `{ n, b }`    — base64url bitset over table indices (common entries)
 */
export type AuctionRow = [auctionId: number, name: string, level: number, vocation: string, world: string, date: string]
export type HolderFile = { n: number; rows?: AuctionRow[]; d?: number[]; b?: string }
export const AUCTION_CHUNK = 2000
const INLINE_MAX = 200

/** Entry key → file-safe name (outfit/mount/quest keys are already safe; be defensive). */
export function holderFileKey(key: string): string {
  return key.replace(/[^A-Za-z0-9_-]/g, '_')
}

function encodeBits(indices: Iterable<number>, size: number): string | undefined {
  const bytes = new Uint8Array(Math.ceil(size / 8))
  let any = false
  for (const i of indices) {
    bytes[i >> 3]! |= 1 << (i & 7)
    any = true
  }
  if (!any) return undefined
  return Buffer.from(bytes).toString('base64url')
}

function quantiles(values: number[]): number[] {
  if (!values.length) return []
  const sorted = [...values].sort((a, b) => a - b)
  return Array.from({ length: 101 }, (_, p) =>
    sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * (sorted.length - 1)))]!,
  )
}

export function buildSiteData(options: { outDir?: string } = {}) {
  const outDir = options.outDir ?? join(REPO_ROOT, 'apps', 'web', 'public', 'data')

  // ---- catalog skeleton from the wiki -------------------------------------------------------
  const achievement: SiteCatalog['achievement'] = achievementsWiki
    .filter((a) => a.achievementId)
    .map((a) => ({
      key: String(a.achievementId),
      name: a.name,
      holders: 0,
      grade: a.grade ?? null,
      points: a.points ?? null,
      secret: Boolean(a.secret),
      category: a.category ?? 'misc',
      description: wikiText(a.description),
      spoiler: wikiText(a.spoiler),
    }))
  const creatureImages: Record<string, string> = existsSync(CREATURE_IMAGES_PATH)
    ? JSON.parse(readFileSync(CREATURE_IMAGES_PATH, 'utf8'))
    : {}
  const img = (key: string) => (creatureImages[key] ? { img: creatureImages[key] } : {})
  const bestiary: SiteCatalog['bestiary'] = bestiaryWiki.map((b) => ({
    key: creatureKey(b.name),
    name: b.name,
    holders: 0,
    class: b.bestiaryClass ?? null,
    difficulty: b.bestiaryLevel ?? null,
    ...img(creatureKey(b.name)),
  }))
  const bosstiary: SiteCatalog['bosstiary'] = bosstiaryWiki.map((b) => ({
    key: creatureKey(b.name),
    name: b.name,
    holders: 0,
    class: b.bosstiaryClass ?? null,
    ...img(creatureKey(b.name)),
  }))
  const outfit: SiteCatalog['outfit'] = outfitsWiki
    .filter((o) => o.male_id || o.female_id)
    .map((o) => ({
      key: questKey(o.name),
      name: o.name,
      holders: 0,
      male: o.male_id ? Number(o.male_id) : null,
      female: o.female_id ? Number(o.female_id) : null,
      type: o.primarytype ?? null,
      addons: [0, 0, 0],
    }))
  const mount: SiteCatalog['mount'] = mountsWiki
    .filter((m) => m.mount_client_ids?.length || m.mount_id)
    .map((m) => ({
      key: String(m.mount_id ?? m.mount_client_ids[0]),
      name: m.name,
      holders: 0,
      ids: [...new Set([...(m.mount_client_ids ?? []), ...(m.mount_id ? [m.mount_id] : [])])],
      store: Boolean(m.bought),
    }))

  const byKey = <T extends Base>(list: T[]) => {
    const map = new Map<string, number>()
    list.forEach((e, i) => {
      if (!map.has(e.key)) map.set(e.key, i)
    })
    return map
  }
  const achievementIdx = byKey(achievement)
  const bestiaryIdx = byKey(bestiary)
  const bosstiaryIdx = byKey(bosstiary)
  const outfitByLook = new Map<number, number>()
  outfit.forEach((o, i) => {
    if (o.male != null) outfitByLook.set(o.male, i)
    if (o.female != null) outfitByLook.set(o.female, i)
  })
  const mountIdx = new Map<string, number>()
  mount.forEach((m, i) => m.ids.forEach((id) => mountIdx.set(id, i)))

  // Quest lines only exist on the bazaar (the wiki lists quests, not quest lines): collect keys
  // first, then name them from the wiki where a matching "<line> Quest" page exists.
  const facts: AuctionFact[] = []
  for (const row of iterAllFactRows()) facts.push(rowToAuctionFact(row))
  const seenAuctions = new Set<number>()
  const uniqueFacts = facts
    .filter((f) =>
      seenAuctions.has(f.auction_id) ? false : (seenAuctions.add(f.auction_id), true),
    )
    .sort((a, b) =>
      a.auction_end_date < b.auction_end_date ? -1 : a.auction_end_date > b.auction_end_date ? 1 : 0,
    )

  const questCounts = new Map<string, number>()
  for (const f of uniqueFacts) {
    for (const q of new Set(f.quest_keys)) {
      if (!isJunkEntry(q)) questCounts.set(q, (questCounts.get(q) ?? 0) + 1)
    }
  }
  const wikiQuest = new Map(questsWiki.map((q) => [questKey(q.name), q]))
  const keepQuestSuffix = new Set(['what_a_foolish'])
  const quest: SiteCatalog['quest'] = [...questCounts.entries()]
    // `no_quest_line_finished` is the bazaar's empty-state row, not a quest line.
    .filter(([key, n]) => n >= 5 && !key.startsWith('no_'))
    .map(([key]) => {
      const wiki = wikiQuest.get(`${key}_quest`) ?? wikiQuest.get(key)
      return {
        key,
        name: wiki
          ? keepQuestSuffix.has(key)
            ? wiki.name
            : wiki.name.replace(/ Quest$/, '')
          : titleCaseQuest(key),
        holders: 0,
        premium: wiki?.premium ?? null,
        level: wiki?.lvl != null ? String(wiki.lvl) : null,
        ...(wiki ? { wiki: wiki.name } : {}),
      }
    })
  const questIdx = byKey(quest)

  for (const list of [achievement, bestiary, bosstiary, quest, outfit, mount] as Base[][]) {
    list.sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }))
  }
  // Re-index after sorting.
  const reindex = <T extends Base>(list: T[], map: Map<string, number>) => {
    map.clear()
    list.forEach((e, i) => {
      if (!map.has(e.key)) map.set(e.key, i)
    })
  }
  reindex(achievement, achievementIdx)
  reindex(bestiary, bestiaryIdx)
  reindex(bosstiary, bosstiaryIdx)
  reindex(quest, questIdx)
  outfitByLook.clear()
  outfit.forEach((o, i) => {
    if (o.male != null) outfitByLook.set(o.male, i)
    if (o.female != null) outfitByLook.set(o.female, i)
  })
  mountIdx.clear()
  mount.forEach((m, i) => m.ids.forEach((id) => mountIdx.set(id, i)))

  // ---- holder counts, distributions, snapshots ----------------------------------------------
  const population = Object.fromEntries(METRICS.map((m) => [m, 0])) as Record<Metric, number>
  const counts = Object.fromEntries(METRICS.map((m) => [m, [] as number[]])) as Record<
    Metric,
    number[]
  >
  const worlds = new Set<string>()
  let minEnd: string | null = null
  let maxEnd: string | null = null
  const latestByName = new Map<string, BazaarSnapshot>()

  // Auction table, newest first: fact j (ascending by date) lands at row `total - 1 - j`.
  const total = uniqueFacts.length
  const auctionRows: AuctionRow[] = new Array(total)
  const bitBytes = Math.ceil(total / 8)
  const holderBits = Object.fromEntries(METRICS.map((m) => [m, new Map<number, Uint8Array>()])) as Record<
    Metric,
    Map<number, Uint8Array>
  >
  let row = total
  const remember = (metric: Metric, i: number) => {
    const map = holderBits[metric]
    let bits = map.get(i)
    if (!bits) map.set(i, (bits = new Uint8Array(bitBytes)))
    bits[row >> 3]! |= 1 << (row & 7)
  }

  const indicesOf = (keys: string[], map: Map<string, number>) => {
    const out = new Set<number>()
    for (const k of keys) {
      const i = map.get(k)
      if (i != null) out.add(i)
    }
    return out
  }

  for (const f of uniqueFacts) {
    if (f.world) worlds.add(f.world)
    if (!minEnd || f.auction_end_date < minEnd) minEnd = f.auction_end_date
    if (!maxEnd || f.auction_end_date > maxEnd) maxEnd = f.auction_end_date
    const unknown = new Set(f.unknown_metrics ?? [])
    row -= 1
    auctionRows[row] = [
      f.auction_id,
      f.character_name,
      f.level,
      normalizeVocation(f.vocation),
      f.world,
      f.auction_end_date,
    ]

    const sets = {
      achievement: indicesOf(f.achievement_ids, achievementIdx),
      bestiary: indicesOf(f.bestiary_slugs.map(creatureKey), bestiaryIdx),
      bosstiary: indicesOf(f.bosstiary_slugs.map(creatureKey), bosstiaryIdx),
      quest: indicesOf(f.quest_keys, questIdx),
      mount: indicesOf(f.mount_ids, mountIdx),
    }
    const outfitAddons = new Map<number, number>()
    for (const slug of f.outfit_slugs) {
      const [look, addons] = slug.split(':').map(Number)
      const i = outfitByLook.get(look!)
      if (i == null) continue
      outfitAddons.set(i, (outfitAddons.get(i) ?? 0) | (addons! & 3))
    }

    const lists: [Metric, Base[], Set<number>][] = [
      ['achievement', achievement, sets.achievement],
      ['bestiary', bestiary, sets.bestiary],
      ['bosstiary', bosstiary, sets.bosstiary],
      ['quest', quest, sets.quest],
      ['mount', mount, sets.mount],
    ]
    for (const [metric, list, set] of lists) {
      if (unknown.has(metric)) continue
      population[metric] += 1
      counts[metric].push(set.size)
      for (const i of set) {
        list[i]!.holders! += 1
        remember(metric, i)
      }
    }
    if (!unknown.has('outfit')) {
      population.outfit += 1
      counts.outfit.push(outfitAddons.size)
      for (const [i, addons] of outfitAddons) {
        const o = outfit[i]!
        o.holders! += 1
        remember('outfit', i)
        if (addons & 1) o.addons[0] += 1
        if (addons & 2) o.addons[1] += 1
        if (addons === 3) o.addons[2] += 1
      }
    }

    const nameKey = normalizeName(f.character_name)
    const prev = latestByName.get(nameKey)
    if (prev && prev.d >= f.auction_end_date) continue
    let o = ''
    for (let i = 0; i < outfit.length; i++) {
      const a = outfitAddons.get(i)
      o += a == null ? '.' : String(a)
    }
    o = o.replace(/\.+$/, '')
    const snap: BazaarSnapshot = {
      n: f.character_name,
      w: f.world,
      v: normalizeVocation(f.vocation),
      l: f.level,
      s: normalizeSex(f.sex) === 'female' ? 'f' : 'm',
      d: f.auction_end_date,
      a: encodeBits(sets.achievement, achievement.length),
      b: encodeBits(sets.bestiary, bestiary.length),
      x: encodeBits(sets.bosstiary, bosstiary.length),
      q: encodeBits(sets.quest, quest.length),
      m: encodeBits(sets.mount, mount.length),
      o: o || undefined,
      u: unknown.size ? ([...unknown].filter((m) => METRICS.includes(m as Metric)) as Metric[]) : undefined,
    }
    latestByName.set(nameKey, snap)
  }

  // Zero holders among tens of thousands of characters almost always means "not captured"
  // (store items the old scrapers skipped, entries newer or renamed vs. the wiki), not "nobody".
  for (const list of [achievement, bestiary, bosstiary, quest, outfit, mount] as Base[][]) {
    for (const e of list) if (e.holders === 0) e.holders = null
  }

  // Busts browser caches of shards/holder files whenever entries *or* their holders change.
  const version = createHash('sha256')
    .update(
      JSON.stringify([achievement, bestiary, bosstiary, quest, outfit, mount].map((l) =>
        (l as Base[]).map((e) => [e.key, e.holders]),
      )),
    )
    .update(JSON.stringify([total, minEnd, maxEnd]))
    .digest('hex')
    .slice(0, 12)

  const catalog: SiteCatalog = {
    version,
    generatedAt: new Date().toISOString(),
    window: { from: minEnd, to: maxEnd },
    characters: uniqueFacts.length,
    auctions: { total, chunk: AUCTION_CHUNK, chunks: Math.ceil(total / AUCTION_CHUNK) },
    population,
    distribution: Object.fromEntries(METRICS.map((m) => [m, quantiles(counts[m])])) as Record<
      Metric,
      number[]
    >,
    worlds: [...worlds].sort(),
    achievement,
    bestiary,
    bosstiary,
    quest,
    outfit,
    mount,
  }

  // ---- write --------------------------------------------------------------------------------
  mkdirSync(outDir, { recursive: true })
  writeFileSync(join(outDir, 'catalog.json'), JSON.stringify(catalog))
  const shardDir = join(outDir, 'bazaar')
  if (existsSync(shardDir)) rmSync(shardDir, { recursive: true })
  mkdirSync(shardDir, { recursive: true })
  const shards = new Map<string, Record<string, BazaarSnapshot>>()
  for (const [nameKey, snap] of latestByName) {
    const shard = nameShard(nameKey)
    const bucket = shards.get(shard) ?? {}
    bucket[nameKey] = snap
    shards.set(shard, bucket)
  }
  // "Who had it" lists (see `HolderFile`), fetched when an entry is opened.
  const holdersDir = join(outDir, 'holders')
  if (existsSync(holdersDir)) rmSync(holdersDir, { recursive: true })
  mkdirSync(join(holdersDir, 'auctions'), { recursive: true })
  for (let c = 0; c * AUCTION_CHUNK < total; c++) {
    writeFileSync(
      join(holdersDir, 'auctions', `${c}.json`),
      JSON.stringify(auctionRows.slice(c * AUCTION_CHUNK, (c + 1) * AUCTION_CHUNK)),
    )
  }
  const lists = { achievement, bestiary, bosstiary, quest, outfit, mount } as Record<Metric, Base[]>
  const bitsetChars = Math.ceil((bitBytes * 4) / 3)
  for (const metric of METRICS) {
    mkdirSync(join(holdersDir, metric), { recursive: true })
    for (const [i, bits] of holderBits[metric]) {
      const indices: number[] = []
      for (let byte = 0; byte < bitBytes; byte++) {
        const v = bits[byte]!
        if (!v) continue
        for (let bit = 0; bit < 8; bit++) if (v & (1 << bit)) indices.push(byte * 8 + bit)
      }
      const n = indices.length
      let file: HolderFile
      if (n <= INLINE_MAX) file = { n, rows: indices.map((r) => auctionRows[r]!) }
      else {
        const d = indices.map((r, k) => (k ? r - indices[k - 1]! : r))
        file = JSON.stringify(d).length < bitsetChars ? { n, d } : { n, b: Buffer.from(bits).toString('base64url') }
      }
      writeFileSync(join(holdersDir, metric, `${holderFileKey(lists[metric][i]!.key)}.json`), JSON.stringify(file))
    }
  }

  let shardBytes = 0
  for (let i = 0; i < SHARD_COUNT; i++) {
    const id = i.toString(16).padStart(2, '0')
    const body = JSON.stringify({ version, characters: shards.get(id) ?? {} })
    shardBytes += body.length
    writeFileSync(join(shardDir, `${id}.json`), body)
  }

  return {
    outDir,
    version,
    characters: uniqueFacts.length,
    names: latestByName.size,
    population,
    entries: {
      achievement: achievement.length,
      bestiary: bestiary.length,
      bosstiary: bosstiary.length,
      quest: quest.length,
      outfit: outfit.length,
      mount: mount.length,
    },
    catalogKB: Math.round(JSON.stringify(catalog).length / 1024),
    shardsMB: Math.round(shardBytes / 1024 / 1024),
  }
}
