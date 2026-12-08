/**
 * The catalog the whole app reads: `catalog.json` (its shape is the site data contract,
 * `@tibia100/shared/siteData`) with lookup indexes, plus the labels and shares built on it.
 */
import {
  METRICS,
  type AnyEntry,
  type BestiaryEntry,
  type CreatureMetric,
  type EntryBase,
  type EntryOf,
  type ExtraList,
  type Metric,
  type SiteCatalog,
  type TitleEntry,
} from '@tibia100/shared/siteData'
import { labels, t } from '../i18n'
import { assetUrl } from '../lib/paths'

export { METRICS, STEP_MAX, isCreatureMetric } from '@tibia100/shared/siteData'
export type {
  AchievementEntry,
  AnyEntry,
  BestiaryEntry,
  BosstiaryEntry,
  CharmEntry,
  CreatureMetric,
  EntryOf,
  EventEntry,
  ExtraList,
  GemModEntry,
  Metric,
  MountEntry,
  OutfitEntry,
  QuestEntry,
  QuestLineEntry,
  SiteCatalog,
  StoreMountEntry,
  StoreOutfitEntry,
  SubquestEntry,
  TitleEntry,
  UpdateDigest,
} from '@tibia100/shared/siteData'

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

export type Catalog = SiteCatalog & {
  titleIndex: Map<string, TitleEntry>
  /** Extras by key. */
  extraIndex: { [L in ExtraList]: Map<string, SiteCatalog[L][number]> }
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

const byKey = <T extends { key: string }>(list: T[]) => new Map(list.map((e) => [e.key, e]))

/** Name → key for one list: each entry's wiki title, and its bare name when no other entry shares it. */
function nameIndex(entries: AnyEntry[]): Map<string, string> {
  const out = new Map<string, string>()
  const bareCount = new Map<string, number>()
  for (const e of entries) {
    out.set(normalizeLookup(entryWikiName(e)), e.key)
    const bare = normalizeLookup(e.name)
    bareCount.set(bare, (bareCount.get(bare) ?? 0) + 1)
  }
  for (const e of entries) {
    const bare = normalizeLookup(e.name)
    if (bareCount.get(bare) === 1) out.set(bare, e.key)
  }
  return out
}

/** `catalog.json` → the app's `Catalog`: the same data with its lookup indexes. */
export function indexCatalog(raw: SiteCatalog): Catalog {
  const index = {} as Record<Metric, Map<string, AnyEntry>>
  const byName = {} as Catalog['byName']
  for (const m of METRICS) {
    const entries = raw[m] as AnyEntry[]
    index[m] = byKey(entries)
    byName[m] = nameIndex(entries)
  }
  return {
    ...raw,
    titleIndex: byKey(raw.title),
    extraIndex: {
      storeOutfit: byKey(raw.storeOutfit),
      storeMount: byKey(raw.storeMount),
      charm: byKey(raw.charm),
      gemMod: byKey(raw.gemMod),
      questLine: byKey(raw.questLine),
      subquest: byKey(raw.subquest),
    },
    index: index as Catalog['index'],
    byName,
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
    return indexCatalog((await res.json()) as SiteCatalog)
  })()
  pending.catch(() => {
    pending = null
  })
  return pending
}

/** The characters an entry's share is out of: those that could have it (captured since its release). */
export function entryPopulation(catalog: Catalog, metric: Metric, entry: EntryBase): number {
  return entry.pop ?? catalog.population[metric]
}

/** Share of bazaar characters holding the entry, in percent; null when unknown. */
export function holderPct(catalog: Catalog, metric: Metric, entry: EntryBase): number | null {
  if (entry.holders == null) return null
  const pop = entryPopulation(catalog, metric, entry)
  return pop > 0 ? (100 * entry.holders) / pop : null
}

/** Share of bazaar characters (percent) with the title; null when unknown. */
export function titlePct(catalog: Catalog, t: TitleEntry): number | null {
  const pop = t.pop ?? catalog.titlePopulation
  return t.holders != null && pop > 0 ? (100 * t.holders) / pop : null
}

/** Share of bazaar characters (percent) who killed the creature's Echo Warden; null when unknown. */
export function echoPct(catalog: Catalog, e: BestiaryEntry): number | null {
  const pop = e.echoPop ?? catalog.echoPopulation
  return e.echo != null && pop > 0 ? (100 * e.echo) / pop : null
}

/** Share of bazaar characters (percent) with the creature's Animus Mastery; null when unknown. */
export function animusPct(catalog: Catalog, e: BestiaryEntry): number | null {
  const pop = e.animusPop ?? catalog.animusPopulation
  return e.animus != null && pop > 0 ? (100 * e.animus) / pop : null
}

/** Percent of bazaar characters with fewer achievement points than `points`. */
export function pointsPercentile(catalog: Catalog, points: number): number | null {
  const q = catalog.pointsDistribution
  if (!q.length) return null
  return Math.round((100 * q.filter((v) => v < points).length) / q.length)
}

/** Percent of bazaar characters that own fewer entries than `count` in this metric. */
export function countPercentile(catalog: Catalog, metric: Metric, count: number): number | null {
  const q = catalog.distribution[metric]
  if (!q?.length) return null
  const below = q.filter((v) => v < count).length
  return Math.round((100 * below) / q.length)
}
