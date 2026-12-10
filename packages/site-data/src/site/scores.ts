/**
 * The score sample, whole: the average bazaar character (`scoreAverage`) and the percentile table
 * (`scores.parquet`), both over every eligible auction (see `scoreTable.ts`).
 */
import { completionRatio, SAMPLE_PARTS, type PartKey } from '@tibia100/shared/completion'
import { maxParts, type MaxCatalog } from '@tibia100/shared/scoreMax'
import { percentileThresholds, sampleParts, scoreTableKeys } from '@tibia100/shared/scoreTable'
import type { SiteCatalog } from '@tibia100/shared/siteData'

/** Per category, the mean of every row's capped share of the maximum (no quest resets). */
export function scoreAverage(catalog: MaxCatalog, rows: readonly number[][]): SiteCatalog['scoreAverage'] {
  const max = maxParts(catalog)
  const shares: Partial<Record<PartKey, number>> = {}
  SAMPLE_PARTS.forEach((k, i) => {
    let sum = 0
    if (max[k] > 0) for (const row of rows) sum += Math.min(1, (row[i] ?? 0) / max[k])
    shares[k] = rows.length ? sum / rows.length : 0
  })
  return { n: rows.length, shares }
}

/** Every combination's key and percentile thresholds, sorted by key. */
export function scoreTable(catalog: MaxCatalog, rows: readonly number[][]): { key: number; thresholds: number[] }[] {
  const parts = rows.map(sampleParts)
  const maxes = [maxParts(catalog, false), maxParts(catalog, true)]
  const scores = new Float64Array(rows.length)
  return scoreTableKeys()
    .map(({ key, parts: ks, resets }) => {
      const max = maxes[resets ? 1 : 0]!
      for (let r = 0; r < parts.length; r++) scores[r] = completionRatio(parts[r]!, max, ks)
      return { key, thresholds: percentileThresholds([...scores].sort((a, b) => a - b)) }
    })
    .sort((a, b) => a.key - b.key)
}
