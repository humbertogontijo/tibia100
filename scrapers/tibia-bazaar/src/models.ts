import { achievementIdsFromNames, creatureKey, questKey } from './canon.ts'

export type AuctionFact = {
  auction_id: number
  character_name: string
  world: string
  vocation: string
  sex: string
  level: number
  auction_end: string
  auction_end_date: string
  bid_value: number
  has_been_bidded: boolean
  /**
   * Derived from `achievement_names` whenever those are stored (see `rowToAuctionFact`), and then
   * not written (see `auctionFactToRow`). Facts older than schema 3 have ids only.
   */
  achievement_ids: string[]
  /** Achievement titles exactly as the page lists them (from {@link FACT_SCHEMA} 3). */
  achievement_names?: string[]
  /**
   * The keys of `details.bestiary` / `details.bosstiary` when there are details (not written then).
   * From {@link FACT_SCHEMA} 5 the details hold the page's rows, so these are the creature names as
   * listed, lower-cased to letters and digits: matching them to catalog keys is processing's job.
   */
  bestiary_slugs: string[]
  bosstiary_slugs: string[]
  /** Quest line slugs: `questKey` of `quest_names` when those are stored (not written then). */
  quest_keys: string[]
  /** Completed quest lines exactly as the page lists them (from {@link FACT_SCHEMA} 5). */
  quest_names?: string[]
  /** Item ids of `details.items` (tier dropped) when there are details, unless an earlier fetch had
   * more (see `details_partial`); written only when it differs. */
  item_keys: string[]
  outfit_slugs: string[]
  mount_ids: string[]
  /**
   * Metrics whose lists could not be captured for this auction (e.g. scraped by a broken parser).
   * Stats exclude the auction from that metric's population instead of counting it as "has none".
   */
  unknown_metrics?: string[]
  /**
   * Stored while the auction was still running (`fetch --include-running`): the bid and the
   * lists are a snapshot, not the final sale. The sync fetches it again once it has ended.
   */
  live?: boolean
  /**
   * The seller cancelled the auction: the character on the page is real (it counts for rarity), but
   * there was no sale, so `bid_value` means nothing and `has_been_bidded` is false.
   */
  cancelled?: boolean
  /**
   * Fact format version. Facts without `details` (schema 1) are brought up to date by `refill`,
   * not the sync.
   */
  schema?: number
  /** Everything else the auction page shows (from {@link FACT_SCHEMA} 2). */
  details?: AuctionDetails
  /**
   * `details` fields that hold only the auction page's first page of a paged section. `refill`
   * skips later item pages (nothing reads per-item counts, and they are most of the requests), so
   * `"items"` here means `details.items` is page 1 only; `item_keys` still has the full list from
   * the earlier fetch.
   */
  details_partial?: string[]
  scraped_at: string
}

/**
 * 2: every auction page section is kept in `details`, and every page of the paged sections
 * (items, store items, outfits, mounts, familiars) is fetched.
 * 3: achievement titles are stored as shown (`achievement_names`) and resolved to ids on read,
 * so new achievements in the wiki catalog never need a re-fetch.
 *
 * 4: the bestiary keeps the page's Echo Warden column (a fourth value per creature). Auction
 * pages show it for every auction tibia.com still serves, from before Echo Wardens existed too.
 *
 * 5: the bestiary and bosstiary are stored as the page's rows (`[name, step, …]` in page order), not
 * matched to catalog keys at scrape time, and quest lines as their titles (`quest_names`). Turning
 * names into catalog keys is processing's job (`process.ts`), so a raw file holds only what the
 * scrape returned. Older rows keep the keys they were stored with.
 *
 * Rule for new fields: store what the page shows (names, image ids), never something looked up in
 * a catalog at scrape time. Catalogs change; the page snapshot doesn't. Ids and other mappings are
 * worked out when facts are read.
 *
 * Nor is anything stored twice: a top-level list that can be rebuilt from what is stored
 * (`DERIVED`) is left out of the stored row and rebuilt by `rowToAuctionFact`.
 */
export const FACT_SCHEMA = 5

/**
 * `refill` upgrades facts below this format. Schema 5 changed only how the same page is stored, so a
 * schema 4 fact has everything and is never fetched again for it.
 */
export const REFILL_BELOW_SCHEMA = 4

/**
 * Item key: client object id, plus `:t<N>` for a tiered item (`"34097:t2"`).
 * Labels from the page are kept as shown (creature, charm, weapon names …) except where noted.
 */
export type AuctionDetails = {
  /** ISO time the auction started. */
  auction_start: string | null
  /** Outfit shown on the auction: `lookType:addons`. */
  outfit_look: string | null
  /** Items the seller featured on the auction (item keys). */
  featured_items: string[]
  /**
   * The General block, keyed by snake_case label (`hit_points`, `gold`, `achievement_points`,
   * `boss_points`, `creation_date` …). Whole numbers are numbers, yes/no are booleans, dates are
   * ISO strings, and anything else (`"7/7"`, `"197/266"`) is the text as shown.
   */
  general: Record<string, number | boolean | string>
  /** snake_case skill → `[level, percent to next level]`. */
  skills: Record<string, [number, number]>
  /** Item key → amount, over every page. */
  items: Record<string, number>
  store_items: Record<string, number>
  /** The store subsets of the top-level `outfit_slugs` / `mount_ids`. */
  store_outfit_slugs: string[]
  store_mount_ids: string[]
  /** Familiar (summon) ids. */
  familiars: string[]
  /** Blessing name → amount (0 kept). */
  blessings: Record<string, number>
  imbuements: string[]
  /** Charm name → `[type, grade, cost in charm points]`. */
  charms: Record<string, [string, number, number]>
  map_areas: string[]
  titles: string[]
  /**
   * From {@link FACT_SCHEMA} 5, the page's rows in its order: `[name, step 0–4, kills, mastery 0/1]`,
   * plus `echo 0/1` (Echo Warden killed) when the page has that column. Before, creature key (as
   * `bestiary_slugs`) → `[step, kills, mastery]` (+ `echo` from schema 4), keys matched at scrape time.
   */
  bestiary: BestiaryRow[] | Record<string, BestiaryProgress>
  /** From {@link FACT_SCHEMA} 5 the page's rows, `[name, step, kills]`; before, boss key → `[step, kills]`. */
  bosstiary: BosstiaryRow[] | Record<string, [number, number]>
  /** Bounty Talisman block, same value rules as `general`. */
  bounty_talisman: Record<string, number | boolean | string>
  /** Revealed gems: `[gem, mod 1, mod 2, mod 3?]`. */
  gems: string[][]
  /** Fragment progress: `[grade, mod]` rows. */
  fragments: { supreme: [string, string][]; basic: [string, string][] }
  /** Weapon → `[level, max level, total progress, mastery 0/1]`. */
  proficiencies: Record<string, [number, number, number, number]>
}

/** `[step, kills, mastery]`, plus `echo` (Echo Warden killed, 0/1) when the page has that column. */
export type BestiaryProgress = [number, number, number] | [number, number, number, number]
/** A bestiary row as the page lists it: `[name, step, kills, mastery]` (+ `echo`). */
export type BestiaryRow = [string, number, number, number] | [string, number, number, number, number]
/** A bosstiary row as the page lists it: `[name, step, kills]`. */
export type BosstiaryRow = [string, number, number]

export function utcIsoNow(): string {
  const d = new Date()
  d.setUTCSeconds(d.getUTCSeconds(), 0)
  d.setUTCMilliseconds(0)
  return d.toISOString().replace(/\.\d{3}Z$/, '+00:00')
}

const sortedUnique = (xs: Iterable<string>) => [...new Set(xs)].sort()
const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i])

/**
 * Top-level lists that can be rebuilt from the rest of a stored row, and how. A stored row leaves a
 * list out only when the rebuild gives it back exactly (see `auctionFactToRow`).
 */
const DERIVED = {
  // Titles resolve with today's catalog, so they always win (stored ids would be ignored on read).
  achievement_ids: (row: Record<string, unknown>) => {
    const names = Array.isArray(row.achievement_names) ? stringArray(row.achievement_names) : []
    return names.length ? achievementIdsFromNames(names).ids : null
  },
  bestiary_slugs: (row: Record<string, unknown>) => detailKeys(row, 'bestiary'),
  bosstiary_slugs: (row: Record<string, unknown>) => detailKeys(row, 'bosstiary'),
  quest_keys: (row: Record<string, unknown>) =>
    Array.isArray(row.quest_names) ? sortedUnique(stringArray(row.quest_names).map(questKey).filter(Boolean)) : null,
  item_keys: (row: Record<string, unknown>) => {
    const items = detailsOf(row)?.items
    return items ? sortedUnique(Object.keys(items).map((k) => k.split(':')[0]!)) : null
  },
} satisfies Record<string, (row: Record<string, unknown>) => string[] | null>

function detailsOf(row: Record<string, unknown>): AuctionDetails | null {
  return row.details && typeof row.details === 'object' ? (row.details as AuctionDetails) : null
}

/** Creature keys of a details section: the stored keys, or the page rows' names lower-cased. */
function detailKeys(row: Record<string, unknown>, section: 'bestiary' | 'bosstiary'): string[] | null {
  const recorded = detailsOf(row)?.[section]
  if (!recorded) return null
  if (Array.isArray(recorded)) return sortedUnique(recorded.map((r) => creatureKey(r[0])).filter(Boolean))
  return sortedUnique(Object.keys(recorded))
}

/**
 * The row to store: the fact without the lists `rowToAuctionFact` rebuilds to the same value
 * (`DERIVED`). A list that differs (kept from an earlier fetch, say) is stored as it is.
 */
export function auctionFactToRow(fact: AuctionFact): Record<string, unknown> {
  const row: Record<string, unknown> = { ...fact }
  for (const [field, derive] of Object.entries(DERIVED)) {
    const value = fact[field as keyof typeof DERIVED]
    const rebuilt = derive(row)
    if (field === 'achievement_ids' ? rebuilt != null : rebuilt != null && sameList(rebuilt, value)) {
      delete row[field]
    }
  }
  return row
}

/** A stored list, or its rebuild (`DERIVED`) when the row left it out. */
function listOf(row: Record<string, unknown>, field: keyof typeof DERIVED): string[] {
  if (field === 'achievement_ids') return DERIVED.achievement_ids(row) ?? stringArray(row.achievement_ids)
  return field in row ? stringArray(row[field]) : (DERIVED[field](row) ?? [])
}

export function rowToAuctionFact(row: Record<string, unknown>): AuctionFact {
  const names = Array.isArray(row.achievement_names) ? stringArray(row.achievement_names) : null
  return {
    auction_id: Number(row.auction_id),
    character_name: String(row.character_name ?? ''),
    world: String(row.world ?? ''),
    vocation: String(row.vocation ?? ''),
    sex: String(row.sex ?? ''),
    level: Number(row.level ?? 0),
    auction_end: String(row.auction_end ?? ''),
    auction_end_date: String(row.auction_end_date ?? ''),
    bid_value: Number(row.bid_value ?? 0),
    has_been_bidded: Boolean(row.has_been_bidded),
    achievement_ids: listOf(row, 'achievement_ids'),
    ...(names ? { achievement_names: names } : {}),
    bestiary_slugs: listOf(row, 'bestiary_slugs'),
    bosstiary_slugs: listOf(row, 'bosstiary_slugs'),
    quest_keys: listOf(row, 'quest_keys'),
    ...(Array.isArray(row.quest_names) ? { quest_names: stringArray(row.quest_names) } : {}),
    item_keys: listOf(row, 'item_keys'),
    outfit_slugs: stringArray(row.outfit_slugs),
    mount_ids: stringArray(row.mount_ids),
    ...(Array.isArray(row.unknown_metrics) && row.unknown_metrics.length
      ? { unknown_metrics: stringArray(row.unknown_metrics) }
      : {}),
    ...(row.live === true ? { live: true } : {}),
    ...(row.cancelled === true ? { cancelled: true } : {}),
    ...(row.schema != null ? { schema: Number(row.schema) } : {}),
    ...(detailsOf(row) ? { details: detailsOf(row)! } : {}),
    ...(Array.isArray(row.details_partial) && row.details_partial.length
      ? { details_partial: stringArray(row.details_partial) }
      : {}),
    scraped_at: String(row.scraped_at ?? utcIsoNow()),
  }
}

function stringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  return v.map((x) => String(x))
}