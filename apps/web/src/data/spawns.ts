/**
 * Where creatures spawn (`spawns.json`: the world map's spawns counted per square; see the data
 * pipeline's `site/write.ts`), by bestiary / bosstiary key. Loaded by the map only.
 */
import { useEffect, useState } from 'react'
import { assetUrl } from '../lib/paths'

import type { BossPin, SpawnSquare, SpawnsFile } from '@tibia100/shared/siteData'

export type { BossPin, SpawnSquare, SpawnsFile }

let pending: Promise<SpawnsFile> | null = null

export function loadSpawns(): Promise<SpawnsFile> {
  pending ??= fetch(assetUrl('data/spawns.json'), { cache: 'no-cache' }).then((res) => {
    if (!res.ok) throw new Error(`spawns.json: HTTP ${res.status}`)
    return res.json() as Promise<SpawnsFile>
  })
  pending.catch(() => {
    pending = null
  })
  return pending
}

export function useSpawns(): { spawns: SpawnsFile | null; failed: boolean } {
  const [state, setState] = useState<{ spawns: SpawnsFile | null; failed: boolean }>({ spawns: null, failed: false })
  useEffect(() => {
    let live = true
    loadSpawns().then(
      (spawns) => live && setState({ spawns, failed: false }),
      () => live && setState({ spawns: null, failed: true }),
    )
    return () => {
      live = false
    }
  }, [])
  return state
}

/** Spawns per floor, most first. */
export function floorsOf(squares: SpawnSquare[]): { z: number; n: number }[] {
  const by = new Map<number, number>()
  for (const [, , z, n] of squares) by.set(z, (by.get(z) ?? 0) + n)
  return [...by].map(([z, n]) => ({ z, n })).sort((a, b) => b.n - a.n || a.z - b.z)
}

/** The square on floor `z` with the most spawns around it (itself and its 8 neighbours). */
export function busiestSquare(squares: SpawnSquare[], z: number, cell: number): SpawnSquare | null {
  const on = squares.filter((s) => s[2] === z)
  const at = new Map(on.map((s) => [`${s[0]},${s[1]}`, s[3]]))
  let best: SpawnSquare | null = null
  let bestN = -1
  for (const s of on) {
    let n = 0
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) n += at.get(`${s[0] + dx * cell},${s[1] + dy * cell}`) ?? 0
    if (n > bestN) [best, bestN] = [s, n]
  }
  return best
}

/** A boss's pins on floor `z`, else (none there) on the floor with the most, for centring on it. */
export function bossFloor(pins: BossPin[], z: number): number | null {
  if (!pins.length) return null
  if (pins.some((p) => p[2] === z)) return z
  const by = new Map<number, number>()
  for (const p of pins) by.set(p[2], (by.get(p[2]) ?? 0) + 1)
  return [...by].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]![0]
}
