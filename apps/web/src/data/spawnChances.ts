/**
 * Boss respawns and each world's last kills as of the build (`spawn-chances.json`, from the kill
 * statistics; see the data pipeline's `site/write.ts`), and the days since from the Worker
 * (`/spawns/kills/<World>`, apps/observer-proxy/src/spawnKills.ts). Loaded by the spawn chances tool only.
 */
import { useEffect, useState } from 'react'
import { assetUrl } from '../lib/paths'
import { WORKER_URL } from '../lib/worker'
import type { WorkerKills } from '../lib/spawnChances'
import type { SpawnChancesFile } from '@tibia100/shared/siteData'

/** Where the tool keeps its world and sort, and the Tools tab it was last on. */
export const PREFS_KEY = 'ttf.spawnChances.v1'
export const LIST_SCOPE = 'tools.spawnChances'

// The tool was "boss chances": carry over what people picked under the old names, once.
try {
  const moves: [string, string][] = [
    ['ttf.bossChances.v1', PREFS_KEY],
    ['tibia100.sort.tools.bossChances', `tibia100.sort.${LIST_SCOPE}`],
    ['tibia100.sort.tools.bossChances.flip', `tibia100.sort.${LIST_SCOPE}.flip`],
  ]
  for (const [from, to] of moves) {
    const v = localStorage.getItem(from)
    if (v != null && localStorage.getItem(to) == null) localStorage.setItem(to, v)
    localStorage.removeItem(from)
  }
  if (localStorage.getItem('tibia100.tools.tab') === 'bosses') localStorage.setItem('tibia100.tools.tab', 'spawn-chances')
} catch {
  /* storage unavailable */
}

let pending: Promise<SpawnChancesFile> | null = null

function loadSpawnChances(): Promise<SpawnChancesFile> {
  pending ??= fetch(assetUrl('data/spawn-chances.json'), { cache: 'no-cache' }).then((res) => {
    if (!res.ok) throw new Error(`spawn-chances.json: HTTP ${res.status}`)
    return res.json() as Promise<SpawnChancesFile>
  })
  pending.catch(() => {
    pending = null
  })
  return pending
}

export function useSpawnChances(): { file: SpawnChancesFile | null; failed: boolean } {
  const [state, setState] = useState<{ file: SpawnChancesFile | null; failed: boolean }>({ file: null, failed: false })
  useEffect(() => {
    let live = true
    loadSpawnChances().then(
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
    fetch(`${WORKER_URL}/spawns/kills/${encodeURIComponent(world)}`)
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
