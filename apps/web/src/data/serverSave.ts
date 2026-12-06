/**
 * Boot times from the server-save watcher (`data/server-save/latest.json`). The watcher's bot
 * pushes don't redeploy Pages, so this reads the file from the repo at runtime instead of
 * bundling it.
 */
import { useEffect, useState } from 'react'
import { lastServerSaveMs, nextServerSaveMs, type ServerSaveData } from '../lib/creatureChecks'

const LATEST_URL = 'https://raw.githubusercontent.com/humbertogontijo/tibia100/main/data/server-save/latest.json'

/** While the current cycle is incomplete, look again this often (raw.githubusercontent caches ~5 min). */
const REFRESH_MS = 2 * 60_000
/** Stop looking after this long past SS: the watcher has given up by then. */
const WATCH_WINDOW_MS = 3 * 3600_000

async function fetchLatest(): Promise<ServerSaveData | null> {
  // Minute bucket busts the CDN cache without hammering it.
  const res = await fetch(`${LATEST_URL}?t=${Math.floor(Date.now() / 60_000)}`, { cache: 'no-store' })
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
