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
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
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
  /** `ach`: achievements that prove the quest line is finished (any one of them). */
  quest: (Base & { premium: boolean | null; level: string | null; wiki?: string; ach?: string[] })[]
  outfit: (Base & {
    male: number | null
    female: number | null
    type: string | null
    /** Holders with addon 1, addon 2, both. */
    addons: [number, number, number]
    /** Achievements that prove this outfit and which addons (bits: 1, 2); `sex`: only for that sex. */
    unlocks?: OutfitUnlock[]
    /** Every character has it (Basic/Premium outfits, without addons). */
    default?: true
    /** What "complete" means: `none` the outfit has no addons, `one` only one of the two can be had;
     * otherwise both addons. */
    addonRule?: 'none' | 'one'
  })[]
  /** `ach`: achievement key that proves this mount. */
  /** `ach`: achievement key that proves this mount. `achOneOf`: an achievement proving at least one
   * of the mounts sharing it (the character picks which). */
  mount: (Base & { ids: string[]; ach?: string; achOneOf?: string })[]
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
  const { outfitUnlock, mountUnlock } = achievementUnlocks()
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
  // Store (purchasable) outfits and mounts aren't tracked: anyone can buy them, so their rarity
  // says nothing about the character.
  // (Bought with something earned in game, like Lion of War's Tibiadrome points, still counts.)
  const outfit: SiteCatalog['outfit'] = outfitsWiki
    .filter((o) => (o.male_id || o.female_id) && (o.bought !== true || o.store === false))
    .map((o) => ({
      key: questKey(o.name),
      name: o.name,
      holders: 0,
      male: OUTFIT_LOOK_FIXES[o.name]?.male ?? (o.male_id ? Number(o.male_id) : null),
      female: OUTFIT_LOOK_FIXES[o.name]?.female ?? (o.female_id ? Number(o.female_id) : null),
      type: o.primarytype ?? null,
      addons: [0, 0, 0],
      ...outfitUnlock(o.name, o.achievement, o.primarytype),
      ...(o.has_addons === false ? { addonRule: 'none' as const } : ONE_ADDON_ONLY.has(o.name) ? { addonRule: 'one' as const } : {}),
    }))
  const mount: SiteCatalog['mount'] = mountsWiki
    .filter((m) => (m.mount_client_ids?.length || m.mount_id || MOUNT_ID_FIXES[m.name]) && m.bought !== true)
    .map((m) => ({
      key: String(m.mount_id ?? m.mount_client_ids[0] ?? MOUNT_ID_FIXES[m.name]![0]),
      name: m.name,
      holders: 0,
      // Corrected ids first: the sprite uses ids[0]. The key stays the wiki id (saved characters use it).
      ids: [...new Set([...(MOUNT_ID_FIXES[m.name] ?? []), ...(m.mount_client_ids ?? []), ...(m.mount_id ? [m.mount_id] : [])])],
      ...mountUnlock(m.achievement),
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
  // Static proofs, checked against the bazaar as we go (see QUEST_PROOFS).
  const questProof = new Map<string, { quest: string; holders: number; finished: number }>()
  for (const [achName, questName] of QUEST_PROOFS) {
    const a = achievementsWiki.find((x) => x.name === achName)?.achievementId
    const q = quest.find((x) => x.name === questName)
    if (!a || !q) throw new Error(`QUEST_PROOFS: no achievement "${achName}" or quest line "${questName}"`)
    questProof.set(String(a), { quest: q.key, holders: 0, finished: 0 })
    ;(q.ach ??= []).push(String(a))
  }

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

  // Ids auctions use that match no wiki entry (tracked or store): new items, or the wiki has the id
  // wrong. Reported in the build output; see MOUNT_ID_FIXES / OUTFIT_LOOK_FIXES.
  const knownLooks = new Set<number>(KNOWN_STORE_LOOKS)
  for (const o of outfitsWiki) for (const id of [o.male_id, o.female_id]) if (id) knownLooks.add(Number(id))
  for (const f of Object.values(OUTFIT_LOOK_FIXES)) knownLooks.add(f.male).add(f.female)
  const knownMounts = new Set<string>([...KNOWN_STORE_MOUNTS, ...Object.values(MOUNT_ID_FIXES).flat()])
  for (const m of mountsWiki) for (const id of [m.mount_id, ...(m.mount_client_ids ?? [])]) if (id) knownMounts.add(String(id))
  const unmatchedLooks = new Map<number, number>()
  const unmatchedMounts = new Map<string, number>()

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

    if (!unknown.has('achievement') && !unknown.has('quest')) {
      const finished = new Set(f.quest_keys)
      for (const a of new Set(f.achievement_ids)) {
        const c = questProof.get(a)
        if (!c) continue
        c.holders += 1
        if (finished.has(c.quest)) c.finished += 1
      }
    }

    const sets = {
      achievement: indicesOf(f.achievement_ids, achievementIdx),
      bestiary: indicesOf(f.bestiary_slugs.map(creatureKey), bestiaryIdx),
      bosstiary: indicesOf(f.bosstiary_slugs.map(creatureKey), bosstiaryIdx),
      quest: indicesOf(f.quest_keys, questIdx),
      mount: indicesOf(f.mount_ids, mountIdx),
    }
    const outfitAddons = new Map<number, number>()
    for (const id of f.mount_ids) if (!knownMounts.has(id)) unmatchedMounts.set(id, (unmatchedMounts.get(id) ?? 0) + 1)
    for (const slug of f.outfit_slugs) {
      const [look, addons] = slug.split(':').map(Number)
      if (!knownLooks.has(look!)) unmatchedLooks.set(look!, (unmatchedLooks.get(look!) ?? 0) + 1)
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
  // Everything goes to a private staging folder first and is swapped in at the end, so a build
  // running at the same time (the dev server rebuilds on its own) or a page loading mid-build never
  // sees a half-written bundle.
  mkdirSync(outDir, { recursive: true })
  const stage = join(outDir, `.build-${process.pid}-${Date.now()}`)
  mkdirSync(stage)
  const shardDir = join(stage, 'bazaar')
  mkdirSync(shardDir, { recursive: true })
  const shards = new Map<string, Record<string, BazaarSnapshot>>()
  for (const [nameKey, snap] of latestByName) {
    const shard = nameShard(nameKey)
    const bucket = shards.get(shard) ?? {}
    bucket[nameKey] = snap
    shards.set(shard, bucket)
  }
  // "Who had it" lists (see `HolderFile`), fetched when an entry is opened.
  const holdersDir = join(stage, 'holders')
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
  writeFileSync(join(stage, 'catalog.json'), JSON.stringify(catalog))

  // Swap in: folders first, the catalog (which names the version the shards carry) last.
  for (const dir of ['bazaar', 'holders']) {
    const live = join(outDir, dir)
    const old = join(stage, `${dir}.old`)
    if (existsSync(live)) renameSync(live, old)
    renameSync(join(stage, dir), live)
  }
  renameSync(join(stage, 'catalog.json'), join(outDir, 'catalog.json'))
  rmSync(stage, { recursive: true, force: true })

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
    /** QUEST_PROOFS the bazaar contradicts (a holder of the achievement without the quest line):
     * re-check those on the wiki. Empty when every proof holds. */
    questProofExceptions: Object.fromEntries(
      [...questProof]
        .filter(([, c]) => c.finished < c.holders)
        .map(([a, c]) => [a, `${c.holders - c.finished} of ${c.holders} holders lack ${c.quest}`]),
    ),
    /** Ids seen on auctions → how many, for ids no wiki entry has (check them on an auction page). */
    unmatched: {
      outfitLooks: Object.fromEntries([...unmatchedLooks].sort((a, b) => b[1] - a[1]).slice(0, 15)),
      mountIds: Object.fromEntries([...unmatchedMounts].sort((a, b) => b[1] - a[1]).slice(0, 15)),
    },
    shardsMB: Math.round(shardBytes / 1024 / 1024),
  }
}

/**
 * Outfits and mounts whose wiki page names an achievement that proves you have them, so importing
 * achievements can fill those in. Mounts are left out when the achievement doesn't pin one down
 * ("a blue, green or red barrel"); sex-specific outfit achievements come from EXTRA_OUTFIT_UNLOCKS.
 */
export type OutfitUnlock = { ach: string; addons: number; sex?: 'male' | 'female' }

/**
 * Outfit/achievement pairs the wiki's outfit pages don't express (checked against the bazaar:
 * sellers with Yalahari of Wisdom have Yalaharian addon 1, Power addon 2; Ritualist sellers have
 * the full Summoner on male characters and the full Mage on female ones, Alumni the reverse).
 */
const EXTRA_OUTFIT_UNLOCKS: Record<string, { ach: string; addons: number; sex?: 'male' | 'female' }[]> = {
  Yalaharian: [
    { ach: 'Yalahari of Wisdom', addons: 1 },
    { ach: 'Yalahari of Power', addons: 2 },
  ],
  Mage: [
    { ach: 'Alumni', addons: 3, sex: 'male' },
    { ach: 'Ritualist', addons: 3, sex: 'female' },
  ],
  Summoner: [
    { ach: 'Ritualist', addons: 3, sex: 'male' },
    { ach: 'Alumni', addons: 3, sex: 'female' },
  ],
}
/**
 * Ids the wiki has wrong or lacks, checked against tibia.com's bazaar (the item's name on an auction
 * page, its image, and which ids auctions actually use; the wiki ids never appear):
 * - Reliable Ram: mount 1934 on ~20k auctions (the wiki's 1936 has no image).
 * - Landsailer: mount 1938 (the wiki has no id).
 * - Dragon Slayer: looks 1688/1689 (the wiki's 1288/1289; same sprite).
 * - Lion of War: looks 1652/1653 (the wiki's 1206/1207).
 */
const MOUNT_ID_FIXES: Record<string, string[]> = { 'Reliable Ram': ['1934'], Landsailer: ['1938'] }
const OUTFIT_LOOK_FIXES: Record<string, { male: number; female: number }> = {
  'Dragon Slayer': { male: 1688, female: 1689 },
  'Lion of War': { male: 1652, female: 1653 },
}
/**
 * Store items auctions use under ids the wiki doesn't list (named on tibia.com auction pages). Not
 * tracked either way; listed so `unmatched` in the build output only shows ids nobody has looked at.
 */
const KNOWN_STORE_LOOKS = new Set([1640, 1641, 1642, 1643]) // Veteran Paladin, Void Master
const KNOWN_STORE_MOUNTS = new Set(['1645', '1946']) // Cerberus Champion, Night Hound

/** Outfits where only one of the two addons can be had (the bazaar: thousands of sellers with each
 * Yalaharian addon, none with both). */
const ONE_ADDON_ONLY = new Set(['Yalaharian'])
/** Outfits whose second addon can only be had once the first is (an achievement for the second
 * proves both). Hand-checked on TibiaWiki; add to it only the same way:
 * - Discoverer (Measuring Tibia Quest/Spoiler): outfit at 10 explored areas, addons at 15 and 20.
 * - Insectoid (Insectoid Outfits Quest/Spoiler): outfit at 300 War Exp, addons at 500 and 1000;
 *   War Exp isn't spent, and the remains hand out every part you qualify for. */
const SECOND_ADDON_NEEDS_FIRST = new Set(['Discoverer', 'Insectoid'])
/**
 * Achievement → the quest line it proves finished. Every entry is a chain TibiaWiki states, and the
 * bazaar has no exception (every seller with the achievement has the line finished). The chains:
 * - the quest awards the achievement at its end (its reward lists it);
 * - the achievement means a full outfit, and the wiki's outfit page says the outfit comes from
 *   the quest (`outfit: see [[X Quest]]`): no outfit without the quest, no addons without the outfit;
 * - the achievement means a mount the wiki says is tamed after completing the quest.
 * Found by checking every such chain in the wiki (quests, outfits and mounts with `expand=true`)
 * against the bazaar. Add to it only the same way.
 * - Illuminator: the Illuminator Outfits Quest ("aka Between the Lines Quest") rewards the outfit
 *   with both addons and this achievement. 3,234 of 3,234 sellers.
 * - King's Council: The Order of the Stag Quest's reward lists it. 813 of 813.
 * - You Got Horse Power (Phantasmal Jade): tamed "after completing the Soul War Quest". 1,823 of 1,823.
 * - The Rule of Raccool: full Draccoon Herald, an outfit from the 20 Years a Cook Quest. 511 of 511.
 * - The Rootwalker: full Rootwalker, an outfit from the Podzilla Quest. 13 of 13.
 * - Enlightened, Indeed: full Illuminated Warrior, an outfit from the Make Believe Quest. 6 of 6.
 * Left out:
 * - Chains the bazaar contradicts, even by a few sellers: its quest lines are the quest log's
 *   "completed" flag, which characters can lack after doing the content. Examples:
 *   - Power of Words: 3 of 17,454 sellers without the line.
 *   - A reliable Friend: 1 of 20,223.
 *   - Unleash the Beast (full Revenant, from Soul War): 306 of 1,142.
 * - Achievements a quest awards before its end. Soul Mender is for the Goshnar bosses before the last one.
 */
const QUEST_PROOFS: [achievement: string, questLine: string][] = [
  ['Illuminator', 'Between the Lines'],
  ["King's Council", 'The Order of the Stag'],
  ['You Got Horse Power', 'Soul War'],
  ['The Rule of Raccool', '20 Years a Cook'],
  ['The Rootwalker', 'Podzilla'],
  ['Enlightened, Indeed', 'Make Believe'],
]

/** Outfits every character starts with (the bazaar lists them on every auction). */
const DEFAULT_OUTFIT_TYPES = new Set(['Basic', 'Premium'])

function achievementUnlocks() {
  const byName = new Map(achievementsWiki.filter((a) => a.achievementId).map((a) => [a.name.toLowerCase(), a]))
  const find = (name: string | null | undefined) =>
    name ? byName.get(name.toLowerCase().replace(/\s*\(achievement\)$/, '')) : undefined
  const mountsPer = new Map<string, number>()
  for (const m of mountsWiki) if (m.achievement) mountsPer.set(m.achievement, (mountsPer.get(m.achievement) ?? 0) + 1)

  // Every achievement whose spoiler links an outfit page ("[[Discoverer Outfits]]"), by outfit name:
  // an outfit's wiki entry names one achievement, but others can prove the plain outfit or an addon
  // (Widely Travelled: the basic Discoverer outfit; Measuring the World: its second addon).
  const linking = new Map<string, typeof achievementsWiki>()
  for (const a of achievementsWiki) {
    if (!a.achievementId) continue
    for (const m of (a.spoiler ?? '').matchAll(/\[\[([^\]|]+?) Outfits?(?:\|[^\]]*)?\]\]/g)) {
      const list = linking.get(m[1]!) ?? []
      if (!list.includes(a)) list.push(a)
      linking.set(m[1]!, list)
    }
  }

  const fromWiki = (a: (typeof achievementsWiki)[number] | undefined): OutfitUnlock | null => {
    if (!a) return null
    const spoiler = a.spoiler ?? ''
    if (/\bmale\b/i.test(spoiler)) return null // sex-specific: see EXTRA_OUTFIT_UNLOCKS
    const addons = /second (\[\[[^\]]*\]\] )?addon/i.test(spoiler)
      ? 2
      : /first (\[\[[^\]]*\]\] )?addon/i.test(spoiler)
        ? 1
        : /both (of its )?addons|\bfull\b|\bcomplete \[\[|complet(e|ing) the \[\[[^\]]*Outfits?\]\]/i.test(spoiler)
          ? 3
          : 0
    return { ach: String(a.achievementId), addons }
  }
  const outfitUnlock = (
    name: string,
    achievement: string | null | undefined,
    type: string | null | undefined,
  ): { unlocks?: OutfitUnlock[]; default?: true } => {
    const unlocks: OutfitUnlock[] = []
    for (const a of [find(achievement), ...(linking.get(name) ?? [])]) {
      const u = fromWiki(a)
      if (!u || unlocks.some((x) => x.ach === u.ach)) continue
      // The second addon can only be had with the first: proving it proves both.
      if (u.addons === 2 && SECOND_ADDON_NEEDS_FIRST.has(name)) u.addons = 3
      unlocks.push(u)
    }
    for (const x of EXTRA_OUTFIT_UNLOCKS[name] ?? []) {
      const a = find(x.ach)
      if (!a) throw new Error(`EXTRA_OUTFIT_UNLOCKS: no achievement named ${x.ach}`)
      if (!unlocks.some((u) => u.ach === String(a.achievementId) && u.sex === x.sex))
        unlocks.push({ ach: String(a.achievementId), addons: x.addons, ...(x.sex ? { sex: x.sex } : {}) })
    }
    return {
      ...(unlocks.length ? { unlocks } : {}),
      ...(type && DEFAULT_OUTFIT_TYPES.has(type) ? { default: true as const } : {}),
    }
  }
  const mountUnlock = (name: string | null | undefined): { ach?: string; achOneOf?: string } => {
    const a = find(name)
    if (!a) return {}
    if ((mountsPer.get(name!) ?? 0) > 1 && /\bor\b/i.test(a.spoiler ?? '')) return { achOneOf: String(a.achievementId) }
    return { ach: String(a.achievementId) }
  }
  return { outfitUnlock, mountUnlock }
}
