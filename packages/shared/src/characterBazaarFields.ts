/**
 * Tibia Bazaar scrape fields stored as columns on `characters`.
 * These columns mirror the parsed auction page when a scrape is applied (see merge policy on `profileAuctionEnd`).
 */
export type BazaarOutfitEntry = {
  /** Look type id from Tibia character trade outfit GIF (`…/outfits/{id}_{addons}.gif`). */
  lookTypeId: string
  /** Addon tier 0–3 (same as Tibia trade sprite suffix). */
  type: number
}

export type BazaarStoreItemRow = {
  /** Tibia client object id from store-cart GIF (`…/objects/{id}.gif`, tier suffix when tiered). */
  itemKey: string
  amount: number
}

/** Trade / store cart line — same shape as {@link BazaarStoreItemRow}. */
export type BazaarItemRow = BazaarStoreItemRow

/** Base client object id from a bazaar trade key (strips tier suffix, e.g. `2854.1` → `2854`). */
export function bazaarTradeItemKeyBaseId(itemKey: string): number | null {
  const base = itemKey.trim().split('.')[0]
  if (!base || !/^\d+$/.test(base)) return null
  const n = Number(base)
  return Number.isFinite(n) ? n : null
}

/** Sort trade item keys numerically by client id, then by full key (tier suffix). */
export function compareBazaarTradeItemKeys(a: string, b: string): number {
  const na = bazaarTradeItemKeyBaseId(a)
  const nb = bazaarTradeItemKeyBaseId(b)
  if (na != null && nb != null && na !== nb) return na - nb
  if (na != null && nb == null) return -1
  if (na == null && nb != null) return 1
  return a.localeCompare(b)
}

function bazaarTradeItemKeyInCatalog(
  itemKey: string,
  catalogKeys: ReadonlySet<string>,
): boolean {
  if (catalogKeys.has(itemKey)) return true
  const base = itemKey.trim().split('.')[0]
  return base ? catalogKeys.has(base) : false
}

/** Sort bazaar trade rows by catalog client id when known; unknown keys trail in scrape order. */
export function sortBazaarItemRows(
  rows: readonly BazaarItemRow[],
  opts?: { catalogKeys?: ReadonlySet<string> | null },
): BazaarItemRow[] {
  const catalogKeys = opts?.catalogKeys
  if (!catalogKeys?.size) {
    return [...rows].sort((a, b) => compareBazaarTradeItemKeys(a.itemKey, b.itemKey))
  }
  return [...rows].sort((a, b) => {
    const aIn = bazaarTradeItemKeyInCatalog(a.itemKey, catalogKeys)
    const bIn = bazaarTradeItemKeyInCatalog(b.itemKey, catalogKeys)
    if (aIn !== bIn) return aIn ? -1 : 1
    return compareBazaarTradeItemKeys(a.itemKey, b.itemKey)
  })
}

/** Merge trade-item sources; keeps first-seen order and the highest amount per key. */
export function mergeBazaarItemRows(
  ...sources: readonly (readonly BazaarItemRow[] | null | undefined)[]
): BazaarItemRow[] {
  const byKey = new Map<string, number>()
  const order: string[] = []
  for (const raw of sources) {
    for (const row of raw ?? []) {
      if (!byKey.has(row.itemKey)) order.push(row.itemKey)
      const prev = byKey.get(row.itemKey) ?? 0
      if (row.amount > prev) byKey.set(row.itemKey, row.amount)
    }
  }
  return order.map((itemKey) => ({
    itemKey,
    amount: byKey.get(itemKey) ?? 1,
  }))
}

/** Powerful imbuement types listed on Tibia character bazaar (denominator for X/Y). */
export const BAZAAR_IMBUEMENT_TYPES_TOTAL = 24

/** Parse `…/charactertrade/outfits/{lookTypeId}_{addons}.gif` from a full image URL. */
export function parseBazaarOutfitTradeGifUrl(src: string): {
  lookTypeId: string
  type: number
} | null {
  const m = /charactertrade\/outfits\/(\d+)_(\d+)\.gif/i.exec(src.trim())
  if (!m) return null
  const lookTypeId = m[1]!
  const type = Math.min(3, Math.max(0, Number(m[2])))
  const n = Number(lookTypeId)
  if (!Number.isFinite(n) || n <= 0) return null
  return { lookTypeId, type }
}

/** Parse `…/charactertrade/mounts/{mountId}.gif` from a full image URL. */
export function parseBazaarMountTradeGifUrl(src: string): string | null {
  const m = /charactertrade\/mounts\/(\d+)\.gif/i.exec(src.trim())
  if (!m) return null
  const mountId = m[1]!
  const n = Number(mountId)
  return Number.isFinite(n) && n > 0 ? mountId : null
}
