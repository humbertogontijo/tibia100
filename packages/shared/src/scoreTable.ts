/**
 * Where a score falls among bazaar characters' (`scores.parquet`, see `siteData.ts`). The site data
 * build scores every eligible auction for every combination of counted categories and quest resets,
 * and keeps per combination the 100 thresholds a whole-percent percentile needs; the site reads the
 * one row for its combination and looks the score up. Same answer as ranking against every row:
 * `Math.round(100 * below / n)` where `below` is how many scored lower.
 */
import { COMPLETION_PARTS, type CompletionParts, type PartKey } from './completion'

/**
 * One eligible auction's counts in `COMPLETION_PARTS` order. Null where the auction's page doesn't
 * show the category (Echo Wardens, on auctions not yet refilled with that column): the auction
 * then stays out of every ranking that counts it.
 */
export type ScoreRow = (number | null)[]

/** A combination's row key: the counted categories as a bitmask over `COMPLETION_PARTS`, plus 512
 * with quest resets. Null when none counts. */
export function scoreTableKey(parts: readonly PartKey[], resets: boolean): number | null {
  let mask = 0
  COMPLETION_PARTS.forEach((k, i) => {
    if (parts.includes(k)) mask |= 1 << i
  })
  return mask ? mask + (resets ? 1 << COMPLETION_PARTS.length : 0) : null
}

/** Every key, with the categories and resets it stands for. */
export function scoreTableKeys(): { key: number; parts: PartKey[]; resets: boolean }[] {
  const out: { key: number; parts: PartKey[]; resets: boolean }[] = []
  for (const resets of [false, true]) {
    for (let mask = 1; mask < 1 << COMPLETION_PARTS.length; mask++) {
      const parts = COMPLETION_PARTS.filter((_, i) => mask & (1 << i))
      out.push({ key: scoreTableKey(parts, resets)!, parts, resets })
    }
  }
  return out
}

/** A score row as the parts a score is computed from (a missing count as 0). */
export function rowParts(row: ScoreRow): CompletionParts {
  return Object.fromEntries(COMPLETION_PARTS.map((k, i) => [k, row[i] ?? 0])) as CompletionParts
}

/** Above every score (scores are at most 1): a percentile no score reaches. */
const UNREACHED = 2
/** Thresholds are kept to 9 decimals (short JSON); a score this close to one is the same score. */
const EPSILON = 1e-9

/**
 * From the scores sorted ascending, `t[p - 1]` for p = 1..100: the percentile is at least p exactly
 * when the score is above it. `round(100 * below / n) >= p` ⟺ `below >= ceil((2p - 1) n / 200)`, and
 * at least b scores are below s ⟺ the b-th lowest is below s.
 */
export function percentileThresholds(sorted: readonly number[]): number[] {
  const n = sorted.length
  return Array.from({ length: 100 }, (_, i) => {
    const b = Math.ceil(((2 * (i + 1) - 1) * n) / 200)
    return b >= 1 && b <= n ? Number(sorted[b - 1]!.toFixed(9)) : UNREACHED
  })
}

/** The whole-percent percentile of `score` from {@link percentileThresholds}. */
export function percentileAt(thresholds: readonly number[], score: number): number {
  let p = 0
  while (p < thresholds.length && thresholds[p]! + EPSILON < score) p++
  return p
}
