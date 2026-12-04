/**
 * Global rarity styling (population % of characters holding a catalog entry).
 * Lower % = rarer. Thresholds aligned with core/web bazaarRarityStyle.
 */
export const BAZAAR_RARITY_THRESHOLDS = {
  mythicMaxPopulationPct: 0.05,
  rareMaxPopulationPct: 0.35,
  uncommonMaxPopulationPct: 4,
} as const

export type BazaarVisualTier = 0 | 1 | 2 | 3 | 4

function tierOf(populationPct: number | null | undefined): BazaarVisualTier {
  if (populationPct == null || !Number.isFinite(populationPct)) return 0
  const { mythicMaxPopulationPct, rareMaxPopulationPct, uncommonMaxPopulationPct } =
    BAZAAR_RARITY_THRESHOLDS
  if (populationPct <= mythicMaxPopulationPct) return 4
  if (populationPct <= rareMaxPopulationPct) return 3
  if (populationPct <= uncommonMaxPopulationPct) return 2
  return 1
}

export function bazaarRarityTier(populationPct: number | null | undefined): BazaarVisualTier {
  return tierOf(populationPct)
}

export function bazaarRarityTableRowClass(populationPct: number | null | undefined): string {
  switch (tierOf(populationPct)) {
    case 4:
      return 'rarity-row tier-mythic'
    case 3:
      return 'rarity-row tier-rare'
    case 2:
      return 'rarity-row tier-uncommon'
    default:
      return 'rarity-row'
  }
}

export function bazaarRarityTextClass(populationPct: number | null | undefined): string {
  switch (tierOf(populationPct)) {
    case 4:
      return 'rarity-text tier-mythic'
    case 3:
      return 'rarity-text tier-rare'
    case 2:
      return 'rarity-text tier-uncommon'
    default:
      return 'rarity-text'
  }
}

export function formatPopulationPct(pct: number | null | undefined): string {
  if (pct == null || !Number.isFinite(pct)) return '—'
  if (pct < 0.01) return '<0.01%'
  if (pct < 1) return `${pct.toFixed(2)}%`
  return `${pct.toFixed(1)}%`
}