/**
 * Where the highlighted monster spawns, under the Bestiary filter: a floor (each with its spawns,
 * in floor order), then the places on that floor, busiest first. A place is a cluster of its own
 * spawn squares (`lib/spawnGroups.ts`), named after the subarea it lies in, else the nearest one
 * ("near …"); underground, subareas are the surface's above, so the name is a guide, not a border.
 * Picking a place centres the map on it.
 */
import { useMemo, useState } from 'react'
import { labelOf, subareaById, type AreasFile } from '../../data/areas'
import { floorsOf, type SpawnsFile } from '../../data/spawns'
import { floorGroups, type SpawnGroup } from '../../lib/spawnGroups'
import { floorLabel } from './floors'
import { fmt, useT } from '../../i18n'

/** Places are clusters of squares up to this many squares apart, at most this many tiles across. */
const PLACE = { span: 160, reach: 3 }
const SHOWN = 5

export function SpawnPlaces({
  spawns,
  areas,
  monster,
  z,
  onFloor,
  onGo,
}: {
  spawns: SpawnsFile
  areas: AreasFile
  monster: string
  /** The floor shown on the map. */
  z: number
  onFloor: (z: number) => void
  /** Centre the map on a place. */
  onGo: (x: number, y: number) => void
}) {
  const t = useT()
  const [all, setAll] = useState(false)
  const squares = useMemo(() => spawns.monsters[monster] ?? [], [spawns, monster])
  const floors = useMemo(() => floorsOf(squares).sort((a, b) => a.z - b.z), [squares])
  const named = useMemo(
    () => areas.subareas.flatMap((s) => (labelOf(s) ? [{ name: s.name, at: labelOf(s)! }] : [])),
    [areas],
  )
  const places = useMemo(() => {
    if (!floors.some((f) => f.z === z)) return []
    return [...floorGroups(spawns, areas, z, PLACE, monster)].sort((a, b) => b.spawns - a.spawns)
  }, [spawns, areas, monster, z, floors])

  const nameOf = (g: SpawnGroup) => {
    const sub = g.sub ? subareaById(areas, g.sub) : undefined
    if (sub) return sub.name
    let best = ''
    let dist = Infinity
    for (const p of named) {
      const d = Math.hypot(p.at[0] - g.at[0], p.at[1] - g.at[1])
      if (d < dist) [best, dist] = [p.name, d]
    }
    return best ? t('map.placeNear', { name: best }) : t('map.placeAt', { x: g.at[0], y: g.at[1] })
  }

  if (!floors.length) return <p className="muted small spawn-places">{t('map.noSpawns')}</p>
  const shown = all ? places : places.slice(0, SHOWN)
  return (
    <div className="spawn-places">
      <label className="spawn-floor">
        <span className="muted small">{t('map.floor')}</span>
        <select className="input select" value={floors.some((f) => f.z === z) ? z : ''} onChange={(e) => onFloor(Number(e.target.value))}>
          {!floors.some((f) => f.z === z) && (
            <option value="" disabled>
              {t('map.noneOnFloor', { z })}
            </option>
          )}
          {floors.map((f) => (
            <option key={f.z} value={f.z}>
              {`${floorLabel(t, f.z)} — ${t('map.spotSpawns', { n: f.n })}`}
            </option>
          ))}
        </select>
      </label>
      {places.length > 0 && (
        <ul className="spawn-place-list">
          {shown.map((g) => (
            <li key={g.id}>
              <button type="button" className="spawn-place" onClick={() => onGo(g.at[0], g.at[1])}>
                <span className="spawn-place-name">{nameOf(g)}</span>
                <span className="muted small num">{fmt(g.spawns)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {places.length > SHOWN && (
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAll(!all)}>
          {all ? t('map.showFewer') : t('map.showMore', { n: places.length - SHOWN })}
        </button>
      )}
    </div>
  )
}
