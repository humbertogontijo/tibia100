/**
 * The map in a dialog, so "Show on map" doesn't leave the page: `MapProvider` (in the layout) holds
 * it, `useOpenMap()` opens it on a target, and `MapLink` is a link to the map (`/tools/map`) that opens the dialog
 * instead when there is one (a new tab or a copied link still gets the page). `MapDialogHost` draws
 * the dialog: the layout puts it inside the details providers, so the map's lists can open details
 * (and the details' own "Show on map" this dialog again).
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
type Shown = { state: MapState; opened: number }
const MapShown = createContext<{ shown: Shown | null; set: (f: (s: Shown | null) => Shown | null) => void } | null>(null)

/** Opens the map dialog on a target; null outside a `MapProvider`. */
export const useOpenMap = () => useContext(OpenMap)

export function MapProvider({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState<Shown | null>(null)
  // Each opening starts the map over (centering, search text) and puts it above any dialog open.
  const opened = useRef(0)
  const open = useRef((target: MapTarget) => setShown({ state: mapStateOf(target), opened: ++opened.current })).current
  return (
    <OpenMap.Provider value={open}>
      <MapShown.Provider value={{ shown, set: setShown }}>{children}</MapShown.Provider>
    </OpenMap.Provider>
  )
}

/** The map dialog of the `MapProvider` above. */
export function MapDialogHost() {
  const t = useT()
  const ctx = useContext(MapShown)
  if (!ctx?.shown) return null
  const { shown, set } = ctx
  const state = shown.state
  return (
    // Keyed by the opening: a new one is shown again, above a details dialog opened from the map.
    <Dialog
      key={shown.opened}
      open
      onClose={() => set(() => null)}
      title={t('map.title')}
      subtitle={
        <Link to={mapHref(state)} className="linkish small" onClick={() => set(() => null)}>
          {t('map.openPage')}
        </Link>
      }
      wide={1280}
    >
      <div className="map-dialog">
        <MapExplorer state={state} onChange={(next) => set((s) => s && { ...s, state: { ...s.state, ...next } })} />
      </div>
    </Dialog>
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
