import { fmt, labels, t } from '../i18n'

/** `mythic`: nobody in the bazaar sample has it (no data, or 0%): rarer than legendary. */
export type Tier = 'mythic' | 'legendary' | 'epic' | 'rare' | 'uncommon' | 'common'

export const TIERS: Tier[] = ['mythic', 'legendary', 'epic', 'rare', 'uncommon', 'common']

export const TIER_LABEL: Record<Tier, string> = labels({
  mythic: 'tier.mythic',
  legendary: 'tier.legendary',
  epic: 'tier.epic',
  rare: 'tier.rare',
  uncommon: 'tier.uncommon',
  common: 'tier.common',
})

/** Upper bound (exclusive, % of characters) for each tier. */
export const TIER_MAX_PCT: Record<Exclude<Tier, 'mythic' | 'common'>, number> = {
  legendary: 0.1,
  epic: 1,
  rare: 5,
  uncommon: 25,
}

export function tierOf(pct: number | null): Tier {
  if (pct == null || !Number.isFinite(pct) || pct === 0) return 'mythic'
  if (pct < TIER_MAX_PCT.legendary) return 'legendary'
  if (pct < TIER_MAX_PCT.epic) return 'epic'
  if (pct < TIER_MAX_PCT.rare) return 'rare'
  if (pct < TIER_MAX_PCT.uncommon) return 'uncommon'
  return 'common'
}

export function formatPct(pct: number | null): string {
  if (pct == null || !Number.isFinite(pct)) return '—'
  if (pct === 0) return '0%'
  if (pct < 0.01) return `<${fmt(0.01)}%`
  if (pct < 1) return `${fmt(pct, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`
  if (pct < 10) return `${fmt(pct, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`
  return `${Math.round(pct)}%`
}

/** "1 in 3,412" style phrasing for small percentages. */
export function oneIn(pct: number | null): string | null {
  if (pct == null || pct <= 0 || pct >= 50) return null
  const n = Math.round(100 / pct)
  return t('rarity.oneIn', { n })
}
