import { achievementIdsFromNames } from './canon.ts'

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
   * Derived from `achievement_names` whenever those are stored (see `rowToAuctionFact`); the
   * stored value is only a convenience copy. Facts older than schema 3 have ids only.
   */
  achievement_ids: string[]
  /** Achievement titles exactly as the page lists them (from {@link FACT_SCHEMA} 3). */
  achievement_names?: string[]
  bestiary_slugs: string[]
  bosstiary_slugs: string[]
  quest_keys: string[]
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
 * Rule for new fields: store what the page shows (names, image ids), never something looked up in
 * a catalog at scrape time. Catalogs change; the page snapshot doesn't.
 */
export const FACT_SCHEMA = 3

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
  /** Creature key (as `bestiary_slugs`) → `[step 0–4, kills, mastery 0/1]`. */
  bestiary: Record<string, [number, number, number]>
  /** Boss key (as `bosstiary_slugs`) → `[step, kills]`. */
  bosstiary: Record<string, [number, number]>
  /** Bounty Talisman block, same value rules as `general`. */
  bounty_talisman: Record<string, number | boolean | string>
  /** Revealed gems: `[gem, mod 1, mod 2, mod 3?]`. */
  gems: string[][]
  /** Fragment progress: `[grade, mod]` rows. */
  fragments: { supreme: [string, string][]; basic: [string, string][] }
  /** Weapon → `[level, max level, total progress, mastery 0/1]`. */
  proficiencies: Record<string, [number, number, number, number]>
}

export function utcIsoNow(): string {
  const d = new Date()
  d.setUTCSeconds(d.getUTCSeconds(), 0)
  d.setUTCMilliseconds(0)
  return d.toISOString().replace(/\.\d{3}Z$/, '+00:00')
}

export function auctionFactToRow(fact: AuctionFact): AuctionFact {
  return fact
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
    // Titles win over stored ids: they resolve with today's catalog.
    achievement_ids: names?.length ? achievementIdsFromNames(names).ids : stringArray(row.achievement_ids),
    ...(names ? { achievement_names: names } : {}),
    bestiary_slugs: stringArray(row.bestiary_slugs),
    bosstiary_slugs: stringArray(row.bosstiary_slugs),
    quest_keys: stringArray(row.quest_keys),
    item_keys: stringArray(row.item_keys),
    outfit_slugs: stringArray(row.outfit_slugs),
    mount_ids: stringArray(row.mount_ids),
    ...(Array.isArray(row.unknown_metrics) && row.unknown_metrics.length
      ? { unknown_metrics: stringArray(row.unknown_metrics) }
      : {}),
    ...(row.live === true ? { live: true } : {}),
    ...(row.cancelled === true ? { cancelled: true } : {}),
    ...(row.schema != null ? { schema: Number(row.schema) } : {}),
    ...(row.details && typeof row.details === 'object'
      ? { details: row.details as AuctionDetails }
      : {}),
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