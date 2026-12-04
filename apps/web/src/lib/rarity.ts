export type Tier = 'legendary' | 'epic' | 'rare' | 'uncommon' | 'common' | 'unknown'

export const TIERS: Exclude<Tier, 'unknown'>[] = ['legendary', 'epic', 'rare', 'uncommon', 'common']

export const TIER_LABEL: Record<Tier, string> = {
  legendary: 'Legendary',
  epic: 'Epic',
  rare: 'Rare',
  uncommon: 'Uncommon',
  common: 'Common',
  unknown: 'No data',
}

/** Upper bound (exclusive, % of characters) for each tier. */
export const TIER_MAX_PCT: Record<Exclude<Tier, 'unknown' | 'common'>, number> = {
  legendary: 0.1,
  epic: 1,
  rare: 5,
  uncommon: 25,
}

export function tierOf(pct: number | null): Tier {
  if (pct == null || !Number.isFinite(pct)) return 'unknown'
  if (pct < TIER_MAX_PCT.legendary) return 'legendary'
  if (pct < TIER_MAX_PCT.epic) return 'epic'
  if (pct < TIER_MAX_PCT.rare) return 'rare'
  if (pct < TIER_MAX_PCT.uncommon) return 'uncommon'
  return 'common'
}

export function formatPct(pct: number | null): string {
  if (pct == null || !Number.isFinite(pct)) return '—'
  if (pct === 0) return '0%'
  if (pct < 0.01) return '<0.01%'
  if (pct < 1) return `${pct.toFixed(2)}%`
  if (pct < 10) return `${pct.toFixed(1)}%`
  return `${Math.round(pct)}%`
}

/** "1 in 3,412" style phrasing for small percentages. */
export function oneIn(pct: number | null): string | null {
  if (pct == null || pct <= 0 || pct >= 50) return null
  const n = Math.round(100 / pct)
  return `1 in ${n.toLocaleString()}`
}
