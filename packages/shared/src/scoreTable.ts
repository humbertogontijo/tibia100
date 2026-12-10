/**
 * Where a score falls among bazaar characters' (`scores.parquet`, see `siteData.ts`). The site data
 * build scores every eligible auction for every combination of counted categories and quest resets,
 * and keeps per combination the 100 thresholds a whole-percent percentile needs; the site reads the
 * one row for its combination and looks the score up. Same answer as ranking against every row:
 * `Math.round(100 * below / n)` where `below` is how many scored lower.
 */
import { SAMPLE_PARTS, type CompletionParts, type PartKey } from './completion'

/**
 * A combination's row key: the counted sample categories as a bitmask over `SAMPLE_PARTS`, plus 256
 * with quest resets. Null when none of them counts (Echo Wardens alone: auctions don't show them).
 */
export function scoreTableKey(parts: readonly PartKey[], resets: boolean): number | null {
  let mask = 0
  SAMPLE_PARTS.forEach((k, i) => {
    if (parts.includes(k)) mask |= 1 << i
  })
  return mask ? mask + (resets ? 1 << SAMPLE_PARTS.length : 0) : null
}

/** Every key, with the categories and resets it stands for. */
export function scoreTableKeys(): { key: number; parts: PartKey[]; resets: boolean }[] {
  const out: { key: number; parts: PartKey[]; resets: boolean }[] = []
  for (const resets of [false, true]) {
    for (let mask = 1; mask < 1 << SAMPLE_PARTS.length; mask++) {
      const parts = SAMPLE_PARTS.filter((_, i) => mask & (1 << i))
      out.push({ key: scoreTableKey(parts, resets)!, parts, resets })
    }
  }
  return out
}

/** A score sample row (counts in `SAMPLE_PARTS` order) as the parts a score is computed from. */
export function sampleParts(row: readonly number[]): CompletionParts {
  const p = { achievements: 0, charm: 0, boss: 0, animus: 0, echo: 0, outfits: 0, mounts: 0, quests: 0, titles: 0 }
  SAMPLE_PARTS.forEach((k, i) => (p[k] = row[i] ?? 0))
  return p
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
