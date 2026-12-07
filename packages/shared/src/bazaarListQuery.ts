/**
 * Shared URL/query contract for `GET /bazaar/auctions` (API + web).
 * Filter query keys use `snake_case` aligned to DB where practical; `sort` uses
 * `{column}_{asc|desc}` (see {@link BAZAAR_AUCTION_SORT_VALUES}).
 */

export const BAZAAR_SLUG_FILTER_LIMIT = 25

const slugTokenRe = /^[\w-]+$/

/**
 * Sort tokens are `{db_column_underscore}_{asc|desc}` (auction table + JSON-backed skill filter),
 * so clients can parse the field from the string.
 */
export const BAZAAR_AUCTION_SORT_VALUES = [
  'auction_end_desc',
  'auction_end_asc',
  'level_desc',
  'level_asc',
  'bid_value_desc',
  'bid_value_asc',
  'character_name_asc',
  'character_name_desc',
  'updated_at_desc',
  'updated_at_asc',
  'achievement_points_desc',
  'achievement_points_asc',
  'boss_points_desc',
  'boss_points_asc',
  'charm_points_total_desc',
  'charm_points_total_asc',
] as const

export type BazaarAuctionSortValue = (typeof BAZAAR_AUCTION_SORT_VALUES)[number]

export const BAZAAR_AUCTION_SCOPE_VALUES = ['current', 'historical', 'all'] as const

export type BazaarAuctionScope = (typeof BAZAAR_AUCTION_SCOPE_VALUES)[number]

export type ParseBazaarSlugFilterListOptions = {
  max?: number
  /**
   * When true (browser URL bar), decode each comma-separated segment with `decodeURIComponent`.
   * API query parsing typically omits this — segments are already decoded.
   */
  decodeUri?: boolean
}

/**
 * Normalizes a comma-separated slug list (achievements / bestiary / bosstiary filters).
 */
export function parseBazaarSlugFilterList(
  raw: string | undefined,
  options?: ParseBazaarSlugFilterListOptions,
): string[] {
  if (!raw?.trim()) return []
  const max = options?.max ?? BAZAAR_SLUG_FILTER_LIMIT
  const decodeUri = options?.decodeUri ?? false
  const seen = new Set<string>()
  const out: string[] = []
  for (const seg of raw.split(',')) {
    if (out.length >= max) break
    let p = seg.trim()
    if (!p) continue
    if (decodeUri) {
      try {
        p = decodeURIComponent(p)
      } catch {
        /* keep trimmed segment */
      }
    }
    const t = p.slice(0, 80).toLowerCase()
    if (!slugTokenRe.test(t)) continue
    if (seen.has(t)) continue
    seen.add(t)
    out.push(t)
  }
  return out.sort()
}

export function serializeBazaarSlugList(
  slugs: readonly string[],
  max = BAZAAR_SLUG_FILTER_LIMIT,
): string {
  const seen = new Set<string>()
  const out: string[] = []
  for (const s of slugs) {
    if (out.length >= max) break
    const t = String(s).trim().toLowerCase().slice(0, 80)
    if (!slugTokenRe.test(t)) continue
    if (seen.has(t)) continue
    seen.add(t)
    out.push(t)
  }
  return out.sort().join(',')
}

const BAZAAR_KEY_FILTER_MAX_LEN = 200

/**
 * Comma-separated quest lines / character item keys (case-sensitive match to DB; no slug regex).
 */
export function parseBazaarKeyFilterList(
  raw: string | undefined,
  options?: { max?: number; decodeUri?: boolean },
): string[] {
  if (!raw?.trim()) return []
  const max = options?.max ?? BAZAAR_SLUG_FILTER_LIMIT
  const decodeUri = options?.decodeUri ?? false
  const seen = new Set<string>()
  const out: string[] = []
  for (const seg of raw.split(',')) {
    if (out.length >= max) break
    let p = seg.trim()
    if (!p) continue
    if (decodeUri) {
      try {
        p = decodeURIComponent(p)
      } catch {
        /* keep */
      }
    }
    const t = p.slice(0, BAZAAR_KEY_FILTER_MAX_LEN)
    if (!t) continue
    if (seen.has(t)) continue
    seen.add(t)
    out.push(t)
  }
  return out.sort((a, b) => a.localeCompare(b))
}

export const RARITY_CURATED_DOMAINS = [
  'achievement',
  'bestiary',
  'bosstiary',
  'quest',
  'item',
  'outfit',
  'mount',
] as const

export type RarityCuratedDomain = (typeof RARITY_CURATED_DOMAINS)[number]

/** Same string union as {@link RarityCuratedDomain} — `rarity_catalog.metric` / population snapshot keys. */
export type RarityCatalogMetric = RarityCuratedDomain

/** Alias for APIs that only deal with population-% metrics (same union today). */
export type RarityCatalogPctMetric = RarityCatalogMetric

const curatedDomainSet = new Set<string>(RARITY_CURATED_DOMAINS)

export type RarityCuratedFilterEntry = { domain: RarityCuratedDomain; key: string }

/**
 * Comma-separated `domain:key` entries (first `:` separates domain; remainder is key, e.g. `outfit:128:3`).
 */
export function parseRarityCuratedFilterList(
  raw: string | undefined,
  options?: { max?: number; decodeUri?: boolean },
): RarityCuratedFilterEntry[] {
  if (!raw?.trim()) return []
  const max = options?.max ?? BAZAAR_SLUG_FILTER_LIMIT
  const decodeUri = options?.decodeUri ?? false
  const seen = new Set<string>()
  const out: RarityCuratedFilterEntry[] = []
  for (const seg of raw.split(',')) {
    if (out.length >= max) break
    let p = seg.trim()
    if (!p) continue
    if (decodeUri) {
      try {
        p = decodeURIComponent(p)
      } catch {
        /* keep */
      }
    }
    const colon = p.indexOf(':')
    if (colon <= 0) continue
    const domainRaw = p.slice(0, colon).trim().toLowerCase()
    const key = p.slice(colon + 1).trim().slice(0, BAZAAR_KEY_FILTER_MAX_LEN)
    if (!domainRaw || !key || !curatedDomainSet.has(domainRaw)) continue
    const domain = domainRaw as RarityCuratedDomain
    let keyDecoded = key
    if (decodeUri) {
      try {
        keyDecoded = decodeURIComponent(key)
      } catch {
        keyDecoded = key
      }
    }
    const dedupe = `${domain}\0${keyDecoded}`
    if (seen.has(dedupe)) continue
    seen.add(dedupe)
    out.push({ domain, key: keyDecoded })
  }
  return out.sort((a, b) =>
    a.domain === b.domain ? a.key.localeCompare(b.key) : a.domain.localeCompare(b.domain),
  )
}

export function serializeRarityCuratedList(
  entries: readonly RarityCuratedFilterEntry[],
  max = BAZAAR_SLUG_FILTER_LIMIT,
): string {
  const seen = new Set<string>()
  const parts: string[] = []
  for (const e of entries) {
    if (parts.length >= max) break
    const k = `${e.domain}:${encodeURIComponent(e.key)}`
    if (seen.has(k)) continue
    seen.add(k)
    parts.push(k)
  }
  return parts.join(',')
}
