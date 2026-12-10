/**
 * Where a character's score falls among every bazaar character's (`scores.parquet`, see
 * `@tibia100/shared/scoreTable`): one small row read per combination of counted categories.
 */
import { useEffect, useState } from 'react'
import { completionRatio, SAMPLE_PARTS } from '@tibia100/shared/completion'
import { maxParts } from '@tibia100/shared/scoreMax'
import { percentileAt, scoreTableKey } from '@tibia100/shared/scoreTable'
import type { Completion } from '../lib/completion'
import { checkedTable } from './bazaarFiles'
import type { Catalog } from './catalog'
import { useCatalogState } from './CatalogProvider'

const rows = new Map<string, Promise<number[] | null>>()

function thresholds(catalog: Catalog, key: number): Promise<number[] | null> {
  if (!catalog.files?.scores) return Promise.resolve(null)
  const id = `${catalog.version}/${key}`
  let row = rows.get(id)
  if (!row) {
    row = checkedTable(catalog, 'scores')
      .then((t) => t.lookup('key', key, ['thresholds']))
      .then((r) => (r ? (JSON.parse(String(r.values.thresholds)) as number[]) : null))
    row.catch(() => rows.delete(id))
    rows.set(id, row)
  }
  return row
}

/**
 * Share of bazaar characters (0..100) with a lower score over the same categories, Echo Wardens
 * left out on both sides (auctions don't show them). Null without a score or data.
 */
export async function scorePercentile(
  catalog: Catalog,
  c: Pick<Completion, 'have' | 'parts' | 'resets'>,
  load: (catalog: Catalog, key: number) => Promise<number[] | null> = thresholds,
): Promise<number | null> {
  const key = scoreTableKey(c.parts, c.resets)
  if (key == null) return null
  const ks = c.parts.filter((k) => SAMPLE_PARTS.includes(k))
  const score = completionRatio(c.have, maxParts(catalog, c.resets), ks)
  if (score <= 0) return null
  const t = await load(catalog, key)
  return t ? percentileAt(t, score) : null
}

/** {@link scorePercentile}, null while it loads or when it fails. */
export function useScorePercentile(c: Completion): number | null {
  const { catalog } = useCatalogState()
  const [pct, setPct] = useState<{ id: string; value: number | null } | null>(null)
  const ks = c.parts.filter((k) => SAMPLE_PARTS.includes(k))
  const id = catalog ? `${catalog.version}|${c.resets}|${ks.map((k) => `${k}:${c.have[k]}`).join(',')}` : ''
  useEffect(() => {
    if (!catalog) return
    let live = true
    scorePercentile(catalog, c).then(
      (value) => live && setPct({ id, value }),
      () => live && setPct({ id, value: null }),
    )
    return () => {
      live = false
    }
    // `id` holds everything the percentile depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])
  return pct?.id === id ? pct.value : null
}
