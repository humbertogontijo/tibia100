/**
 * Today's boosted creature and boss, from TibiaData (they change at server save). Cached in
 * sessionStorage per day so navigating around doesn't refetch.
 */
import { useEffect, useState } from 'react'

export type Boosted = { creature: string | null; boss: string | null }

const KEY = 'tibia100.boosted'

/** The Tibia "day" starts at server save (10:00 CET/CEST); close enough to key the cache on. */
function dayKey(now = new Date()): string {
  const shifted = new Date(now.getTime() - 8 * 3600_000)
  return shifted.toISOString().slice(0, 10)
}

let pending: Promise<Boosted> | null = null

async function fetchBoosted(): Promise<Boosted> {
  const get = async (url: string) => {
    const res = await fetch(url)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return (await res.json()) as Record<string, unknown>
  }
  const [creatures, bosses] = await Promise.allSettled([
    get('https://api.tibiadata.com/v4/creatures'),
    get('https://api.tibiadata.com/v4/boostablebosses'),
  ])
  const nameOf = (r: PromiseSettledResult<Record<string, unknown>>, list: string) => {
    if (r.status !== 'fulfilled') return null
    const boosted = (r.value[list] as { boosted?: { name?: unknown } } | undefined)?.boosted
    return typeof boosted?.name === 'string' && boosted.name ? boosted.name : null
  }
  return { creature: nameOf(creatures, 'creatures'), boss: nameOf(bosses, 'boostable_bosses') }
}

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
