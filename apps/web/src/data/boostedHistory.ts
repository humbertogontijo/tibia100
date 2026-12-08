/**
 * Boosted creature and boss history, recorded by the Tibia100 Worker's cron after each server
 * save (apps/observer-proxy/src/boosted.ts).
 */
import { useEffect, useState } from 'react'
import { WORKER_URL } from '../lib/worker'

export type BoostedDay = { date: string; creature: string | null; boss: string | null }

async function fetchHistory(): Promise<BoostedDay[]> {
  const res = await fetch(`${WORKER_URL}/boosted/history`)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const body = (await res.json()) as unknown
  if (!Array.isArray(body)) return []
  return body.filter((d): d is BoostedDay => !!d && typeof (d as BoostedDay).date === 'string')
}

export function useBoostedHistory(): { days: BoostedDay[] | null; failed: boolean } {
  const [state, setState] = useState<{ days: BoostedDay[] | null; failed: boolean }>({ days: null, failed: false })
  useEffect(() => {
    let live = true
    fetchHistory().then(
      (days) => live && setState({ days, failed: false }),
      () => live && setState({ days: [], failed: true }),
    )
    return () => {
      live = false
    }
  }, [])
  return state
}

/** How often each name was boosted and when last, from a history (oldest first). */
export function boostTally(days: BoostedDay[], kind: 'creature' | 'boss'): Map<string, { n: number; last: string }> {
  const out = new Map<string, { n: number; last: string }>()
  for (const d of days) {
    const name = d[kind]
    if (!name) continue
    const prev = out.get(name)
    out.set(name, { n: (prev?.n ?? 0) + 1, last: d.date > (prev?.last ?? '') ? d.date : prev!.last })
  }
  return out
}
