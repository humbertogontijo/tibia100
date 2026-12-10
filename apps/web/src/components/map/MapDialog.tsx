/**
 * The map in a dialog, so "Show on map" doesn't leave the page: `MapProvider` (in the layout) holds
 * it, `useOpenMap()` opens it on a target, and `MapLink` is a link to the map (`/tools/map`) that opens the dialog
 * instead when there is one (a new tab or a copied link still gets the page).
 */
import { createContext, useContext, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Dialog } from '../ui'
import { MapExplorer, type MapState } from './MapExplorer'
import { mapHref, mapStateOf, type MapTarget } from './mapLinks'
import { findPlace, useAreas } from '../../data/areas'
import { useSpawns } from '../../data/spawns'
import { IconMapPin } from '../icons'
import { useT } from '../../i18n'

const OpenMap = createContext<((target: MapTarget) => void) | null>(null)

/** Opens the map dialog on a target; null outside a `MapProvider`. */
export const useOpenMap = () => useContext(OpenMap)

export function MapProvider({ children }: { children: ReactNode }) {
  const t = useT()
  const [state, setState] = useState<MapState | null>(null)
  // Each opening starts the map over (centering, search text).
  const opened = useRef(0)
  const open = (target: MapTarget) => {
    opened.current++
    setState(mapStateOf(target))
  }
  return (
    <OpenMap.Provider value={open}>
      {children}
      <Dialog
        open={state != null}
        onClose={() => setState(null)}
        title={t('map.title')}
        subtitle={
          state && (
            <Link to={mapHref(state)} className="linkish small" onClick={() => setState(null)}>
              {t('map.openPage')}
            </Link>
          )
        }
        wide={1280}
      >
        {state && (
          <div className="map-dialog">
            <MapExplorer
              key={opened.current}
              state={state}
              onChange={(next) => setState((s) => s && { ...s, ...next })}
            />
          </div>
        )}
      </Dialog>
    </OpenMap.Provider>
  )
}

/** Every "show on map" is a small button with a map pin (`className` replaces its look). */
const MAP_BUTTON = 'btn btn-sm map-btn'

/** A "show on map" button: opens the map dialog when there is one, else (or in a new tab) the page.
 * It's a link underneath, so a new tab or a copied link still gets the map page. */
export function MapLink({ to, className = MAP_BUTTON, children, title }: { to: MapTarget; className?: string; children?: ReactNode; title?: string }) {
  const t = useT()
  const open = useOpenMap()
  const onClick = (e: MouseEvent) => {
    if (!open || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    open(to)
  }
  return (
    <Link to={mapHref(to)} className={className} onClick={onClick} title={title}>
      {className === MAP_BUTTON && <IconMapPin />}
      {children ?? t('map.show')}
    </Link>
  )
}

/** "Show <place> on the map", for a place named in words (a TibiaWiki location, a raid's area);
 * nothing until the map data is loaded, or when the map has no place by that name. */
export function PlaceMapLink({ place, className = MAP_BUTTON, children }: { place: string; className?: string; children?: ReactNode }) {
  const t = useT()
  const areas = useAreas()
  if (!areas || !findPlace(areas, place)) return null
  return (
    <MapLink to={{ p: place }} className={className}>
      {children ?? t('map.areaOnMap', { place })}
    </MapLink>
  )
}

/** "Show on map" for a monster or boss, only when the map knows where it spawns. */
export function MonsterMapLink({ monster, className, ch }: { monster: string; className?: string; ch?: string }) {
  const { spawns } = useSpawns()
  if (!spawns || (!spawns.monsters[monster] && !spawns.bosses[monster])) return null
  return <MapLink to={{ c: monster, ...(ch ? { ch } : {}) }} className={className} />
}
