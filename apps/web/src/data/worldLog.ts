/**
 * The world log's days: events, raids and mini world changes Observer reported to anyone's poll
 * through the Worker (`/api/v1.0/Shared/allNotificationsLog`, apps/worker/src/observer/worldLog.ts),
 * for the days past (the calendar). Today's reach the site merged into Observer's answer (see the
 * engine), not from here.
 */
import { useEffect, useState } from 'react'
import { OBSERVER_API_VERSION, type EventNotification, type MiniWorldChangeNotification, type RaidAnnouncementNotification } from '@tibia100/tibia-observer'
import { WORKER_URL } from '../lib/worker'
import { lastServerSaveMs, serverParts } from '../lib/monsterChecks'

export type LogEntry =
  | { day: string; kind: 'event'; world: ''; id: string; data: EventNotification; firstSeen: string; lastSeen: string }
  | { day: string; kind: 'raid'; world: string; id: string; data: RaidAnnouncementNotification[]; firstSeen: string; lastSeen: string }
  | { day: string; kind: 'mwc'; world: string; id: string; data: MiniWorldChangeNotification; firstSeen: string; lastSeen: string }

/** How often a range that includes today is read again. */
const REFRESH_MS = 2 * 60_000

const pad = (n: number) => String(n).padStart(2, '0')
export const ymd = (d: { year: number; month: number; day: number }) => `${d.year}-${pad(d.month)}-${pad(d.day)}`

/** Today's server day, YYYY-MM-DD. */
export const serverToday = (nowMs = Date.now()) => ymd(serverParts(lastServerSaveMs(nowMs)))

const cache = new Map<string, { at: number; entries: Promise<LogEntry[]> }>()

function load(url: string, maxAge: number): Promise<LogEntry[]> {
  const hit = cache.get(url)
  if (hit && Date.now() - hit.at < maxAge) return hit.entries
  const entries = fetch(url)
    .then((res) => (res.ok ? (res.json() as Promise<{ entries: LogEntry[] }>) : { entries: [] }))
    .then((r) => r.entries ?? [])
  entries.catch(() => cache.delete(url))
  cache.set(url, { at: Date.now(), entries })
  return entries
}

/**
 * The log for server days `from`..`to` (YYYY-MM-DD): every event, and `world`'s raids and mini
 * world changes. Empty until loaded and when the Worker can't be reached. Read again every couple
 * of minutes while the range includes today.
 */
export function useWorldLog(from: string, to: string, world?: string | null): LogEntry[] {
  const url = `${WORKER_URL}/api/v${OBSERVER_API_VERSION}/Shared/allNotificationsLog?from=${from}&to=${to}${world ? `&world=${encodeURIComponent(world)}` : ''}`
  const [state, setState] = useState<{ url: string; entries: LogEntry[] } | null>(null)
  useEffect(() => {
    let live = true
    const current = to >= serverToday()
    const read = () =>
      load(url, current ? REFRESH_MS : 3_600_000).then(
        (entries) => live && setState({ url, entries }),
        () => {},
      )
    void read()
    const id = current ? window.setInterval(read, REFRESH_MS) : undefined
    return () => {
      live = false
      if (id) window.clearInterval(id)
    }
  }, [url, to])
  return state?.url === url ? state.entries : []
}
