/**
 * Global point statistics from merged Char Bazaar auction + Tibia profile snapshot columns.
 * Used by a scheduled worker and UI tier labels — not to be conflated with `rarity_catalog` slug %.
 *
 * Cohort: merged official columns only; compendium / user-pasted inputs are not used
 * as sources for the numeric point columns (see `rebuildPointStats` in @tibia100/db).
 */
export const POINT_STAT_METRICS = [
  'achievement',
  'hunting_task',
  'charm_total',
  'boss',
  'animus',
  'gems',
] as const

export type PointStatMetric = (typeof POINT_STAT_METRICS)[number]

/**
 * Rarity-style tier for point totals from global "share" (% of the cohort with value
 * at or above yours). Wider cutoffs than `BAZAAR_RARITY_THRESHOLDS` (see web mapping).
 */
export const POINT_STAT_RARITY_TIER = [
  'mythic',
  'rare',
  'uncommon',
  'common',
  'floor',
] as const
export type PointStatRarityTier = (typeof POINT_STAT_RARITY_TIER)[number]

/**
 * Inclusive max share (%) for each tier when ordered by exclusivity: lower share
 * = higher tier. Values above the last max are "floor".
 */
export const POINT_STAT_TIER_MAX_SHARE = {
  mythic: 1,
  rare: 5,
  uncommon: 20,
  common: 50,
} as const

/**
 * @param share — percent of the global cohort with merged value at or above this
 *   character’s value. Null when the merged stat is missing.
 */
export function pointStatShareToTier(share: number | null | undefined): PointStatRarityTier | null {
  if (share == null || !Number.isFinite(share)) return null
  if (share <= POINT_STAT_TIER_MAX_SHARE.mythic) return 'mythic'
  if (share <= POINT_STAT_TIER_MAX_SHARE.rare) return 'rare'
  if (share <= POINT_STAT_TIER_MAX_SHARE.uncommon) return 'uncommon'
  if (share <= POINT_STAT_TIER_MAX_SHARE.common) return 'common'
  return 'floor'
}

/**
 * Single scalar for "gems" ranking: total gem count (lesser + regular + greater).
 */
export function pointStatGemsComposite(
  gemLesser: number | null | undefined,
  gemRegular: number | null | undefined,
  gemGreater: number | null | undefined,
): number | null {
  if (gemLesser == null && gemRegular == null && gemGreater == null) return null
  return (gemLesser ?? 0) + (gemRegular ?? 0) + (gemGreater ?? 0)
}
