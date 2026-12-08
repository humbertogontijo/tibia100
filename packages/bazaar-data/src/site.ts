/**
 * Build the web app's static data bundle from auction facts + the TibiaWiki catalog.
 *
 *   <out>/catalog.json       every trackable thing, with readable names and bazaar holder counts
 *   <out>/bazaar/<xx>.json    character name → auction id of its latest snapshot, sharded by name hash
 *   <out>/auctions/<xxx>.json every auction snapshot, sharded by auction id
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
import titlesWiki from '../../../scrapers/tibia-wiki/generated/v1/titles.ts'
import updatesWiki from '../../../scrapers/tibia-wiki/generated/v1/updates.ts'
import gemModsWiki from '../../../scrapers/tibia-wiki/generated/v1/gemMods.ts'
import crystalSpawns from '../../../scrapers/game-ids/generated/spawns.json'
import draptor from '../../../scrapers/game-ids/generated/draptor.json'
import { wikiEvents } from '../../../scrapers/tibia-wiki/src/events.ts'
import {
  SAMPLE_PARTS,
  canBeEchoWarden,
  outfitComplete,
  type CompletionParts,
} from '../../shared/src/completion.ts'
import { creatureDisplayName } from '@tibia100/shared/catalog/creatureSlug'
import type { CreatureStats } from '@tibia100/shared/catalog/wikiCatalogTypes'
import { achievementIdsFromNames, creatureKey, isJunkEntry, normalizeSex, normalizeVocation, questKey } from './canon.ts'
import { canonicalizeCreatureKey } from './creatureResolve.ts'
import { addNotOnWiki, draptorOnly } from './notOnWiki.ts'
import { assignGameIds, charmCatalog, questCatalog, type CharmEntry, type QuestLineEntry, type SubquestEntry } from './gameIds.ts'
import { rowToAuctionFact, type AuctionFact } from './models.ts'
import { REPO_ROOT } from './paths.ts'
import { auctionStartDay, countSince, ECHO_WARDEN_RELEASE, fillVersionsById, versionDates } from './releases.ts'
import { iterAllFactRows } from './store.ts'
import { eventCatalog, type EventEntry } from './events.ts'

/** Name index shards (`bazaar/<xx>.json`): each maps names to auction ids, a few KB. */
export const SHARD_COUNT = 256
/** Snapshot shards (`auctions/<xxx>.json`): about 25 snapshots, ~10 KB gzipped, each. */
export const AUCTION_SHARD_COUNT = 4096

/** FNV-1a over the normalized name; the web app computes the same shard. */
export function nameShard(name: string): string {
  let h = 0x811c9dc5
  for (const ch of normalizeName(name)) {
    h ^= ch.codePointAt(0)!
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return (h % SHARD_COUNT).toString(16).padStart(2, '0')
}

/** Auction-id shard; the web app computes the same. */
export function auctionShard(auctionId: number): string {
  const n = AUCTION_SHARD_COUNT
  return (((auctionId % n) + n) % n).toString(16).padStart(3, '0')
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

/** Places a wiki `location` links to, in order: "[[Tiquanda]] around …, [[Banuta#Deeper|Deeper Banuta]]" →
 * ["Tiquanda", "Banuta"]. Groups creatures that share a hunting area. */
export function wikiPlaces(raw: string | null | undefined, max = 4): string[] | undefined {
  if (!raw) return undefined
  const out: string[] = []
  for (const m of raw.matchAll(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g)) {
    const place = m[1]!.trim()
    if (place && !/^(File|Category|Image):/i.test(place) && !out.includes(place)) out.push(place)
    if (out.length >= max) break
  }
  return out.length ? out : undefined
}

/**
 * A wiki "how to get" field as one line: plain text, without the account type it leads with
 * ("[[Premium Account]], see [[Afflicted Outfits Quest]]." → "See Afflicted Outfits Quest.").
 * Undefined when that's all it says.
 */
export function howText(raw: string | null | undefined): string | undefined {
  const text = wikiText(raw)?.replace(/^(?:Free|Premium) Account\b[\s,.;:]*/i, '')
  return text ? text[0]!.toUpperCase() + text.slice(1) : undefined
}

/** An outfit's "how to get": the outfit's line, and the addons' when they differ. */
function outfitHow(o: { obtain?: string | null; addons_obtain?: string | null }): { how?: string } {
  const outfit = howText(o.obtain)
  const addons = howText(o.addons_obtain)
  const how = addons && addons !== outfit ? (outfit ? `${outfit} Addons: ${addons}` : `Addons: ${addons}`) : outfit
  return how ? { how } : {}
}

/** Matches auction title names to the wiki's: the game spells a few differently
 * ("Beastrider" vs. the wiki's "Beaststrider", "Armourer" vs. "Armorer"). */
export function titleLookupKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/beastrider/g, 'beaststrider')
    .replace(/armourer/g, 'armorer')
    .replace(/[^a-z0-9]/g, '')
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
 *
 * `since` / `pop`: entries released after the sample began (see `releases.ts`). `since` is the
 * release day and `pop` the auctions listed on or after it, the base of the entry's share
 * instead of the metric's `population` (its `addons` counts and creature `steps` too).
 */
/** `gid`: the game's id, `did`: Tibia Draptor's (see `gameIds.ts`). */
type Base = {
  key: string
  name: string
  holders: number | null
  since?: string
  pop?: number
  gid?: number
  did?: number
  /**
   * A free account can get it: Tibia Draptor's flag for achievements, creatures, bosses and mounts,
   * TibiaWiki's for outfits and quests. Titles have no source, so none is flagged (see `freeParts`).
   */
  free?: true
  /** How to get it, in a line of plain text (mounts and outfits; the others have `spoiler`, `loc`…). */
  how?: string
}

export type SiteCatalog = {
  version: string
  /** The latest named updates and what each added (see `UpdateDigest`). */
  updates: UpdateDigest[]
  generatedAt: string
  window: { from: string | null; to: string | null }
  characters: number
  /** Auction table for "who had it" lists: `holders/auctions/0..chunks-1.json`. */
  auctions: { total: number; chunk: number; chunks: number }
  population: Record<Metric, number>
  /** Count of owned entries at percentiles 0..100 among bazaar characters, per metric. */
  distribution: Record<Metric, number[]>
  /** Achievement points (sum over earned achievements) at percentiles 0..100. */
  pointsDistribution: number[]
  /**
   * What each category counts (`SAMPLE_PARTS` order, see `packages/shared/src/completion.ts`) for
   * every auction that kept all detail sections (bestiary and bosstiary steps, titles, animus
   * masteries): finished entries, as the score counts them. Echo Wardens have no column
   * yet (see `SAMPLE_PARTS`). The site scores these over the categories a visitor
   * counts to place a character among them. At most {@link COUNT_SAMPLE_MAX} rows, spread evenly
   * over the eligible auctions (oldest to newest): the whole set was most of the catalog's bytes,
   * and this many rows place a character within about half a percentile.
   */
  countSample: number[][]
  /** Eligible auctions `countSample` was drawn from. */
  countSampleOf: number
  /** Character titles. `holders` / `titlePopulation`: auctions that list their titles (`since` /
   * `pop` as for other entries, for titles released after the sample began). */
  title: (Base & {
    female?: string
    permanent: boolean
    description?: string
    notes?: string
  })[]
  titlePopulation: number
  /** Auctions that recorded bestiary details, the base of each bestiary entry's `animus` count. */
  animusPopulation: number
  /** Auctions listed since Echo Wardens came out ({@link ECHO_WARDEN_RELEASE}) whose bestiary has
   * the Echo Warden column: the base of each bestiary entry's `echo` count. */
  echoPopulation: number
  /** First day Echo Wardens count from. */
  echoSince: string
  worlds: string[]
  achievement: (Base & {
    grade: number | null
    points: number | null
    secret: boolean
    category: string
    description?: string
    spoiler?: string
  })[]
  /** Bestiary and bosstiary count a creature only once its progress is complete (see
   * `STEP_MAX`); `holders` and `population` come from auctions that recorded each creature's
   * step. `steps[s]`: characters at exactly step `s` (bestiary 0-4, 4 = completed; bosstiary 0-3:
   * killed, Prowess, Expertise, Mastery). Pictures come from look atlases (`outfits/creatures.json`),
   * not tibia.com library GIFs. */
  /** `rare`: TibiaWiki "Very Rare" occurrence (double charm points, 5 kills). `loc`: places it lives. */
  /** `animus`: characters with the creature's Animus Mastery (out of `animusPopulation`, or `animusPop`
   * for creatures released after the sample began: the auctions with details captured since). */
  /** `echo`: characters who killed the creature's Echo Warden (out of `echoPopulation`, or `echoPop`
   * for creatures released later). */
  /** `race`: the game's creature id; the Cyclopedia lists a class by it. */
  bestiary: (Base & {
    race?: number
    class: string | null
    difficulty: string | null
    animus?: number
    animusPop?: number
    echo?: number
    echoPop?: number
    rare?: true
    /** Rare or Very Rare: never spawns as an Echo Warden (see `canBeEchoWarden`). */
    noEcho?: true
    /** Hit points and experience (TibiaWiki), for sorting hunts. The rest is in `creatures.json`. */
    hp?: number
    exp?: number
    loc?: string[]
    steps: number[]
    /** Wiki page title when `name` drops a parenthetical the game does not show. */
    wiki?: string
  })[]
  bosstiary: (Base & {
    race?: number
    class: string | null
    loc?: string[]
    steps: number[]
    /** Wiki page title when `name` drops a parenthetical the game does not show. */
    wiki?: string
  })[]
  /** `ach`: achievements that prove the quest line is finished (any one of them). */
  quest: (Base & { premium: boolean | null; level: string | null; wiki?: string; ach?: string[]; loc?: string[]; log?: true })[]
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
  /** Outfits and mounts sold in the store: tracked as extras, no rarity (the bazaar doesn't list
   * them, and anyone can buy them). */
  storeOutfit: { key: string; name: string; male: number | null; female: number | null; gid?: number; did?: number; free?: true; how?: string }[]
  storeMount: { key: string; name: string; ids: string[]; gid?: number; did?: number; free?: true; how?: string }[]
  /** Every quest line (quest log entry), tracked or not, with the quests inside it (extras). */
  questLine: QuestLineEntry[]
  /** Quests, each inside a quest line (Draptor's list; extras: not scored). */
  subquest: SubquestEntry[]
  /** Charms (extras: no rarity). */
  charm: CharmEntry[]
  /** Fragment Workshop gem mods (TibiaWiki): bonus at grades I–IV; `voc` `Mage` is druids and sorcerers. */
  gemMod: GemModEntry[]
  /** Yearly events with their dates and what the wiki ties to them (see `events.ts`). */
  event: EventEntry[]
}

/** Compact snapshot of one auctioned character (see `encodeBits`). */
export type BazaarSnapshot = {
  /** Char Bazaar auction id. */
  i: number
  n: string
  w: string
  v: string
  l: number
  s: 'm' | 'f'
  /** Auction start date (YYYY-MM-DD); falls back to end when start was not captured. */
  d: string
  a?: string
  b?: string
  x?: string
  q?: string
  m?: string
  /** One char per outfit index: `.` not owned, `0`–`3` addons. Trailing `.` trimmed. */
  o?: string
  /** Bestiary / bosstiary steps, one char per index like `o` (`.` none, else the step). Only for
   * auctions that recorded steps; `b` / `x` still list the creatures with any progress. */
  bs?: string
  xs?: string
  /** Titles and Animus Masteries (bitsets over `title` / `bestiary`); only auctions with details. */
  t?: string
  am?: string
  /** Echo Wardens killed (bitset over `bestiary`); only auctions whose page has the column. */
  ew?: string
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
export const COUNT_SAMPLE_MAX = 10_000

/** At most `max` rows, evenly spaced (deterministic, so an unchanged input builds the same file). */
export function evenSample<T>(rows: T[], max: number): T[] {
  if (rows.length <= max) return rows
  return Array.from({ length: max }, (_, i) => rows[Math.floor((i * rows.length) / max)]!)
}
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

/** Named updates kept in the digest, newest first. */
const UPDATE_DIGEST_SIZE = 8
type DigestMetric = Metric | 'title'
/** What a named update added (with the patches after it), by catalog key per list. */
export type UpdateDigest = { name: string; version: string; date: string; keys: Partial<Record<DigestMetric, string[]>> }

export type GemModEntry = { key: string; name: string; kind: 'basic' | 'supreme'; voc: string; grades: string[] }

/**
 * `creatures.json`: each bestiary and bosstiary creature's combat numbers and loot (TibiaWiki), by
 * catalog key, for creature details and filters. Kept out of `catalog.json`, which every page loads.
 */
export type CreaturesFile = Record<string, CreatureStats>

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
export type SpawnsFile = { source: string; cell: number; spawns: Record<string, number[][]> }

function spawnsFile(): SpawnsFile {
  const known = new Set([...bestiaryWiki, ...bosstiaryWiki].map((c) => creatureKey(c.name)))
  const spawns: SpawnsFile['spawns'] = {}
  for (const [name, squares] of Object.entries(crystalSpawns.spawns)) {
    const key = creatureKey(name)
    if (known.has(key)) spawns[key] = [...(spawns[key] ?? []), ...squares]
  }
  return { source: crystalSpawns.source, cell: crystalSpawns.cell, spawns }
}

/** Draptor's event ties (by Draptor id, see `scrapers/game-ids`) as catalog keys, via each entry's `did`. */
function draptorEventKeys(lists: { achievement: readonly Base[]; bestiary: readonly Base[] }) {
  const byDid = (entries: readonly Base[]) => new Map(entries.filter((e) => e.did != null).map((e) => [e.did!, e.key]))
  const ach = byDid(lists.achievement)
  const best = byDid(lists.bestiary)
  const keys = (ids: readonly number[] | undefined, map: Map<number, string>) =>
    (ids ?? []).map((id) => map.get(id)).filter((k): k is string => k != null)
  const events = (draptor as { events?: Record<string, { achievements?: number[]; bestiary?: number[] }> }).events ?? {}
  return Object.fromEntries(
    Object.entries(events).map(([name, ids]) => [name, { achievement: keys(ids.achievements, ach), bestiary: keys(ids.bestiary, best) }]),
  )
}

export function buildSiteData(options: { outDir?: string } = {}) {
  const outDir = options.outDir ?? join(REPO_ROOT, 'apps', 'web', 'public', 'data')

  // ---- catalog skeleton from the wiki -------------------------------------------------------
  const { outfitUnlock, mountUnlock } = achievementUnlocks()
  // Each entry's game version (see `releases.ts`): the wiki's, else its id neighbour's. Entries whose
  // wiki row has no `implemented` are listed in the build output (`noImplemented`).
  const wikiVersion = new Map<Base, string | null>()
  const noImplemented = new Set<Base>()
  const tag = <T extends Base>(entry: T, version: string | null | undefined, implemented: string | null | undefined): T => {
    wikiVersion.set(entry, version ?? null)
    if (!implemented?.trim()) noImplemented.add(entry)
    return entry
  }
  const versionsById = <W extends { implemented?: string | null }>(rows: readonly W[], id: (w: W) => unknown) => {
    const filled = fillVersionsById(rows.map((w) => ({ id: Number(id(w)) || null, version: w.implemented })))
    return new Map(rows.map((w, i) => [w, filled[i]]))
  }
  const achievementVersion = versionsById(achievementsWiki, (a) => a.achievementId)
  const bestiaryVersion = versionsById(bestiaryWiki, (b) => b.raceId)
  const bosstiaryVersion = versionsById(bosstiaryWiki, (b) => b.raceId)
  const outfitVersion = versionsById(outfitsWiki, (o) => o.male_id)
  const mountVersion = versionsById(mountsWiki, (m) => m.mount_id)
  const achievement: SiteCatalog['achievement'] = achievementsWiki
    .filter((a) => a.achievementId)
    .map((a) => tag({
      key: String(a.achievementId),
      name: a.name,
      holders: 0,
      grade: a.grade ?? null,
      points: ACHIEVEMENT_POINT_FIXES[a.name] ?? a.points ?? null,
      secret: Boolean(a.secret),
      category: a.category ?? 'misc',
      description: wikiText(a.description),
      spoiler: wikiText(a.spoiler),
    }, achievementVersion.get(a), a.implemented))
  const placesOf = (raw: string | null | undefined) => {
    const loc = wikiPlaces(raw)
    return loc ? { loc } : {}
  }
  const title: SiteCatalog['title'] = titlesWiki.map((t) => ({
    key: t.slug,
    name: t.name,
    holders: 0,
    ...(t.female ? { female: t.female } : {}),
    permanent: t.permanent,
    ...(t.description ? { description: t.description } : {}),
    ...(t.notes ? { notes: t.notes } : {}),
  }))
  const creatureEntry = <T extends { name: string; key: string }>(wikiName: string, entry: T): T & { wiki?: string } => {
    const name = creatureDisplayName(wikiName)
    return name === wikiName ? entry : { ...entry, name, wiki: wikiName }
  }
  const bestiary: SiteCatalog['bestiary'] = bestiaryWiki.map((b) => tag(creatureEntry(b.name, {
    key: creatureKey(b.name),
    name: b.name,
    holders: 0,
    ...(b.raceId ? { race: b.raceId } : {}),
    class: b.bestiaryClass ?? null,
    difficulty: b.bestiaryLevel ?? null,
    ...(b.occurrence === 'Very Rare' ? { rare: true as const } : {}),
    ...(canBeEchoWarden(b.occurrence) ? {} : { noEcho: true as const }),
    ...(b.hp != null ? { hp: b.hp } : {}),
    ...(b.exp != null ? { exp: b.exp } : {}),
    ...placesOf(b.location),
    steps: new Array(STEP_MAX.bestiary + 1).fill(0),
  }), bestiaryVersion.get(b), b.implemented))
  const bosstiary: SiteCatalog['bosstiary'] = bosstiaryWiki.map((b) => tag(creatureEntry(b.name, {
    key: creatureKey(b.name),
    name: b.name,
    holders: 0,
    ...(b.raceId ? { race: b.raceId } : {}),
    class: b.bosstiaryClass ?? null,
    ...placesOf(b.location),
    steps: new Array(STEP_MAX.bosstiary + 1).fill(0),
  }), bosstiaryVersion.get(b), b.implemented))
  // Store (purchasable) outfits and mounts aren't tracked: anyone can buy them, so their rarity
  // says nothing about the character.
  // (Bought with something earned in game, like Lion of War's Tibiadrome points, still counts.)
  const outfit: SiteCatalog['outfit'] = outfitsWiki
    .filter((o) => (o.male_id || o.female_id) && (o.bought !== true || o.store === false))
    .map((o) => tag({
      key: questKey(o.name),
      name: o.name,
      holders: 0,
      male: OUTFIT_LOOK_FIXES[o.name]?.male ?? (o.male_id ? Number(o.male_id) : null),
      female: OUTFIT_LOOK_FIXES[o.name]?.female ?? (o.female_id ? Number(o.female_id) : null),
      type: o.primarytype ?? null,
      ...(o.premium === false ? { free: true as const } : {}),
      ...outfitHow(o),
      addons: [0, 0, 0],
      ...outfitUnlock(o.name, o.achievement, o.primarytype),
      ...(o.has_addons === false ? { addonRule: 'none' as const } : ONE_ADDON_ONLY.has(o.name) ? { addonRule: 'one' as const } : {}),
    }, outfitVersion.get(o), o.implemented))
  const mount: SiteCatalog['mount'] = mountsWiki
    .filter((m) => (m.mount_client_ids?.length || m.mount_id || MOUNT_ID_FIXES[m.name]) && m.bought !== true)
    .map((m) => tag({
      key: String(m.mount_id ?? m.mount_client_ids[0] ?? MOUNT_ID_FIXES[m.name]![0]),
      name: m.name,
      holders: 0,
      // Corrected ids first: the sprite uses ids[0]. The key stays the wiki id (saved characters use it).
      ids: [...new Set([...(MOUNT_ID_FIXES[m.name] ?? []), ...(m.mount_client_ids ?? []), ...(m.mount_id ? [m.mount_id] : [])])],
      ...(howText(m.obtain) ? { how: howText(m.obtain) } : {}),
      ...mountUnlock(m.achievement ?? MOUNT_ACHIEVEMENT_FIXES[m.name]),
    }, mountVersion.get(m), m.implemented))

  const storeOutfit: SiteCatalog['storeOutfit'] = outfitsWiki
    .filter((o) => (o.male_id || o.female_id) && o.bought === true && o.store !== false)
    .map((o) => ({
      key: questKey(o.name),
      name: o.name,
      male: OUTFIT_LOOK_FIXES[o.name]?.male ?? (o.male_id ? Number(o.male_id) : null),
      female: OUTFIT_LOOK_FIXES[o.name]?.female ?? (o.female_id ? Number(o.female_id) : null),
      ...outfitHow(o),
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
  const storeMount: SiteCatalog['storeMount'] = mountsWiki
    .filter((m) => (m.mount_client_ids?.length || m.mount_id) && m.bought === true)
    .map((m) => ({
      key: String(m.mount_id ?? m.mount_client_ids[0]),
      name: m.name,
      ids: [...new Set([...(m.mount_client_ids ?? []), ...(m.mount_id ? [m.mount_id] : [])])],
      ...(howText(m.obtain) ? { how: howText(m.obtain) } : {}),
    }))
    .sort((a, b) => a.name.localeCompare(b.name))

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
  reportUnknownAchievements(facts)
  const seenAuctions = new Set<number>()
  const uniqueFacts = facts
    .filter((f) =>
      seenAuctions.has(f.auction_id) ? false : (seenAuctions.add(f.auction_id), true),
    )
    .sort((a, b) => {
      const da = auctionStartDay(a)
      const db = auctionStartDay(b)
      return da < db ? -1 : da > db ? 1 : 0
    })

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
      return tag({
        key,
        name: wiki
          ? keepQuestSuffix.has(key)
            ? wiki.name
            : wiki.name.replace(/ Quest$/, '')
          : titleCaseQuest(key),
        holders: 0,
        premium: wiki?.premium ?? null,
        ...(wiki?.premium === false ? { free: true as const } : {}),
        level: wiki?.lvl != null ? String(wiki.lvl) : null,
        ...(wiki ? { wiki: wiki.name } : {}),
        ...placesOf(wiki?.location),
      }, wiki?.implemented, wiki?.implemented)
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
  // The same, per auction start day (see `auctionStartDay`).
  const populationByDay = Object.fromEntries(METRICS.map((m) => [m, new Map<string, number>()])) as Record<
    Metric,
    Map<string, number>
  >
  let day = ''
  const counted = (metric: Metric) => {
    population[metric] += 1
    populationByDay[metric].set(day, (populationByDay[metric].get(day) ?? 0) + 1)
  }
  const counts = Object.fromEntries(METRICS.map((m) => [m, [] as number[]])) as Record<
    Metric,
    number[]
  >
  const pointCounts: number[] = []
  const titleIdx = new Map<string, number>()
  title.forEach((t, i) => {
    titleIdx.set(titleLookupKey(t.name), i)
    if (t.female) titleIdx.set(titleLookupKey(t.female), i)
  })
  let titlePopulation = 0
  let animusPopulation = 0
  const titlePopulationByDay = new Map<string, number>()
  const animusPopulationByDay = new Map<string, number>()
  const animusCount = new Array<number>(bestiary.length).fill(0)
  let echoPopulation = 0
  const echoPopulationByDay = new Map<string, number>()
  const echoCount = new Array<number>(bestiary.length).fill(0)
  /** Earliest listing day of an auction with an Echo Warden killed: where the data starts to show. */
  let echoFirstKill: { day: string; auction: number } | null = null
  const unmatchedTitles = new Map<string, number>()
  const countSample: number[][] = []
  const worlds = new Set<string>()
  let minEnd: string | null = null
  let maxEnd: string | null = null
  const latestByName = new Map<string, BazaarSnapshot>()
  const byAuctionId = new Map<number, BazaarSnapshot>()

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
    const unknown = new Set(f.unknown_metrics ?? [])
    day = auctionStartDay(f)
    if (!minEnd || day < minEnd) minEnd = day
    if (!maxEnd || day > maxEnd) maxEnd = day
    row -= 1
    auctionRows[row] = [
      f.auction_id,
      f.character_name,
      f.level,
      normalizeVocation(f.vocation),
      f.world,
      day,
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
      bestiary: indicesOf(
        f.bestiary_slugs.map((k) => canonicalizeCreatureKey('bestiary', k)),
        bestiaryIdx,
      ),
      bosstiary: indicesOf(
        f.bosstiary_slugs.map((k) => canonicalizeCreatureKey('bosstiary', k)),
        bosstiaryIdx,
      ),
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
      ['quest', quest, sets.quest],
      ['mount', mount, sets.mount],
    ]
    // Bestiary / bosstiary: only auctions that recorded each creature's step count, and a creature
    // counts once complete. Index → step, or null when the auction has no steps.
    const steps = { bestiary: null as Map<number, number> | null, bosstiary: null as Map<number, number> | null }
    for (const [metric, list, idx] of [
      ['bestiary', bestiary, bestiaryIdx],
      ['bosstiary', bosstiary, bosstiaryIdx],
    ] as const) {
      const recorded = f.details?.[metric]
      if (unknown.has(metric) || !recorded) continue
      const byIndex = new Map<number, number>()
      for (const [key, [step]] of Object.entries(recorded)) {
        const i = idx.get(canonicalizeCreatureKey(metric, key))
        if (i == null || !Number.isInteger(step)) continue
        byIndex.set(i, Math.max(0, Math.min(STEP_MAX[metric], step)))
      }
      steps[metric] = byIndex
      counted(metric)
      let complete = 0
      for (const [i, step] of byIndex) {
        const e = list[i]!
        e.steps[step]! += 1
        if (step === STEP_MAX[metric]) {
          complete++
          e.holders! += 1
          remember(metric, i)
        }
      }
      counts[metric].push(complete)
    }
    // Titles and Animus Masteries: only auctions that kept the detail sections list them.
    let titleSet: Set<number> | null = null
    if (f.details?.titles) {
      titleSet = new Set()
      titlePopulation += 1
      titlePopulationByDay.set(day, (titlePopulationByDay.get(day) ?? 0) + 1)
      for (const name of f.details.titles) {
        const i = titleIdx.get(titleLookupKey(name))
        if (i == null) unmatchedTitles.set(name, (unmatchedTitles.get(name) ?? 0) + 1)
        else titleSet.add(i)
      }
      for (const i of titleSet) title[i]!.holders! += 1
    }
    let animusSet: Set<number> | null = null
    if (f.details?.bestiary && !unknown.has('bestiary')) {
      animusSet = new Set()
      animusPopulation += 1
      animusPopulationByDay.set(day, (animusPopulationByDay.get(day) ?? 0) + 1)
      for (const [key, row] of Object.entries(f.details.bestiary)) {
        const i = bestiaryIdx.get(canonicalizeCreatureKey('bestiary', key))
        if (i != null && row[2]) animusSet.add(i)
      }
      for (const i of animusSet) animusCount[i]! += 1
    }
    // Echo Wardens: the page's fourth bestiary column, when it has one.
    let echoSet: Set<number> | null = null
    const bestiaryRows = f.details?.bestiary && !unknown.has('bestiary') ? Object.entries(f.details.bestiary) : []
    if (bestiaryRows.some(([, row]) => row.length > 3)) {
      echoSet = new Set()
      for (const [key, row] of bestiaryRows) {
        const i = bestiaryIdx.get(canonicalizeCreatureKey('bestiary', key))
        if (i != null && row[3]) echoSet.add(i)
      }
      if (echoSet.size && (!echoFirstKill || day < echoFirstKill.day)) echoFirstKill = { day, auction: f.auction_id }
      if (day >= ECHO_WARDEN_RELEASE) {
        echoPopulation += 1
        echoPopulationByDay.set(day, (echoPopulationByDay.get(day) ?? 0) + 1)
        for (const i of echoSet) echoCount[i]! += 1
      }
    }

    if (!unknown.has('achievement')) {
      let pts = 0
      for (const i of sets.achievement) pts += achievement[i]!.points ?? 0
      pointCounts.push(pts)
      if (steps.bestiary && steps.bosstiary && titleSet && animusSet && !unknown.has('quest') && !unknown.has('outfit') && !unknown.has('mount')) {
        // Counts, as the score counts them (see `CompletionParts`).
        const p: CompletionParts = {
          achievements: sets.achievement.size,
          charm: 0,
          boss: 0,
          animus: animusSet.size,
          echo: 0,
          outfits: 0,
          mounts: sets.mount.size,
          quests: sets.quest.size,
          titles: titleSet.size,
        }
        for (const step of steps.bestiary.values()) if (step === STEP_MAX.bestiary) p.charm++
        for (const step of steps.bosstiary.values()) if (step === STEP_MAX.bosstiary) p.boss++
        outfit.forEach((o, i) => {
          if (outfitComplete(outfitAddons.get(i) ?? null, o.addonRule, o.default)) p.outfits++
        })
        countSample.push(SAMPLE_PARTS.map((k) => p[k]))
      }
    }
    for (const [metric, list, set] of lists) {
      if (unknown.has(metric)) continue
      counted(metric)
      counts[metric].push(set.size)
      for (const i of set) {
        list[i]!.holders! += 1
        remember(metric, i)
      }
    }
    if (!unknown.has('outfit')) {
      counted('outfit')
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

    let o = ''
    for (let i = 0; i < outfit.length; i++) {
      const a = outfitAddons.get(i)
      o += a == null ? '.' : String(a)
    }
    o = o.replace(/\.+$/, '')
    const snap: BazaarSnapshot = {
      i: f.auction_id,
      n: f.character_name,
      w: f.world,
      v: normalizeVocation(f.vocation),
      l: f.level,
      s: normalizeSex(f.sex) === 'female' ? 'f' : 'm',
      d: day,
      a: encodeBits(sets.achievement, achievement.length),
      b: encodeBits(sets.bestiary, bestiary.length),
      x: encodeBits(sets.bosstiary, bosstiary.length),
      bs: stepString(steps.bestiary, bestiary.length),
      xs: stepString(steps.bosstiary, bosstiary.length),
      t: titleSet ? encodeBits(titleSet, title.length) : undefined,
      am: animusSet ? encodeBits(animusSet, bestiary.length) : undefined,
      ew: echoSet ? encodeBits(echoSet, bestiary.length) : undefined,
      q: encodeBits(sets.quest, quest.length),
      m: encodeBits(sets.mount, mount.length),
      o: o || undefined,
      u: unknown.size ? ([...unknown].filter((m) => METRICS.includes(m as Metric)) as Metric[]) : undefined,
    }
    byAuctionId.set(f.auction_id, snap)
    const nameKey = normalizeName(f.character_name)
    const prev = latestByName.get(nameKey)
    if (!prev || prev.d < day) latestByName.set(nameKey, snap)
  }

  // Zero holders among tens of thousands of characters almost always means "not captured"
  // (store items the old scrapers skipped, entries newer or renamed vs. the wiki), not "nobody".
  for (const list of [achievement, bestiary, bosstiary, quest, outfit, mount] as Base[][]) {
    for (const e of list) if (e.holders === 0) e.holders = null
  }
  // Entries released after the sample began: their share counts only the characters captured
  // since (see `releases.ts`).
  const dayOf = versionDates(updatesWiki)
  const undatedVersions = new Map<string, number>()
  const releasedOn = (version: string | null | undefined) => {
    const released = dayOf(version)
    if (version && !released) undatedVersions.set(version, (undatedVersions.get(version) ?? 0) + 1)
    return released
  }
  /** Characters captured since a release, or null when the release predates the sample. */
  const capturedSince = (perDay: Map<string, number>) => {
    const count = countSince(perDay)
    const firstDay = [...perDay.keys()].sort()[0]
    return (released: string | null) => {
      if (!released || !firstDay || released <= firstDay) return null
      return count(released) || null
    }
  }
  const lists = { achievement, bestiary, bosstiary, quest, outfit, mount } as Record<Metric, Base[]>
  const bestiaryReleased: (string | null)[] = []
  for (const metric of METRICS) {
    const since = capturedSince(populationByDay[metric])
    lists[metric].forEach((e, i) => {
      const released = releasedOn(wikiVersion.get(e))
      if (metric === 'bestiary') bestiaryReleased[i] = released
      const pop = since(released)
      if (pop) Object.assign(e, { since: released, pop })
    })
  }
  // Titles the same way, by the update their wiki row names; Animus Masteries by their creature's release.
  const titleSince = capturedSince(titlePopulationByDay)
  title.forEach((t, i) => {
    const released = releasedOn(titlesWiki[i]!.implemented)
    const pop = titleSince(released)
    if (pop) Object.assign(t, { since: released, pop })
  })
  const animusSince = capturedSince(animusPopulationByDay)
  bestiary.forEach((e, i) => {
    const pop = animusSince(bestiaryReleased[i] ?? null)
    if (pop) e.animusPop = pop
  })
  const echoSince = capturedSince(echoPopulationByDay)
  bestiary.forEach((e, i) => {
    const pop = echoSince(bestiaryReleased[i] ?? null)
    if (pop) e.echoPop = pop
  })

  // Titles and animus come from auctions that kept every section, where the list is complete, so
  // zero there does mean nobody (unless no auction had the section at all).
  if (!titlePopulation) for (const t of title) t.holders = null
  if (animusPopulation) bestiary.forEach((e, i) => (e.animus = animusCount[i]!))
  if (echoPopulation) bestiary.forEach((e, i) => (e.echo = echoCount[i]!))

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

  // What each recent update added: entries grouped under the named update (Winter Update 2026) that
  // their release falls in, patches after it included.
  const named = updatesWiki.filter(
    (u): u is typeof u & { name: string } => Boolean(u.date) && !!(u as { name?: string }).name && !/^patch\b/i.test((u as { name: string }).name),
  )
  const updateOf = (day: string | null) => {
    if (!day) return null
    let hit: (typeof named)[number] | null = null
    for (const u of named) if (u.date <= day && (!hit || u.date > hit.date)) hit = u
    return hit
  }
  const digest = new Map<string, UpdateDigest>()
  const addTo = (day: string | null, metric: DigestMetric, key: string) => {
    const u = updateOf(day)
    if (!u) return
    let d = digest.get(u.name)
    if (!d) digest.set(u.name, (d = { name: u.name, version: u.version, date: u.date, keys: {} }))
    ;(d.keys[metric] ??= []).push(key)
  }
  for (const metric of METRICS) for (const e of lists[metric]) addTo(releasedOn(wikiVersion.get(e)), metric, e.key)
  title.forEach((t, i) => addTo(releasedOn(titlesWiki[i]!.implemented), 'title', t.key))
  const updates = [...digest.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, UPDATE_DIGEST_SIZE)

  // Before the ids, so they get their Draptor id (and free flag) like the rest.
  addNotOnWiki({ outfit, mount, title, storeOutfit, storeMount })
  const noDraptorId = assignGameIds({ achievement, bestiary, bosstiary, quest, outfit, mount, title, storeOutfit, storeMount })
  for (const [section, names] of Object.entries(draptorOnly({ outfit, mount, title, storeOutfit, storeMount })))
    console.log(`on Draptor, not in the catalog: ${names.length} ${section}: ${names.slice(0, 12).join(', ')}`)
  for (const [section, names] of Object.entries(noDraptorId))
    if (names?.length) console.log(`no Draptor id for ${names.length} ${section}: ${names.slice(0, 12).join(', ')}`)
  const { questLine, subquest } = questCatalog(quest)
  // Only keys the catalog lists (a creature dropped as junk can't be shown as an event's).
  const keep = <T extends { key: string }>(entries: readonly T[]) => {
    const keys = new Set(entries.map((e) => e.key))
    return (key: string) => keys.has(key)
  }
  const inCatalog = { achievement: keep(achievement), bestiary: keep(bestiary), bosstiary: keep(bosstiary) }
  const event = eventCatalog(wikiEvents(), {
    achievement: achievementsWiki
      .filter((a) => a.achievementId)
      .map((a) => ({ key: String(a.achievementId), text: [a.relatedpages, a.spoiler] }))
      .filter((a) => inCatalog.achievement(a.key)),
    bestiary: bestiaryWiki.map((b) => ({ key: creatureKey(b.name), text: [b.location] })).filter((b) => inCatalog.bestiary(b.key)),
    bosstiary: bosstiaryWiki.map((b) => ({ key: creatureKey(b.name), text: [b.location] })).filter((b) => inCatalog.bosstiary(b.key)),
  }, draptorEventKeys({ achievement, bestiary }))
  for (const e of event.filter((e) => !e.windows.length)) console.log(`event without fixed dates on TibiaWiki: ${e.name} (${e.time})`)

  const catalog: SiteCatalog = {
    version,
    updates,
    generatedAt: new Date().toISOString(),
    window: { from: minEnd, to: maxEnd },
    characters: uniqueFacts.length,
    auctions: { total, chunk: AUCTION_CHUNK, chunks: Math.ceil(total / AUCTION_CHUNK) },
    population,
    distribution: Object.fromEntries(METRICS.map((m) => [m, quantiles(counts[m])])) as Record<
      Metric,
      number[]
    >,
    pointsDistribution: quantiles(pointCounts),
    countSample: evenSample(countSample, COUNT_SAMPLE_MAX),
    countSampleOf: countSample.length,
    title,
    titlePopulation,
    animusPopulation,
    echoPopulation,
    echoSince: ECHO_WARDEN_RELEASE,
    worlds: [...worlds].sort(),
    achievement,
    bestiary,
    bosstiary,
    quest,
    outfit,
    mount,
    storeOutfit,
    storeMount,
    questLine,
    subquest,
    charm: charmCatalog(),
    gemMod: gemModsWiki.map((m) => ({ key: m.slug, name: m.name, kind: m.kind as GemModEntry['kind'], voc: m.vocation, grades: m.grades })),
    event,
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
  // Names point at the auction's snapshot rather than repeating it: the snapshot already lives in
  // `auctions/`, and the name shards stay a few KB.
  const shards = new Map<string, Record<string, number>>()
  for (const [nameKey, snap] of latestByName) {
    const shard = nameShard(nameKey)
    const bucket = shards.get(shard) ?? {}
    bucket[nameKey] = snap.i
    shards.set(shard, bucket)
  }
  const auctionDir = join(stage, 'auctions')
  mkdirSync(auctionDir, { recursive: true })
  const auctionShards = new Map<string, Record<string, BazaarSnapshot>>()
  for (const [id, snap] of byAuctionId) {
    const shard = auctionShard(id)
    const bucket = auctionShards.get(shard) ?? {}
    bucket[String(id)] = snap
    auctionShards.set(shard, bucket)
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
  let auctionBytes = 0
  for (let i = 0; i < AUCTION_SHARD_COUNT; i++) {
    const id = i.toString(16).padStart(3, '0')
    const body = JSON.stringify({ version, auctions: auctionShards.get(id) ?? {} })
    auctionBytes += body.length
    writeFileSync(join(auctionDir, `${id}.json`), body)
  }
  writeFileSync(join(stage, 'catalog.json'), JSON.stringify(catalog))
  writeFileSync(join(stage, 'creatures.json'), JSON.stringify(creatureStatsFile()))
  writeFileSync(join(stage, 'spawns.json'), JSON.stringify(spawnsFile()))

  // Swap in: folders first, the catalog (which names the version the shards carry) last.
  for (const dir of ['bazaar', 'auctions', 'holders']) {
    const live = join(outDir, dir)
    const old = join(stage, `${dir}.old`)
    if (existsSync(live)) renameSync(live, old)
    renameSync(join(stage, dir), live)
  }
  renameSync(join(stage, 'creatures.json'), join(outDir, 'creatures.json'))
  renameSync(join(stage, 'spawns.json'), join(outDir, 'spawns.json'))
  renameSync(join(stage, 'catalog.json'), join(outDir, 'catalog.json'))
  rmSync(stage, { recursive: true, force: true })

  return {
    outDir,
    version,
    characters: uniqueFacts.length,
    names: latestByName.size,
    auctions: byAuctionId.size,
    auctionKB: Math.round(auctionBytes / 1024),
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
    /** Entries counted among the characters captured since their release, per metric. */
    released: {
      ...Object.fromEntries(METRICS.map((m) => [m, lists[m].filter((e) => e.pop != null).length])),
      title: title.filter((t) => t.pop != null).length,
      animus: bestiary.filter((e) => e.animusPop != null).length,
      echo: bestiary.filter((e) => e.echoPop != null).length,
    },
    /** Auctions listed since {@link ECHO_WARDEN_RELEASE} with the Echo Warden column, and the
     * earliest auction (any listing day) showing a kill. */
    echoPopulation,
    echoFirstKill,
    /** Wiki versions the update pages don't list (→ how many entries): those entries count every
     * character. Run `bun run wiki:build`, or check the version on the wiki. */
    undatedVersions: Object.fromEntries([...undatedVersions].sort((a, b) => b[1] - a[1]).slice(0, 15)),
    /** Tracked entries whose wiki row has no `implemented` (quest lines: none, or no wiki page), per
     * category. They are dated by their id neighbour where they have an id, else count every character:
     * add the version on TibiaWiki. */
    noImplemented: Object.fromEntries(
      [...Object.entries(lists), ['title', title] as const]
        .map(([m, list]) => [m, (list as Base[]).filter((e, i) => (m === 'title' ? !titlesWiki[i]?.implemented : noImplemented.has(e))).map((e) => e.name)] as const)
        .filter(([, names]) => names.length),
    ),
    /** Ids seen on auctions → how many, for ids no wiki entry has (check them on an auction page). */
    unmatched: {
      outfitLooks: Object.fromEntries([...unmatchedLooks].sort((a, b) => b[1] - a[1]).slice(0, 15)),
      mountIds: Object.fromEntries([...unmatchedMounts].sort((a, b) => b[1] - a[1]).slice(0, 15)),
      titles: Object.fromEntries([...unmatchedTitles].sort((a, b) => b[1] - a[1]).slice(0, 15)),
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
/**
 * Mount → the achievement that proves it, where the wiki's mount page doesn't name one. Checked the
 * same way against the bazaar: every seller with the achievement has the mount.
 * - Landsailer: "Sail Away!" (its spoiler: "Obtaining [[Landsailer]] mount"). 8 of 8 sellers.
 */
const MOUNT_ACHIEVEMENT_FIXES: Record<string, string> = { Landsailer: 'Sail Away!' }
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

/**
 * Achievement points TibiaWiki has wrong. Checked against tibia.com: with these, the sum of an
 * auction's achievements matches the "Achievement Points" its page shows on all 1,401 auctions
 * that kept it (without them, 143 came out 1 to 4 short).
 * - Six Steps Ahead: 2, not 1 (124 auctions).
 * - Workhorse: 5, not 3 (38 auctions).
 * - Radiant Nimbus: 2, not 1 (1 auction).
 */
const ACHIEVEMENT_POINT_FIXES: Record<string, number> = { 'Six Steps Ahead': 2, Workhorse: 5, 'Radiant Nimbus': 2 }

/** One char per index (`.` none, else the step), trailing `.` trimmed; undefined without steps. */
function stepString(steps: Map<number, number> | null, n: number): string | undefined {
  if (!steps) return undefined
  let s = ''
  for (let i = 0; i < n; i++) s += steps.has(i) ? String(steps.get(i)) : '.'
  return s.replace(/\.+$/, '') || undefined
}

/** The step that completes a creature: bestiary "completed" (4), bosstiary Mastery (3). */
const STEP_MAX = { bestiary: 4, bosstiary: 3 } as const

/** Outfits every character starts with (the bazaar lists them on every auction). */
const DEFAULT_OUTFIT_TYPES = new Set(['Basic', 'Premium'])

function achievementUnlocks() {
  const byName = new Map(achievementsWiki.filter((a) => a.achievementId).map((a) => [a.name.toLowerCase(), a]))
  const find = (name: string | null | undefined) =>
    name ? byName.get(name.toLowerCase().replace(/\s*\(achievement\)$/, '')) : undefined
  const mountsPer = new Map<string, number>()
  for (const m of mountsWiki) {
    const ach = m.achievement ?? MOUNT_ACHIEVEMENT_FIXES[m.name]
    if (ach) mountsPer.set(ach, (mountsPer.get(ach) ?? 0) + 1)
  }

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

/**
 * Achievement titles on auction pages that the wiki catalog doesn't know yet. They're kept in the
 * facts and count as soon as `bun run wiki:build` picks them up: no re-fetch needed.
 */
function reportUnknownAchievements(facts: AuctionFact[]): void {
  const counts = new Map<string, number>()
  for (const f of facts) {
    if (!f.achievement_names?.length) continue
    for (const n of achievementIdsFromNames(f.achievement_names).unknown) counts.set(n, (counts.get(n) ?? 0) + 1)
  }
  if (!counts.size) return
  const top = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 10)
  console.warn(
    `[site] ${counts.size} achievement title(s) not in the wiki catalog (run \`bun run wiki:build\`): ` +
      top.map(([n, c]) => `${n} (${c})`).join(', '),
  )
}
