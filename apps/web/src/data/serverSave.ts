/**
 * Boot times from the server-save watcher: the server-save Workers (apps/server-save) record them
 * around each server save and the Tibia100 Worker serves the current cycle (apps/worker/src/serverSave).
 */
import { useEffect, useState } from 'react'
import { lastServerSaveMs, nextServerSaveMs, type ServerSaveData } from '../lib/monsterChecks'
import { WORKER_URL } from '../lib/worker'

const LATEST_URL = `${WORKER_URL}/server-save/latest`

/**
 * While the current cycle is incomplete, look again this often. The watcher records once a minute,
 * at no fixed second, and serves an open cycle uncached: polling often catches a boot soon after.
 */
const REFRESH_MS = 15_000
/** Stop looking after this long past SS: the watcher has given up by then. */
const WATCH_WINDOW_MS = 3 * 3600_000

async function fetchLatest(): Promise<ServerSaveData | null> {
  const res = await fetch(LATEST_URL)
  if (!res.ok) return null
  const body = (await res.json()) as ServerSaveData
  return body && typeof body.serverSaveAt === 'string' && body.worlds ? body : null
}

function needsRefresh(data: ServerSaveData | null, nowMs: number): boolean {
  const ss = lastServerSaveMs(nowMs)
  if (nowMs - ss > WATCH_WINDOW_MS) return false
  return !data || Date.parse(data.serverSaveAt) !== ss || !data.complete
}

export function useServerSave(): { data: ServerSaveData | null; loading: boolean } {
  const [data, setData] = useState<ServerSaveData | null>(null)
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let alive = true
    let timer = 0
    let current: ServerSaveData | null = null
    const load = async () => {
      try {
        const next = await fetchLatest()
        if (!alive) return
        if (next) current = next
        setData(current)
      } catch {
        /* offline / blocked: keep what we have */
      } finally {
        if (alive) setLoading(false)
      }
      // Poll during the cycle; otherwise sleep until the next one (a tab left open across SS).
      if (!alive) return
      const now = Date.now()
      timer = window.setTimeout(load, needsRefresh(current, now) ? REFRESH_MS : nextServerSaveMs(now) - now + REFRESH_MS)
    }
    // Timers are throttled in background tabs; catch up when the tab comes back.
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || !needsRefresh(current, Date.now())) return
      window.clearTimeout(timer)
      void load()
    }
    void load()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      alive = false
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])
  return { data, loading }
}
