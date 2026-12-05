import {
  bazaarMountRaritySlug,
  bazaarTradeItemKey,
  compareBazaarTradeItemKeys,
  outfitRarityFilterLookKeyFromWikiRow,
} from '@tibia100/shared'
import { filterValidAchievementIds } from '@tibia100/shared/catalog/achievementCatalogLookup'

import { getPublicWikiCatalog } from './publicCatalog'
import type { ItemCatalogEntry, OutfitCatalogEntry } from './types'

export type WikiPickDomain =
  | 'achievements'
  | 'bestiary'
  | 'bosstiary'
  | 'quests'
  | 'mounts'
  | 'store-mounts'
  | 'outfits'
  | 'store-outfits'
  | 'items'

export type WikiPickRow = { id: string; name: string }

export type WikiItemPickResult = {
  items: WikiPickRow[]
  upgradeClassById: Record<string, number | null>
}

const DEFAULT_ITEM_SEARCH_LIMIT = 80

function normQuery(q: string | undefined): string {
  return (q ?? '').trim().toLowerCase()
}

function mountPickRows(store: boolean): WikiPickRow[] {
  const catalog = getPublicWikiCatalog()
  return catalog.mounts
    .filter((m) => (store ? m.bought === true : m.bought !== true))
    .map((m) => {
      const id = bazaarMountRaritySlug(m)
      return id ? { id, name: m.name } : null
    })
    .filter((row): row is WikiPickRow => row != null)
    .sort((a, b) => a.name.localeCompare(b.name))
}

function outfitPickRows(
  outfits: readonly OutfitCatalogEntry[],
  tierLabel: (tier: number) => string,
): WikiPickRow[] {
  if (!outfits.length) return []
  const seen = new Set<string>()
  const rows: WikiPickRow[] = []
  for (const outfit of outfits) {
    const lookKey = outfitRarityFilterLookKeyFromWikiRow(outfit)
    if (!lookKey) continue
    for (let tier = 0; tier <= 3; tier++) {
      const id = `${lookKey}:${tier}`
      if (seen.has(id)) continue
      seen.add(id)
      rows.push({ id, name: `${outfit.name} (${tierLabel(tier)})` })
    }
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name))
}

function filterPickRows(rows: WikiPickRow[], q: string | undefined, limit?: number): WikiPickRow[] {
  const qq = normQuery(q)
  let out = qq
    ? rows.filter(
        (row) =>
          row.name.toLowerCase().includes(qq) || row.id.toLowerCase().includes(qq),
      )
    : rows
  if (limit != null && limit > 0) out = out.slice(0, limit)
  return out
}

function achievementPickRows(
  opts: { q?: string; limit?: number; ids?: string[] },
): WikiPickRow[] {
  const catalog = getPublicWikiCatalog()
  const idSet =
    opts.ids && opts.ids.length > 0
      ? new Set(filterValidAchievementIds(catalog, opts.ids))
      : null
  let rows = catalog.achievements
    .map((a) => {
      const id = a.achievementId?.trim()
      return id ? { id, name: a.name } : null
    })
    .filter((row): row is WikiPickRow => row != null)
  if (idSet) {
    rows = rows.filter((row) => idSet.has(row.id))
  }
  return filterPickRows(rows, opts.q, opts.limit)
}

function catalogSlugPickRows(
  rows: readonly { slug: string; name: string }[],
  opts: { q?: string; limit?: number; ids?: string[] },
): WikiPickRow[] {
  const idSet =
    opts.ids && opts.ids.length > 0 ? new Set(opts.ids.map((s) => s.trim())) : null
  let mapped = rows.map((row) => ({ id: row.slug, name: row.name }))
  if (idSet) {
    mapped = mapped.filter((row) => idSet.has(row.id))
  }
  return filterPickRows(mapped, opts.q, opts.limit)
}

function searchItemPicks(opts: {
  q?: string
  limit?: number
  ids?: string[]
}): WikiItemPickResult {
  const catalog = getPublicWikiCatalog()
  const limit = opts.limit ?? DEFAULT_ITEM_SEARCH_LIMIT
  const qq = normQuery(opts.q)
  const idSet =
    opts.ids && opts.ids.length > 0 ? new Set(opts.ids.map((s) => s.trim())) : null

  if (!qq && !idSet) {
    return { items: [], upgradeClassById: Object.create(null) }
  }

  const items: WikiPickRow[] = []
  const upgradeClassById: Record<string, number | null> = Object.create(null)

  const consider = (row: ItemCatalogEntry) => {
    const id = bazaarTradeItemKey(row)
    if (!id) return
    if (idSet && !idSet.has(id)) return
    if (
      qq &&
      !row.name.toLowerCase().includes(qq) &&
      !id.includes(qq) &&
      !(row.actualname?.toLowerCase().includes(qq) ?? false)
    ) {
      return
    }
    items.push({ id, name: row.name })
    upgradeClassById[id] = row.upgradeclass
  }

  if (idSet && !qq) {
    for (const row of catalog.items) {
      if (idSet.has(bazaarTradeItemKey(row) ?? '')) consider(row)
    }
  } else {
    for (const row of catalog.items) {
      consider(row)
      if (!idSet && items.length >= limit) break
    }
  }

  items.sort((a, b) =>
    idSet ? compareBazaarTradeItemKeys(a.id, b.id) : a.name.localeCompare(b.name),
  )
  return {
    items: idSet ? items : items.slice(0, limit),
    upgradeClassById,
  }
}

export function searchWikiPicks(
  domain: WikiPickDomain,
  opts: {
    q?: string
    limit?: number
    ids?: string[]
    outfitTierLabel?: (tier: number) => string
  } = {},
): WikiPickRow[] | WikiItemPickResult {
  if (domain === 'items') {
    return searchItemPicks(opts)
  }

  const catalog = getPublicWikiCatalog()
  const tierLabel = opts.outfitTierLabel ?? ((tier: number) => String(tier))

  switch (domain) {
    case 'achievements':
      return achievementPickRows(opts)
    case 'bestiary':
      return catalogSlugPickRows(catalog.bestiary, opts)
    case 'bosstiary':
      return catalogSlugPickRows(catalog.bosstiary, opts)
    case 'quests':
      return catalogSlugPickRows(catalog.quests, opts)
    case 'mounts':
      return filterPickRows(mountPickRows(false), opts.q, opts.limit)
    case 'store-mounts':
      return filterPickRows(mountPickRows(true), opts.q, opts.limit)
    case 'outfits':
      return filterPickRows(
        outfitPickRows(
          catalog.outfits.filter((o) => o.bought !== true),
          tierLabel,
        ),
        opts.q,
        opts.limit,
      )
    case 'store-outfits':
      return filterPickRows(
        outfitPickRows(
          catalog.outfits.filter((o) => o.bought === true),
          tierLabel,
        ),
        opts.q,
        opts.limit,
      )
    default: {
      const _x: never = domain
      return _x
    }
  }
}

export function wikiItemUpgradeClassByClientId(
  ids: readonly string[],
): Record<string, number | null> {
  const wanted = new Set(ids.map((id) => id.trim()).filter(Boolean))
  if (wanted.size === 0) return Object.create(null)
  const out: Record<string, number | null> = Object.create(null)
  for (const row of getPublicWikiCatalog().items) {
    const id = bazaarTradeItemKey(row)
    if (id && wanted.has(id)) out[id] = row.upgradeclass
  }
  return out
}

let itemNameByClientId: Map<string, string> | undefined

function itemNameByClientIdIndex(): Map<string, string> {
  if (!itemNameByClientId) {
    itemNameByClientId = new Map()
    for (const row of getPublicWikiCatalog().items) {
      const id = bazaarTradeItemKey(row)
      if (!id || itemNameByClientId.has(id)) continue
      itemNameByClientId.set(id, row.name)
    }
  }
  return itemNameByClientId
}

/** TibiaWiki display names keyed by client object id (`auction_items.item_key`). */
export function wikiItemNamesByClientId(ids: readonly string[]): Record<string, string> {
  const idx = itemNameByClientIdIndex()
  const out: Record<string, string> = Object.create(null)
  for (const raw of ids) {
    const id = raw.trim()
    if (!id) continue
    const name = idx.get(id)
    if (name) out[id] = name
  }
  return out
}
