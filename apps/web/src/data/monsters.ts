/**
 * Monster combat numbers and loot (`monsters.json`, from TibiaWiki; see the data pipeline's
 * `site/write.ts`), by bestiary / bosstiary key. Loaded the first time something asks for it: only monster
 * details and monster filters need it.
 */
import { useEffect, useState } from 'react'
import type { MonsterStats } from '@tibia100/shared/siteData'
import { assetUrl } from '../lib/paths'

export type { MonsterStats }
export { MONSTER_ELEMENTS, type MonsterElement } from '@tibia100/shared/siteData'

export type MonsterStatsMap = Record<string, MonsterStats>

let pending: Promise<MonsterStatsMap> | null = null
let loaded: MonsterStatsMap | null = null

/** The stats if already loaded (filters read this; `useMonsterStats` loads them). */
export const monsterStatsNow = (): MonsterStatsMap | null => loaded

export function loadMonsterStats(): Promise<MonsterStatsMap> {
  pending ??= fetch(assetUrl('data/monsters.json'), { cache: 'no-cache' })
    .then((res) => {
      if (!res.ok) throw new Error(`monsters.json: HTTP ${res.status}`)
      return res.json() as Promise<MonsterStatsMap>
    })
    .then((m) => (loaded = m))
  pending.catch(() => {
    pending = null
  })
  return pending
}

/** The stats, once loaded (null until then, or when `enabled` is false). */
export function useMonsterStats(enabled = true): MonsterStatsMap | null {
  const [stats, setStats] = useState<MonsterStatsMap | null>(loaded)
  useEffect(() => {
    if (!enabled || stats) return
    let live = true
    loadMonsterStats()
      .then((m) => live && setStats(m))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [enabled, stats])
  return enabled ? stats : null
}
