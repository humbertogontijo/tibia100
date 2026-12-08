/**
 * Where creatures spawn (`spawns.json`: Crystal Server's world map counted per square; see the data
 * pipeline's `site.ts`), by bestiary / bosstiary key. Loaded by the map only.
 */
import { useEffect, useState } from 'react'
import { assetUrl } from '../lib/paths'

/** `[x, y, z, count]`: `count` spawns in the `cell`-wide square whose top-left tile is x, y. */
export type SpawnSquare = [number, number, number, number]
export type SpawnsFile = { source: string; cell: number; spawns: Record<string, SpawnSquare[]> }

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
