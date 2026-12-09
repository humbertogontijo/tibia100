/**
 * Boss respawns and each world's last kills as of the build (`boss-chances.json`, from the kill
 * statistics; see the data pipeline's `site/write.ts`), and the days since from the Worker
 * (`/bosses/kills/<World>`, apps/observer-proxy/src/bossKills.ts). Loaded by the boss tool only.
 */
import { useEffect, useState } from 'react'
import { assetUrl } from '../lib/paths'
import { WORKER_URL } from '../lib/worker'
import type { WorkerKills } from '../lib/bossChances'
import type { BossChancesFile } from '@tibia100/shared/siteData'

let pending: Promise<BossChancesFile> | null = null

function loadBossChances(): Promise<BossChancesFile> {
  pending ??= fetch(assetUrl('data/boss-chances.json'), { cache: 'no-cache' }).then((res) => {
    if (!res.ok) throw new Error(`boss-chances.json: HTTP ${res.status}`)
    return res.json() as Promise<BossChancesFile>
  })
  pending.catch(() => {
    pending = null
  })
  return pending
}

export function useBossChances(): { file: BossChancesFile | null; failed: boolean } {
  const [state, setState] = useState<{ file: BossChancesFile | null; failed: boolean }>({ file: null, failed: false })
  useEffect(() => {
    let live = true
    loadBossChances().then(
      (file) => live && setState({ file, failed: false }),
      () => live && setState({ file: null, failed: true }),
    )
    return () => {
      live = false
    }
  }, [])
  return state
}

/** The Worker's kills for `world`; null until loaded, and when it can't be reached (the build's
 * data is used alone then). */
export function useWorkerKills(world: string): WorkerKills | null {
  const [kills, setKills] = useState<{ world: string; data: WorkerKills } | null>(null)
  useEffect(() => {
    if (!world) return
    let live = true
    fetch(`${WORKER_URL}/bosses/kills/${encodeURIComponent(world)}`)
      .then((res) => (res.ok ? (res.json() as Promise<WorkerKills>) : null))
      .then(
        (data) => live && data && setKills({ world, data }),
        () => {},
      )
    return () => {
      live = false
    }
  }, [world])
  return kills?.world === world ? kills.data : null
}
