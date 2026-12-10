/**
 * Today's boosted monster and boss, from TibiaData (they change at server save). Cached in
 * sessionStorage per day so navigating around doesn't refetch.
 */
import { useEffect, useState } from 'react'
import { fetchBoosted, type Boosted } from '@tibia100/tibiadata'

export type { Boosted }

const KEY = 'tibia100.boosted'

/** The Tibia "day" starts at server save (10:00 CET/CEST); close enough to key the cache on. */
function dayKey(now = new Date()): string {
  const shifted = new Date(now.getTime() - 8 * 3600_000)
  return shifted.toISOString().slice(0, 10)
}

let pending: Promise<Boosted> | null = null

export function loadBoosted(): Promise<Boosted> {
  try {
    const cached = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as { day: string; value: Boosted } | null
    if (cached?.day === dayKey()) return Promise.resolve(cached.value)
  } catch {
    /* storage blocked */
  }
  pending ??= fetchBoosted().then((value) => {
    if (value.creature || value.boss) {
      try {
        sessionStorage.setItem(KEY, JSON.stringify({ day: dayKey(), value }))
      } catch {
        /* storage blocked */
      }
    }
    return value
  })
  pending.catch(() => {
    pending = null
  })
  return pending
}

export function useBoosted(): Boosted | null {
  const [value, setValue] = useState<Boosted | null>(null)
  useEffect(() => {
    let live = true
    loadBoosted()
      .then((v) => live && setValue(v))
      .catch(() => live && setValue({ creature: null, boss: null }))
    return () => {
      live = false
    }
  }, [])
  return value
}
