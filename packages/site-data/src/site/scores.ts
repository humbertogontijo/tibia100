/**
 * The score rows, whole: the average bazaar character (`scoreAverage`) and the percentile table
 * (`scores.parquet`), over every eligible auction (see `scoreTable.ts`). A category an auction's
 * page doesn't show (a null count) leaves that auction out of its average and of every ranking
 * that counts it.
 */
import { COMPLETION_PARTS, type PartKey } from '@tibia100/shared/completion'
import { maxParts, type MaxCatalog } from '@tibia100/shared/scoreMax'
import { percentileThresholds, scoreTableKeys, type ScoreRow } from '@tibia100/shared/scoreTable'
import type { SiteCatalog } from '@tibia100/shared/siteData'

/** Per category, each row's capped share of `max` (NaN where the row has no count). */
function shares(rows: readonly ScoreRow[], max: Record<PartKey, number>): Float64Array[] {
  return COMPLETION_PARTS.map((k, i) => {
    const out = new Float64Array(rows.length)
    rows.forEach((row, r) => {
      const v = row[i]
      out[r] = v == null ? NaN : max[k] > 0 ? Math.min(1, v / max[k]) : 0
    })
    return out
  })
}

/** Per category, the mean capped share over the rows that have it (no quest resets). */
export function scoreAverage(catalog: MaxCatalog, rows: readonly ScoreRow[]): SiteCatalog['scoreAverage'] {
  const out: Partial<Record<PartKey, number>> = {}
  shares(rows, maxParts(catalog)).forEach((col, i) => {
    let sum = 0
    let n = 0
    for (const x of col) if (!Number.isNaN(x)) (sum += x), n++
    if (n) out[COMPLETION_PARTS[i]!] = sum / n
  })
  return { n: rows.length, shares: out }
}

/**
 * Every combination's key and percentile thresholds, sorted by key; none for a combination no row
 * has every count of. A score is `completionRatio`: the mean share over the counted categories that
 * have something to have (summed in the same order, so it matches to the last bit or near it;
 * `percentileAt` allows for that).
 */
export function scoreTable(catalog: MaxCatalog, rows: readonly ScoreRow[]): { key: number; thresholds: number[] }[] {
  const byResets = [false, true].map((resets) => {
    const max = maxParts(catalog, resets)
    return { max, cols: shares(rows, max) }
  })
  const out: { key: number; thresholds: number[] }[] = []
  for (const { key, parts, resets } of scoreTableKeys()) {
    const { max, cols } = byResets[resets ? 1 : 0]!
    const live = COMPLETION_PARTS.flatMap((k, i) => (parts.includes(k) && max[k] > 0 ? [cols[i]!] : []))
    const scores: number[] = []
    for (let r = 0; r < rows.length; r++) {
      let sum = 0
      for (const col of live) sum += col[r]! / live.length
      if (!Number.isNaN(sum)) scores.push(sum)
    }
    if (scores.length) out.push({ key, thresholds: percentileThresholds(scores.sort((a, b) => a - b)) })
  }
  return out.sort((a, b) => a.key - b.key)
}
