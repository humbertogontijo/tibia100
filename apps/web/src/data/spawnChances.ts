/**
 * Boss respawns and each world's last kills as of the build (`spawn-chances.json`, from the kill
 * statistics; see the data pipeline's `site/write.ts`), and the days since, read by this browser from
 * the kill statistics and kept in localStorage (`@tibia100/kill-stats`). Loaded by the spawn chances tool only.
 */
import { useEffect, useState } from 'react'
import { assetUrl } from '../lib/paths'
import { catchUp, RECHECK_MS, tibiamapsSource, type RecentKills, type SavedKills } from '@tibia100/kill-stats'
import type { SpawnChancesFile } from '@tibia100/shared/siteData'

/** Where the tool keeps its world and sort, and the Tools tab it was last on. */
export const PREFS_KEY = 'ttf.spawnChances.v1'
export const LIST_SCOPE = 'tools.spawnChances'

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

const KILLS_KEY = 'tibia100.spawnKills.v1'
const source = tibiamapsSource()

function readSaved(): Record<string, SavedKills> {
  try {
    return (JSON.parse(localStorage.getItem(KILLS_KEY) ?? '{}') as Record<string, SavedKills>) ?? {}
  } catch {
    return {}
  }
}

function save(world: string, kills: SavedKills) {
  try {
    localStorage.setItem(KILLS_KEY, JSON.stringify({ ...readSaved(), [world]: kills }))
  } catch {
    /* storage full or blocked: read again next time */
  }
}

/** One catch-up per world at a time in this tab (remounts share it). */
const inFlight = new Map<string, Promise<SavedKills>>()

/**
 * `world`'s kills since the build: what this browser saved at once, then brought up to the newest
 * day (`catchUp`), and looked at again every half hour while open. Null before the first read
 * and while the statistics can't be reached (the build's data is used alone then).
 */
export function useRecentKills(world: string, file: SpawnChancesFile | null): RecentKills | null {
  const [kills, setKills] = useState<{ world: string; data: RecentKills } | null>(null)
  useEffect(() => {
    if (!world || !file) return
    let live = true
    const tracked = (race: string) => {
      const key = file.races[race]
      return !!key && !!file.monsters[key]
    }
    const saved = readSaved()[world]
    if (saved) setKills({ world, data: saved })
    const read = () => {
      let job = inFlight.get(world)
      if (!job) {
        job = catchUp(readSaved()[world] ?? null, world, file.asOf, tracked, source)
        inFlight.set(world, job)
        void job.then((data) => save(world, data), () => {}).finally(() => inFlight.delete(world))
      }
      job.then(
        (data) => live && setKills({ world, data }),
        () => {},
      )
    }
    read()
    const id = window.setInterval(read, RECHECK_MS)
    return () => {
      live = false
      window.clearInterval(id)
    }
  }, [world, file])
  return kills?.world === world ? kills.data : null
}
