import type { EventWindow } from '@tibia100/shared/catalog/events'
import { labels, t } from '../i18n'
import { assetUrl } from '../lib/paths'

export type Metric = 'achievement' | 'bestiary' | 'bosstiary' | 'quest' | 'outfit' | 'mount'

export const METRICS: Metric[] = ['achievement', 'bestiary', 'bosstiary', 'quest', 'outfit', 'mount']

export const METRIC_LABEL: Record<Metric, string> = labels({
  achievement: 'metric.achievement',
  bestiary: 'metric.bestiary',
  bosstiary: 'metric.bosstiary',
  quest: 'metric.quest',
  outfit: 'metric.outfit',
  mount: 'metric.mount',
})

export const METRIC_SINGULAR: Record<Metric, string> = labels({
  achievement: 'metric1.achievement',
  bestiary: 'metric1.bestiary',
  bosstiary: 'metric1.bosstiary',
  quest: 'metric1.quest',
  outfit: 'metric1.outfit',
  mount: 'metric1.mount',
})

/** What "having" an entry means, in player words. */
export const METRIC_VERB: Record<Metric, string> = labels({
  achievement: 'metricVerb.achievement',
  bestiary: 'metricVerb.bestiary',
  bosstiary: 'metricVerb.bosstiary',
  quest: 'metricVerb.quest',
  outfit: 'metricVerb.outfit',
  mount: 'metricVerb.mount',
})

type Base = {
  key: string
  name: string
  /** Null when the bazaar data cannot tell (see data pipeline docs). */
  holders: number | null
  /** Released after the bazaar sample began: its release day (YYYY-MM-DD) and the characters
   * captured since, the base of its share instead of the metric's `population` (see `entryPopulation`). */
  since?: string
  pop?: number
  /** The game's id (achievement id, race id, male look type, mount id, title / quest log id) when
   * known; Tibia Draptor's id. See the data pipeline's `gameIds.ts`. */
  gid?: number
  did?: number
  /** A free account can get it (absent: Premium only, or not known). See the data pipeline's `site.ts`. */
  free?: true
  /** How to get it, a line of plain text (mounts and outfits; see `howToGet` for the rest). */
  how?: string
}

export type AchievementEntry = Base & {
  grade: number | null
  points: number | null
  secret: boolean
  category: string
  description?: string
  spoiler?: string
}
/** `steps[s]`: bazaar characters at exactly step `s` (see `STEP_MAX`). `holders` / rarity count
 * completed ones only, among auctions that recorded steps. Older data files lack `steps`. */
/** `rare`: "Very Rare" creature (double charm points, 5 kills). `loc`: places it lives (wiki links). */
/** Pictures come from look atlases (`outfits/creatures.json` by key / race), not library GIFs. */
export type BestiaryEntry = Base & {
  /** The game's creature id (TibiaWiki `race_id`); the Cyclopedia lists a class by it. */
  race?: number
  class: string | null
  difficulty: string | null
  /** Bazaar characters with its Animus Mastery, out of `animusPopulation` (or `animusPop`: the
   * auctions with details captured since the creature's release, for creatures newer than the sample). */
  animus?: number
  animusPop?: number
  /** Bazaar characters who killed its Echo Warden, out of `echoPopulation` (or `echoPop`, as `animusPop`). */
  echo?: number
  echoPop?: number
  rare?: true
  /** Rare or Very Rare: never spawns as an Echo Warden. */
  noEcho?: true
  /** Hit points and experience (TibiaWiki); older data files lack them. More in `creatures.json`. */
  hp?: number
  exp?: number
  loc?: string[]
  steps?: number[]
  /** Wiki page title when `name` is the in-game label without a parenthetical. */
  wiki?: string
}
export type BosstiaryEntry = Base & {
  /** The game's creature id (TibiaWiki `race_id`). */
  race?: number
  class: string | null
  loc?: string[]
  steps?: number[]
  /** Wiki page title when `name` is the in-game label without a parenthetical. */
  wiki?: string
}

/** A character title (the bazaar doesn't record them, so no holder counts). */
export type TitleEntry = {
  key: string
  name: string
  /** Bazaar characters with it, out of `titlePopulation` (older data files lack it). */
  holders?: number | null
  female?: string
  /** Permanent once earned; the others (highest level on world, …) can be lost. */
  permanent: boolean
  description?: string
  notes?: string
  /** Released after the bazaar sample began: release day and characters captured since (see `Base`). */
  since?: string
  pop?: number
  gid?: number
  did?: number
}

/** Bestiary and bosstiary track a step per creature; the last one completes it. */
export type CreatureMetric = 'bestiary' | 'bosstiary'
export const isCreatureMetric = (m: Metric): m is CreatureMetric => m === 'bestiary' || m === 'bosstiary'
export const STEP_MAX: Record<CreatureMetric, number> = { bestiary: 4, bosstiary: 3 }
/**
 * Step names (tibia.com's bazaar step: bestiary 0-4, bosstiary 0-3). Bestiary stages are numbered as
 * the game's Cyclopedia shows them ("1 / 3" is Stage 1); step 0 is tracked with no kills yet.
 */
export const STEP_LABEL: Record<CreatureMetric, string[]> = {
  get bestiary() {
    return [t('step.started'), t('step.stage0'), t('step.stage1'), t('step.stage2'), t('step.completed')]
  },
  get bosstiary() {
    return [t('step.killed'), t('step.prowess'), t('step.expertise'), t('step.mastery')]
  },
}
/** `ach`: achievements that prove the quest line finished (any one of them). */
/** `loc`: where it's played (wiki links). `log`: the game's quest log lists it. */
export type QuestEntry = Base & {
  premium: boolean | null
  level: string | null
  wiki?: string
  ach?: string[]
  loc?: string[]
  log?: true
}
export type OutfitEntry = Base & {
  male: number | null
  female: number | null
  type: string | null
  addons: [number, number, number]
  /** Achievements that prove this outfit and which addons (bits: 1, 2); `sex`: only for that sex. */
  unlocks?: { ach: string; addons: number; sex?: 'male' | 'female' }[]
  /** Every character has it (Basic/Premium outfits, without addons). */
  default?: true
  /** What "complete" means: `none` no addons exist, `one` only one of the two can be had; else both. */
  addonRule?: 'none' | 'one'
}
/** `ach`: achievement key that proves this mount. `achOneOf`: an achievement proving at least one of
 * the mounts sharing it (the character picks which). */
export type MountEntry = Base & { ids: string[]; ach?: string; achOneOf?: string }

/** Extras: tracked and shown, but with no rarity and outside the score. */
export type StoreOutfitEntry = { key: string; name: string; male: number | null; female: number | null; gid?: number; did?: number; free?: true; how?: string }
export type StoreMountEntry = { key: string; name: string; ids: string[]; gid?: number; did?: number; free?: true; how?: string }
/** A charm; `costs`: charm points for each of its stages. */
export type CharmEntry = { key: string; name: string; type: 'Major' | 'Minor'; costs: number[]; gid?: number; did?: number }
/** A Fragment Workshop gem mod; `grades`: its bonus at grades I–IV. `voc`: General, a vocation, or Mage (druids and sorcerers). */
export type GemModEntry = { key: string; name: string; kind: 'basic' | 'supreme'; voc: string; grades: string[]; did?: number }
/** A quest line (quest log entry): the client's quest id, and the quests inside it. `tracked`: our
 * scored quest line with the same key (in `quest`). */
export type QuestLineEntry = { key: string; name: string; gid?: number; tracked?: true; quests: string[] }
/** A quest, always inside a quest line (`line`: its key). Draptor's list; `did`: Draptor's id. */
export type SubquestEntry = { key: string; name: string; line: string; did: number }
/** A yearly event (TibiaWiki): its windows (server save to server save; see
 * `@tibia100/shared/catalog/events`) and the catalog keys the wiki ties to it. */
export type EventEntry = {
  key: string
  name: string
  /** The wiki's words for when it runs. */
  time: string
  windows: EventWindow[]
  rewardDays?: number
  achievement?: string[]
  bestiary?: string[]
  bosstiary?: string[]
}
export type ExtraList = 'storeOutfit' | 'storeMount' | 'charm' | 'gemMod' | 'questLine' | 'subquest'

export type EntryOf = {
  achievement: AchievementEntry
  bestiary: BestiaryEntry
  bosstiary: BosstiaryEntry
  quest: QuestEntry
  outfit: OutfitEntry
  mount: MountEntry
}
export type AnyEntry = EntryOf[Metric]

/** What a named update added (with the patches after it), by catalog key per list. */
export type UpdateDigest = {
  name: string
  version: string
  date: string
  keys: Partial<Record<Metric | 'title', string[]>>
}

export type SiteCatalog = {
  version: string
  /** The latest named updates and what each added; older data files lack it. */
  updates?: UpdateDigest[]
  generatedAt: string
  window: { from: string | null; to: string | null }
  characters: number
  auctions: { total: number; chunk: number; chunks: number }
  population: Record<Metric, number>
  distribution: Record<Metric, number[]>
  /** Achievement points at percentiles 0..100 (older data files lack it). */
  pointsDistribution?: number[]
  /** What each category counts (`SAMPLE_PARTS` order: every category but Echo Wardens) for bazaar
   * characters (see `completion.ts`). Older data files lack it. */
  countSample?: number[][]
  /** Eligible auctions `countSample` was drawn from (older data files: all of them are in it). */
  countSampleOf?: number
  worlds: string[]
  title?: TitleEntry[]
  titlePopulation?: number
  animusPopulation?: number
  /** Auctions listed since Echo Wardens came out (`echoSince`) whose page shows them. */
  echoPopulation?: number
  echoSince?: string
  /** Extras (older data files lack them). */
  storeOutfit?: StoreOutfitEntry[]
  storeMount?: StoreMountEntry[]
  charm?: CharmEntry[]
  gemMod?: GemModEntry[]
  questLine?: QuestLineEntry[]
  subquest?: SubquestEntry[]
  /** Yearly events (older data files lack them). */
  event?: EventEntry[]
} & { [M in Metric]: EntryOf[M][] }

export type Catalog = SiteCatalog & {
  title: TitleEntry[]
  titleIndex: Map<string, TitleEntry>
  storeOutfit: StoreOutfitEntry[]
  storeMount: StoreMountEntry[]
  charm: CharmEntry[]
  gemMod: GemModEntry[]
  questLine: QuestLineEntry[]
  subquest: SubquestEntry[]
  /** Extras by key. */
  extraIndex: {
    storeOutfit: Map<string, StoreOutfitEntry>
    storeMount: Map<string, StoreMountEntry>
    charm: Map<string, CharmEntry>
    gemMod: Map<string, GemModEntry>
    questLine: Map<string, QuestLineEntry>
    subquest: Map<string, SubquestEntry>
  }
  index: { [M in Metric]: Map<string, EntryOf[M]> }
  /** Lowercase-alphanumeric name → key, for matching pasted names. */
  byName: { [M in Metric]: Map<string, string> }
}

/** Compact form for name matching. Keeps parenthetical letters so "Butterfly (Blue)" ≠ "Butterfly". */
export function normalizeLookup(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '')
}

/** Wiki title when the catalog `name` is the in-game label without "(…)". */
export function entryWikiName(entry: { name: string; wiki?: string }): string {
  return entry.wiki ?? entry.name
}

/** Fills the extras lists and their index (older data files lack the lists). */
export function withExtras(c: Omit<Catalog, ExtraList | 'extraIndex'> & Partial<Pick<SiteCatalog, ExtraList>>): Catalog {
  const storeOutfit = c.storeOutfit ?? []
  const storeMount = c.storeMount ?? []
  const charm = c.charm ?? []
  const gemMod = c.gemMod ?? []
  const questLine = c.questLine ?? []
  const subquest = c.subquest ?? []
  const by = <T extends { key: string }>(l: T[]) => new Map(l.map((e) => [e.key, e]))
  return {
    ...c,
    storeOutfit,
    storeMount,
    charm,
    gemMod,
    questLine,
    subquest,
    extraIndex: {
      storeOutfit: by(storeOutfit),
      storeMount: by(storeMount),
      charm: by(charm),
      gemMod: by(gemMod),
      questLine: by(questLine),
      subquest: by(subquest),
    },
  }
}

let pending: Promise<Catalog> | null = null

export function loadCatalog(): Promise<Catalog> {
  pending ??= (async () => {
    // Revalidate every time (a 304 when unchanged): the code is hashed per deploy but this URL isn't,
    // and the host caches it for 10 minutes, so a cached copy can predate fields the new code needs
    // (it once lacked `gid` / `did`, and exports came out without ids). Other data files are
    // versioned by `catalog.version`.
    const res = await fetch(assetUrl('data/catalog.json'), { cache: 'no-cache' })
    if (!res.ok) throw new Error(`catalog.json: HTTP ${res.status}`)
    const raw = (await res.json()) as SiteCatalog
    const index = {} as Catalog['index']
    const byName = {} as Catalog['byName']
    for (const m of METRICS) {
      const entries = raw[m] as AnyEntry[]
      ;(index as Record<Metric, Map<string, AnyEntry>>)[m] = new Map(entries.map((e) => [e.key, e]))
      const nameMap = new Map<string, string>()
      const bareCount = new Map<string, number>()
      for (const e of entries) {
        const wiki = entryWikiName(e as { name: string; wiki?: string })
        nameMap.set(normalizeLookup(wiki), e.key)
        const bare = normalizeLookup((e as { name: string }).name)
        bareCount.set(bare, (bareCount.get(bare) ?? 0) + 1)
      }
      for (const e of entries) {
        const bare = normalizeLookup(e.name)
        if ((bareCount.get(bare) ?? 0) === 1) nameMap.set(bare, e.key)
      }
      byName[m] = nameMap
    }
    const title = raw.title ?? []
    return withExtras({ ...raw, title, titleIndex: new Map(title.map((t) => [t.key, t])), index, byName })
  })()
  pending.catch(() => {
    pending = null
  })
  return pending
}

/** The characters an entry's share is out of: those that could have it (captured since its release). */
export function entryPopulation(catalog: Catalog, metric: Metric, entry: Base): number {
  return entry.pop ?? catalog.population[metric]
}

/** Share of bazaar characters holding the entry, in percent; null when unknown. */
export function holderPct(catalog: Catalog, metric: Metric, entry: Base): number | null {
  if (entry.holders == null) return null
  const pop = entryPopulation(catalog, metric, entry)
  return pop > 0 ? (100 * entry.holders) / pop : null
}

/** Share of bazaar characters (percent) with the title; null when unknown. */
export function titlePct(catalog: Catalog, t: TitleEntry): number | null {
  const pop = t.pop ?? catalog.titlePopulation ?? 0
  return t.holders != null && pop > 0 ? (100 * t.holders) / pop : null
}

/** Share of bazaar characters (percent) who killed the creature's Echo Warden; null when unknown. */
export function echoPct(catalog: Catalog, e: BestiaryEntry): number | null {
  const pop = e.echoPop ?? catalog.echoPopulation ?? 0
  return e.echo != null && pop > 0 ? (100 * e.echo) / pop : null
}

/** Share of bazaar characters (percent) with the creature's Animus Mastery; null when unknown. */
export function animusPct(catalog: Catalog, e: BestiaryEntry): number | null {
  const pop = e.animusPop ?? catalog.animusPopulation ?? 0
  return e.animus != null && pop > 0 ? (100 * e.animus) / pop : null
}

/** Percent of bazaar characters with fewer achievement points than `points`. */
export function pointsPercentile(catalog: Catalog, points: number): number | null {
  const q = catalog.pointsDistribution
  if (!q?.length) return null
  return Math.round((100 * q.filter((v) => v < points).length) / q.length)
}

/** Percent of bazaar characters that own fewer entries than `count` in this metric. */
export function countPercentile(catalog: Catalog, metric: Metric, count: number): number | null {
  const q = catalog.distribution[metric]
  if (!q?.length) return null
  const below = q.filter((v) => v < count).length
  return Math.round((100 * below) / q.length)
}
