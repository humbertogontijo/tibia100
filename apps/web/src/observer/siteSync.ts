import { useEffect } from 'react'
import { getResource } from '@tibia100/tibia-observer'
import { getCharacters, saveCharacter } from '../data/characters'
import { observerSend } from './engine'
import { useObserverStatus } from './ObserverPromo'

/**
 * Tell the Observer engine which of your own characters are saved on the site (most recently updated
 * first), so it watches their worlds on Observer. Sent when the list of names/worlds changes; the engine decides
 * whether anything on Observer has to change (nothing happens until an account is linked).
 */
export function useSyncSiteCharacters(characters: { name: string; world: string; updatedAt: string }[]) {
  const payload = JSON.stringify(
    [...characters]
      .filter((c) => c.world.trim())
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((c) => ({ name: c.name, world: c.world })),
  )
  useEffect(() => {
    observerSend({ type: 'syncSiteCharacters', characters: JSON.parse(payload) }).catch(() => {})
  }, [payload])

  // Explored Cyclopedia areas (Measuring Tibia). Temporary titles need the live total: a map
  // expansion must raise `mapAreaTotal` so Globetrotter / Dedicated Entrepreneur can drop.
  const status = useObserverStatus()
  const worldsKey = [...new Set(characters.map((c) => c.world.trim().toLowerCase()).filter(Boolean))].sort().join('|')
  useEffect(() => {
    if (status !== 'linked' || !worldsKey) return
    let alive = true
    Promise.all([getResource(observerSend, 'areas'), getResource(observerSend, 'exploredAreas')]).then(
      ([areas, explored]) => {
        if (!alive) return
        const total = areas.length
        if (!total) return
        const byWorld = new Map(
          explored.map((e) => [e.world.trim().toLowerCase(), e.exploredAreas.length] as const),
        )
        for (const c of getCharacters()) {
          const world = c.world.trim().toLowerCase()
          if (!world || !byWorld.has(world)) continue
          const n = byWorld.get(world)!
          if (c.mapAreas === n && c.mapAreaTotal === total) continue
          saveCharacter({ ...c, mapAreas: n, mapAreaTotal: total })
        }
      },
      () => {},
    )
    return () => {
      alive = false
    }
  }, [status, worldsKey])
}
