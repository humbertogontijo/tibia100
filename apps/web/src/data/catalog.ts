import { assetUrl } from '../lib/paths'

export type Metric = 'achievement' | 'bestiary' | 'bosstiary' | 'quest' | 'outfit' | 'mount'

export const METRICS: Metric[] = ['achievement', 'bestiary', 'bosstiary', 'quest', 'outfit', 'mount']

export const METRIC_LABEL: Record<Metric, string> = {
  achievement: 'Achievements',
  bestiary: 'Bestiary',
  bosstiary: 'Bosstiary',
  quest: 'Quest lines',
  outfit: 'Outfits',
  mount: 'Mounts',
}

export const METRIC_SINGULAR: Record<Metric, string> = {
  achievement: 'achievement',
  bestiary: 'creature',
  bosstiary: 'boss',
  quest: 'quest line',
  outfit: 'outfit',
  mount: 'mount',
}

/** What "having" an entry means, in player words. */
export const METRIC_VERB: Record<Metric, string> = {
  achievement: 'earned',
  bestiary: 'unlocked in the bestiary',
  bosstiary: 'defeated',
  quest: 'completed',
  outfit: 'owned',
  mount: 'owned',
}

type Base = {
  key: string
  name: string
  /** Null when the bazaar data cannot tell (see data pipeline docs). */
  holders: number | null
}

export type AchievementEntry = Base & {
  grade: number | null
  points: number | null
  secret: boolean
  category: string
  description?: string
  spoiler?: string
}
/** `img`: static.tibia.com image path relative to /images/ (when TibiaData lists one). */
export type BestiaryEntry = Base & { class: string | null; difficulty: string | null; img?: string }
export type BosstiaryEntry = Base & { class: string | null; img?: string }
/** `ach`: achievements that prove the quest line finished (any one of them). */
export type QuestEntry = Base & { premium: boolean | null; level: string | null; wiki?: string; ach?: string[] }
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

export type EntryOf = {
  achievement: AchievementEntry
  bestiary: BestiaryEntry
  bosstiary: BosstiaryEntry
  quest: QuestEntry
  outfit: OutfitEntry
  mount: MountEntry
}
export type AnyEntry = EntryOf[Metric]

export type SiteCatalog = {
  version: string
  generatedAt: string
  window: { from: string | null; to: string | null }
  characters: number
  auctions: { total: number; chunk: number; chunks: number }
  population: Record<Metric, number>
  distribution: Record<Metric, number[]>
  worlds: string[]
} & { [M in Metric]: EntryOf[M][] }

export type Catalog = SiteCatalog & {
  index: { [M in Metric]: Map<string, EntryOf[M]> }
  /** Lowercase-alphanumeric name → key, for matching pasted names. */
  byName: { [M in Metric]: Map<string, string> }
}

export function normalizeLookup(s: string): string {
  return s.toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z0-9]/g, '')
}

let pending: Promise<Catalog> | null = null

export function loadCatalog(): Promise<Catalog> {
  pending ??= (async () => {
    const res = await fetch(assetUrl('data/catalog.json'))
    if (!res.ok) throw new Error(`catalog.json: HTTP ${res.status}`)
    const raw = (await res.json()) as SiteCatalog
    const index = {} as Catalog['index']
    const byName = {} as Catalog['byName']
    for (const m of METRICS) {
      const entries = raw[m] as AnyEntry[]
      ;(index as Record<Metric, Map<string, AnyEntry>>)[m] = new Map(entries.map((e) => [e.key, e]))
      byName[m] = new Map(entries.map((e) => [normalizeLookup(e.name), e.key]))
    }
    return { ...raw, index, byName }
  })()
  pending.catch(() => {
    pending = null
  })
  return pending
}

/** Share of bazaar characters holding the entry, in percent; null when unknown. */
export function holderPct(catalog: Catalog, metric: Metric, entry: Base): number | null {
  if (entry.holders == null) return null
  const pop = catalog.population[metric]
  return pop > 0 ? (100 * entry.holders) / pop : null
}

/** Percent of bazaar characters that own fewer entries than `count` in this metric. */
export function countPercentile(catalog: Catalog, metric: Metric, count: number): number | null {
  const q = catalog.distribution[metric]
  if (!q?.length) return null
  const below = q.filter((v) => v < count).length
  return Math.round((100 * below) / q.length)
}
