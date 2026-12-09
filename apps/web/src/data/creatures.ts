/**
 * Creature combat numbers and loot (`creatures.json`, from TibiaWiki; see the data pipeline's
 * `site/write.ts`), by bestiary / bosstiary key. Loaded the first time something asks for it: only creature
 * details and creature filters need it.
 */
import { useEffect, useState } from 'react'
import type { CreatureStats } from '@tibia100/shared/siteData'
import { assetUrl } from '../lib/paths'

export type { CreatureStats }
export { CREATURE_ELEMENTS, type CreatureElement } from '@tibia100/shared/siteData'

export type CreatureStatsMap = Record<string, CreatureStats>

let pending: Promise<CreatureStatsMap> | null = null
let loaded: CreatureStatsMap | null = null

/** The stats if already loaded (filters read this; `useCreatureStats` loads them). */
export const creatureStatsNow = (): CreatureStatsMap | null => loaded

export function loadCreatureStats(): Promise<CreatureStatsMap> {
  pending ??= fetch(assetUrl('data/creatures.json'), { cache: 'no-cache' })
    .then((res) => {
      if (!res.ok) throw new Error(`creatures.json: HTTP ${res.status}`)
      return res.json() as Promise<CreatureStatsMap>
    })
    .then((m) => (loaded = m))
  pending.catch(() => {
    pending = null
  })
  return pending
}

/** The stats, once loaded (null until then, or when `enabled` is false). */
export function useCreatureStats(enabled = true): CreatureStatsMap | null {
  const [stats, setStats] = useState<CreatureStatsMap | null>(loaded)
  useEffect(() => {
    if (!enabled || stats) return
    let live = true
    loadCreatureStats()
      .then((m) => live && setStats(m))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [enabled, stats])
  return enabled ? stats : null
}
