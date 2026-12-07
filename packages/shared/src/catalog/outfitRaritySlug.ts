/**
 * Outfit rarity slugs in `rarity_catalog` metric **`outfit`** (two shapes):
 *
 * 1. **Filter tier** — `filterLookKey:tier` with `filterLookKey` = TibiaWiki look ids sorted and joined by `|`
 *    (single-id outfits use `id|id` so keys never collide with exact slugs). Tier 0–3 is **numeric**;
 *    tier **3** = Tibia `type` 3 (both addons). Holder SQL unions male + female `look_type_id`s for the row.
 *
 * 2. **Exact addon** — `primaryMaleLookId:0` only in **`rarity_catalog`** (base look, type 0 only).
 *    Addon **1** / **2** (“at least this addon” including type 3) are stored **only** as **filter-tier** slugs
 *    above, since they are the same holder sets as `filterLookKey:1` / `filterLookKey:2`.
 *
 * Population % is always `100 * distinct_holders / totalCharacters` (one **character** = one unit).
 *
 * **Mage / Summoner tint:** female listing/filter % uses the paired outfit’s filter key (`130|138` ↔ `133|141`).
 */

import type { OutfitCatalogEntry } from './wikiCatalogTypes'

/** Base Mage outfit primary (male) look type — paired with female id in wiki. */
export const OUTFIT_RARITY_MAGE_PRIMARY_ID = '130'

/** Base Summoner outfit primary (male) look type — paired with female id in wiki. */
export const OUTFIT_RARITY_SUMMONER_PRIMARY_ID = '133'

export function outfitRarityPrimaryLookIdForRow(
  o: Pick<OutfitCatalogEntry, 'male_id' | 'female_id'>,
): string | null {
  const m = o.male_id?.trim()
  if (m) return m
  return o.female_id?.trim() || null
}

export function outfitRarityAllLookIdsForRow(
  o: Pick<OutfitCatalogEntry, 'male_id' | 'female_id'>,
): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of [o.male_id, o.female_id]) {
    const id = raw?.trim()
    if (!id || seen.has(id)) continue
    seen.add(id)
    out.push(id)
  }
  return out
}

/**
 * Pipe-shaped look key for **filter-tier** `rarity_catalog` slugs and bazaar picker (must match DB).
 * One physical id → `id|id` to avoid colliding with exact `id:addon` keys.
 */
export function outfitRarityFilterLookKeyFromWikiRow(
  o: Pick<OutfitCatalogEntry, 'male_id' | 'female_id'>,
): string | null {
  const baseIds = [
    ...new Set(
      [o.male_id, o.female_id].filter((x): x is string => Boolean(x?.trim())),
    ),
  ]
    .map((x) => x.trim())
    .sort((a, b) => {
      const na = Number(a)
      const nb = Number(b)
      if (
        Number.isFinite(na) &&
        Number.isFinite(nb) &&
        String(na) === a &&
        String(nb) === b
      ) {
        return na - nb
      }
      return a.localeCompare(b)
    })
  if (baseIds.length === 0) return null
  if (baseIds.length === 1) return `${baseIds[0]}|${baseIds[0]}`
  return baseIds.join('|')
}

/** Collapse leading zeros on numeric look ids so `0141` matches wiki `141`. */
export function normalizeOutfitLookTypeIdForWikiMatch(raw: string): string {
  const t = raw.trim()
  if (!t) return t
  if (/^\d+$/u.test(t)) {
    const n = Number(t)
    return Number.isFinite(n) && n > 0 ? String(Math.trunc(n)) : t
  }
  return t
}

export function outfitRarityWikiRowForLookTypeId(
  lookTypeId: string,
  wikiOutfits: readonly OutfitCatalogEntry[],
): OutfitCatalogEntry | undefined {
  const id = normalizeOutfitLookTypeIdForWikiMatch(lookTypeId)
  return wikiOutfits.find((w) => {
    const m = normalizeOutfitLookTypeIdForWikiMatch(w.male_id ?? '')
    const f = normalizeOutfitLookTypeIdForWikiMatch(w.female_id ?? '')
    return (m && m === id) || (f && f === id)
  })
}

/**
 * Map any auction/Wiki look key to the canonical **filter-tier** `rarity_catalog` slug (`filterLookKey:tier`).
 */
export function outfitRarityCatalogSlugFromAnyLookKey(
  displayKey: string,
  wikiOutfits: readonly OutfitCatalogEntry[],
): string | null {
  const p = parseOutfitRaritySlug(displayKey)
  if (!p) return null
  const { tier } = p
  const uniqueIds = [...new Set(p.lookTypeIds.map((id) => id.trim()).filter(Boolean))]
  const row =
    uniqueIds.length === 1
      ? outfitRarityWikiRowForLookTypeId(uniqueIds[0], wikiOutfits)
      : wikiOutfits.find((o) => {
          const m = o.male_id?.trim()
          const f = o.female_id?.trim()
          if (!m || !f) return false
          const want = new Set(uniqueIds)
          return want.has(m) && want.has(f) && want.size === uniqueIds.length
        })
  if (!row) return null
  const filterBase = outfitRarityFilterLookKeyFromWikiRow(row)
  if (!filterBase) return null
  return `${filterBase}:${tier}`
}

/**
 * Expands auction listing outfit keys (`lookTypeId:rawType`) to `rarity_catalog` slug keys that actually
 * exist after rebuild: **filter-tier** `filterLookKey:1|2` and **exact** `tintPrimary:0` (see module header).
 *
 * @param listingSex Tibia listing sex: Mage/Summoner tint swaps which **paired** outfit filter key is used
 *                   for addon 0–3 (same rules as {@link outfitFilterCombinedRarityPct}).
 */
export function expandOutfitRarityQueryKeys(
  keys: readonly string[],
  wikiOutfits: readonly OutfitCatalogEntry[],
  listingSex?: string | null,
): string[] {
  const tintGender: 'male' | 'female' =
    listingSex?.trim().toLowerCase() === 'female' ? 'female' : 'male'
  const out = new Set<string>()
  for (const k of keys) {
    if (!k) continue
    const p = parseOutfitRaritySlug(k)
    if (!p) continue

    if (p.lookTypeIds.length > 1) {
      const fk = outfitRarityCatalogSlugFromAnyLookKey(k, wikiOutfits)
      if (fk) out.add(fk)
      continue
    }

    const lookId = p.lookTypeIds[0]!
    const tier = p.tier
    const row = outfitRarityWikiRowForLookTypeId(lookId, wikiOutfits)
    if (!row) continue

    if (tier === 3) {
      const primary = outfitRarityPrimaryLookIdForRow(row)
      if (!primary) continue
      const tintPrimary = outfitRarityTintPrimaryMaleLookId(primary, tintGender)
      const tintRow =
        wikiOutfits.find((o) => outfitRarityPrimaryLookIdForRow(o) === tintPrimary) ?? row
      const filterBase = outfitRarityFilterLookKeyFromWikiRow(tintRow)
      if (!filterBase) continue
      out.add(`${filterBase}:1`)
      out.add(`${filterBase}:2`)
      continue
    }

    if (tier === 1 || tier === 2) {
      const primary = outfitRarityPrimaryLookIdForRow(row)
      if (!primary) continue
      const tintPrimary = outfitRarityTintPrimaryMaleLookId(primary, tintGender)
      const tintRow =
        wikiOutfits.find((o) => outfitRarityPrimaryLookIdForRow(o) === tintPrimary) ?? row
      const filterBase = outfitRarityFilterLookKeyFromWikiRow(tintRow)
      if (!filterBase) continue
      out.add(`${filterBase}:${tier}`)
      continue
    }

    if (tier === 0) {
      const exactSlug = outfitRarityExactCatalogSlugFromLookKey(k, wikiOutfits)
      if (!exactSlug) continue
      const parsed = parseOutfitExactAddonCatalogSlug(exactSlug)
      if (!parsed || parsed.rawAddon !== 0) continue
      const tintPrimary = outfitRarityTintPrimaryMaleLookId(parsed.primary, tintGender)
      out.add(`${tintPrimary}:0`)
      continue
    }
  }
  return [...out]
}

const OUTFIT_EXACT_COLON_SLUG_RE = /^([^|]+):([0-2])$/

/**
 * Parse exact-addon catalog slug: `primary:addon` (`addon` 0–2).
 */
export function parseOutfitExactAddonCatalogSlug(
  slug: string,
): { primary: string; rawAddon: number } | null {
  const t = slug.trim()
  const col = t.match(OUTFIT_EXACT_COLON_SLUG_RE)
  if (col) return { primary: col[1], rawAddon: Number(col[2]) }
  return null
}

/**
 * Canonical **exact-addon** slug for listing `lookTypeId:rawType`. Returns `primary:addon` for `addon` 0–2;
 * `addon` 3 is not a catalog slug (use {@link expandOutfitRarityQueryKeys}).
 */
export function outfitRarityExactCatalogSlugFromLookKey(
  displayKey: string,
  wikiOutfits: readonly OutfitCatalogEntry[],
): string | null {
  const p = parseOutfitRaritySlug(displayKey)
  if (!p) return null
  const rawAddon = p.tier
  if (
    !Number.isInteger(rawAddon) ||
    rawAddon < 0 ||
    rawAddon > 3
  ) {
    return null
  }
  if (rawAddon === 3) return null
  if (p.lookTypeIds.length === 1) {
    const row = outfitRarityWikiRowForLookTypeId(p.lookTypeIds[0], wikiOutfits)
    if (!row) return null
    const primary = outfitRarityPrimaryLookIdForRow(row)
    if (!primary) return null
    return `${primary}:${rawAddon}`
  }
  const want = new Set(p.lookTypeIds)
  const row = wikiOutfits.find((o) => {
    const m = o.male_id?.trim()
    const f = o.female_id?.trim()
    if (!m || !f) return false
    return want.has(m) && want.has(f) && want.size === 2
  })
  if (!row) return null
  const primary = outfitRarityPrimaryLookIdForRow(row)
  if (!primary) return null
  return `${primary}:${rawAddon}`
}

/**
 * DB `auction_outfits.type` values counted toward exact-addon catalog slug `primary:N` (`N` 0–2).
 */
export function auctionOutfitDbTypesForExactAddonCatalog(addon: number): number[] {
  if (addon === 0) return [0]
  if (addon === 1) return [1, 3]
  if (addon === 2) return [2, 3]
  return []
}

/**
 * DB pairs for **`primary:addon`** slugs.
 */
export function outfitRarityUnionDbPairsForExactAddonSlug(
  slug: string,
  wikiOutfits: readonly OutfitCatalogEntry[],
): { lookTypeId: string; type: number }[] {
  const p = parseOutfitExactAddonCatalogSlug(slug)
  if (!p) return []
  const row = outfitRarityWikiRowForLookTypeId(p.primary, wikiOutfits)
  if (!row) return []
  const lookIds = outfitRarityAllLookIdsForRow(row)
  const types = auctionOutfitDbTypesForExactAddonCatalog(p.rawAddon)
  const out: { lookTypeId: string; type: number }[] = []
  const seen = new Set<string>()
  for (const lookTypeId of lookIds) {
    for (const type of types) {
      const pk = `${lookTypeId}\0${type}`
      if (seen.has(pk)) continue
      seen.add(pk)
      out.push({ lookTypeId, type })
    }
  }
  return out
}

/**
 * `(look_type_id, type)` pairs for SQL: character counts as holding the outfit filter if **any** pair
 * matches a row in `auction_outfits` (union across male/female look ids for that wiki outfit row).
 */
export function outfitRarityUnionDbPairsForFilterKey(
  filterKey: string,
  wikiOutfits: readonly OutfitCatalogEntry[],
): { lookTypeId: string; type: number }[] {
  const p = parseOutfitRaritySlug(filterKey)
  if (!p) return []
  const tier = p.tier
  const types = auctionOutfitDbTypesForTierFilter(tier)
  const uniqueIds = [...new Set(p.lookTypeIds.map((id) => id.trim()).filter(Boolean))]
  const row =
    uniqueIds.length === 1
      ? outfitRarityWikiRowForLookTypeId(uniqueIds[0], wikiOutfits)
      : wikiOutfits.find((o) => {
          const m = o.male_id?.trim()
          const f = o.female_id?.trim()
          if (!m || !f) return false
          const want = new Set(uniqueIds)
          return want.has(m) && want.has(f) && want.size === uniqueIds.length
        })
  const lookIds: string[] =
    row != null
      ? outfitRarityAllLookIdsForRow(row)
      : p.lookTypeIds.length === 1
        ? [p.lookTypeIds[0]]
        : [...p.lookTypeIds]
  const out: { lookTypeId: string; type: number }[] = []
  const seen = new Set<string>()
  for (const id of lookIds) {
    for (const t of types) {
      const pk = `${id}\0${t}`
      if (seen.has(pk)) continue
      seen.add(pk)
      out.push({ lookTypeId: id, type: t })
    }
  }
  return out
}

/**
 * `(look_type_id, type)` pairs for any outfit `rarity_catalog` slug: exact-addon `primary:addon`
 * or filter-tier `id|id:tier`.
 */
export function outfitRarityUnionDbPairsForCatalogSlug(
  slug: string,
  wikiOutfits: readonly OutfitCatalogEntry[],
): { lookTypeId: string; type: number }[] {
  if (slug.includes('|')) {
    return outfitRarityUnionDbPairsForFilterKey(slug, wikiOutfits)
  }
  if (parseOutfitExactAddonCatalogSlug(slug)) {
    return outfitRarityUnionDbPairsForExactAddonSlug(slug, wikiOutfits)
  }
  return outfitRarityUnionDbPairsForFilterKey(slug, wikiOutfits)
}

/**
 * Which primary male look id’s population % to use for **tint** (female: swap only Mage vs Summoner).
 */
export function outfitRarityTintPrimaryMaleLookId(
  primaryMaleLookId: string,
  tintGender: 'male' | 'female',
): string {
  if (tintGender !== 'female') return primaryMaleLookId
  if (primaryMaleLookId === OUTFIT_RARITY_MAGE_PRIMARY_ID) return OUTFIT_RARITY_SUMMONER_PRIMARY_ID
  if (primaryMaleLookId === OUTFIT_RARITY_SUMMONER_PRIMARY_ID) return OUTFIT_RARITY_MAGE_PRIMARY_ID
  return primaryMaleLookId
}

/**
 * Raw `auction_outfits.type` values that satisfy a **filter tier** slug segment (0–3).
 * @see module comment for Tibia addon semantics.
 */
export function auctionOutfitDbTypesForTierFilter(tier: number): number[] {
  if (tier === 0) return [0, 1, 2, 3]
  if (tier === 1) return [1, 3]
  if (tier === 2) return [2, 3]
  if (tier === 3) return [3]
  return [tier]
}

/**
 * From counts keyed by actual DB `lookTypeId:type` (type 0–3), build holder counts for each
 * **filter** slug `lookTypeId:tier` (tier meaning “at least this addon set” per Tibia rules).
 */
export function buildOutfitTierHolderMapFromAuctionRawCounts(
  rawActualType: Map<string, number>,
): Map<string, number> {
  const ids = new Set<string>()
  for (const k of rawActualType.keys()) {
    const lastColon = k.lastIndexOf(':')
    if (lastColon > 0) ids.add(k.slice(0, lastColon))
  }
  const out = new Map<string, number>()
  for (const lookTypeId of ids) {
    for (let tier = 0; tier <= 3; tier++) {
      const types = auctionOutfitDbTypesForTierFilter(tier)
      let n = 0
      for (const t of types) {
        n += rawActualType.get(`${lookTypeId}:${t}`) ?? 0
      }
      out.set(`${lookTypeId}:${tier}`, n)
    }
  }
  return out
}

/** Same ordering as bazaar / wiki combined key generation. */
export function canonicalLookKeyFromOutfitRow(o: {
  male_id: string | null
  female_id: string | null
}): string | null {
  const baseIds = [
    ...new Set([o.male_id, o.female_id].filter((x): x is string => Boolean(x))),
  ].sort((a, b) => {
    const na = Number(a)
    const nb = Number(b)
    if (
      Number.isFinite(na) &&
      Number.isFinite(nb) &&
      String(na) === a &&
      String(nb) === b
    ) {
      return na - nb
    }
    return a.localeCompare(b)
  })
  if (baseIds.length === 0) return null
  return baseIds.join('|')
}

/**
 * Parse slug `lookKey:tier` where `lookKey` may contain `|` (e.g. `430|431:0`).
 * Tier is the segment after the **last** `:`.
 */
export function parseOutfitRaritySlug(slug: string): {
  lookTypeIds: string[]
  tier: number
} | null {
  const lastColon = slug.lastIndexOf(':')
  if (lastColon <= 0) return null
  const tier = Number(slug.slice(lastColon + 1))
  if (!Number.isFinite(tier)) return null
  const lookPart = slug.slice(0, lastColon)
  if (!lookPart) return null
  const lookTypeIds = lookPart.includes('|')
    ? lookPart.split('|').filter(Boolean)
    : [lookPart]
  return { lookTypeIds, tier }
}

/** Wiki: which sex each client `look_type_id` belongs to (or both when male_id === female_id). */
export type LookTypeWikiSex = 'male' | 'female' | 'both'

export function lookTypeIdSexFromWikiOutfits(
  outfits: readonly Pick<OutfitCatalogEntry, 'male_id' | 'female_id'>[],
): Map<string, LookTypeWikiSex> {
  const out = new Map<string, LookTypeWikiSex>()
  for (const o of outfits) {
    const male = o.male_id?.trim() || null
    const female = o.female_id?.trim() || null
    if (male && female && male === female) {
      out.set(male, 'both')
    } else {
      if (male) out.set(male, 'male')
      if (female) out.set(female, 'female')
    }
  }
  return out
}

/**
 * Split `auction_outfits`-style counts (`lookTypeId:tier` → holders) into male vs female maps
 * using TibiaWiki ids. Rows whose look type is missing from the wiki are **dropped** (until wiki sync).
 */
export function splitRawOutfitHolderCountsBySex(
  rawIdTierToCount: Map<string, number>,
  wikiOutfits: readonly Pick<OutfitCatalogEntry, 'male_id' | 'female_id'>[],
): { male: Map<string, number>; female: Map<string, number> } {
  const idSex = lookTypeIdSexFromWikiOutfits(wikiOutfits)
  const male = new Map<string, number>()
  const female = new Map<string, number>()
  for (const [key, n] of rawIdTierToCount) {
    const lastColon = key.lastIndexOf(':')
    if (lastColon <= 0) continue
    const lookTypeId = key.slice(0, lastColon)
    const sex = idSex.get(lookTypeId)
    if (sex === 'male') male.set(key, n)
    else if (sex === 'female') female.set(key, n)
    else if (sex === 'both') {
      male.set(key, n)
      female.set(key, n)
    }
  }
  return { male, female }
}

/** Distinct **filter-tier** `filterLookKey:tier` keys for metric `outfit` (trade rows only). */
export function wikiTradeOutfitRaritySlugs(outfits: readonly OutfitCatalogEntry[]): string[] {
  const seen = new Set<string>()
  const rows: string[] = []
  for (const o of outfits) {
    if (o.bought === true) continue
    const filterBase = outfitRarityFilterLookKeyFromWikiRow(o)
    if (!filterBase) continue
    for (let tier = 0; tier <= 3; tier++) {
      const slug = `${filterBase}:${tier}`
      if (seen.has(slug)) continue
      seen.add(slug)
      rows.push(slug)
    }
  }
  return rows
}

/** Exact-addon slugs `primary:0` … `primary:2` for trade wiki rows (listing resolution / SQL helpers). */
export function wikiTradeOutfitExactAddonRaritySlugs(
  outfits: readonly OutfitCatalogEntry[],
): string[] {
  const seen = new Set<string>()
  const rows: string[] = []
  for (const o of outfits) {
    if (o.bought === true) continue
    const primary = outfitRarityPrimaryLookIdForRow(o)
    if (!primary) continue
    for (let raw = 0; raw <= 2; raw++) {
      const slug = `${primary}:${raw}`
      if (seen.has(slug)) continue
      seen.add(slug)
      rows.push(slug)
    }
  }
  return rows
}

/**
 * Slugs persisted in `rarity_catalog` for metric `outfit`: all **filter-tier** keys plus **exact `primary:0`**
 * only (`primary:1` / `primary:2` duplicate filter-tier 1 / 2 holder sets).
 */
export function wikiTradeOutfitRarityCatalogStorageSlugs(
  outfits: readonly OutfitCatalogEntry[],
): string[] {
  const seen = new Set<string>()
  const rows: string[] = []
  for (const s of wikiTradeOutfitRaritySlugs(outfits)) {
    if (seen.has(s)) continue
    seen.add(s)
    rows.push(s)
  }
  for (const s of wikiTradeOutfitExactAddonRaritySlugs(outfits)) {
    const p = parseOutfitExactAddonCatalogSlug(s)
    if (!p || p.rawAddon !== 0) continue
    if (seen.has(s)) continue
    seen.add(s)
    rows.push(s)
  }
  return rows
}

/**
 * Population % used for bazaar outfit picker. `outfitPcts` keys are filter-tier slugs `filterLookKey:tier`.
 */
export function outfitFilterCombinedRarityPct(
  combinedSlug: string,
  outfitPcts: Readonly<Record<string, number>>,
  wikiOutfits: readonly OutfitCatalogEntry[],
  tintGender: 'male' | 'female' = 'male',
): number {
  const p = parseOutfitRaritySlug(combinedSlug)
  if (!p) return 0
  const tier = p.tier
  const uniqueIds = [...new Set(p.lookTypeIds.map((id) => id.trim()).filter(Boolean))]
  const row =
    uniqueIds.length === 1
      ? outfitRarityWikiRowForLookTypeId(uniqueIds[0], wikiOutfits)
      : wikiOutfits.find((o) => {
          const m = o.male_id?.trim()
          const f = o.female_id?.trim()
          if (!m || !f) return false
          const want = new Set(uniqueIds)
          return want.has(m) && want.has(f) && want.size === uniqueIds.length
        })
  if (!row) return 0
  const primary = outfitRarityPrimaryLookIdForRow(row)
  if (!primary) return 0
  const tintPrimary = outfitRarityTintPrimaryMaleLookId(primary, tintGender)
  const tintRow =
    wikiOutfits.find((o) => outfitRarityPrimaryLookIdForRow(o) === tintPrimary) ?? row
  const filterBase = outfitRarityFilterLookKeyFromWikiRow(tintRow)
  if (!filterBase) return 0
  return outfitPcts[`${filterBase}:${tier}`] ?? 0
}

/**
 * Trade outfits whose combined tier-0 population % is at most {@link maxPopulationPct}.
 * {@link tintGender} matches bazaar UI: `male` (default) or `any`/absent uses the male Mage/Summoner mapping; `female` swaps it.
 */
export function tradeWikiOutfitsAtMostCombinedTier0Pct(
  outfits: readonly OutfitCatalogEntry[],
  outfitPcts: Readonly<Record<string, number>>,
  maxPopulationPct: number,
  tintGender: 'male' | 'female' = 'male',
): { maleId: string | null; femaleId: string | null }[] {
  const out: { maleId: string | null; femaleId: string | null }[] = []
  for (const o of outfits) {
    if (o.bought === true) continue
    const filterBase = outfitRarityFilterLookKeyFromWikiRow(o)
    if (!filterBase) continue
    const pct = outfitFilterCombinedRarityPct(`${filterBase}:0`, outfitPcts, outfits, tintGender)
    if (pct <= maxPopulationPct) {
      out.push({
        maleId: o.male_id?.trim() || null,
        femaleId: o.female_id?.trim() || null,
      })
    }
  }
  return out
}
