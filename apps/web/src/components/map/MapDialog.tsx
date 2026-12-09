/**
 * The map in a dialog, so "Show on map" doesn't leave the page: `MapProvider` (in the layout) holds
 * it, `useOpenMap()` opens it on a target, and `MapLink` is a link to the map (`/tools/map`) that opens the dialog
 * instead when there is one (a new tab or a copied link still gets the page).
 */
import { createContext, useContext, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { Link, useMatch } from 'react-router-dom'
import { Dialog } from '../ui'
import { MapExplorer, type MapState } from './MapExplorer'
import { mapHref, mapStateOf, rememberMapCharacter, type MapTarget } from './mapLinks'
import { findPlace, useAreas } from '../../data/areas'
import { useSpawns } from '../../data/spawns'
import { useT } from '../../i18n'

const OpenMap = createContext<((target: MapTarget) => void) | null>(null)

/** Opens the map dialog on a target; null outside a `MapProvider`. */
export const useOpenMap = () => useContext(OpenMap)

export function MapProvider({ children }: { children: ReactNode }) {
  const t = useT()
  const [state, setState] = useState<MapState | null>(null)
  // On a character's pages, the map shows that character's progress.
  const routeCharacter = useMatch('/c/:id/*')?.params.id
  // Each opening starts the map over (centering, search text).
  const opened = useRef(0)
  const open = (target: MapTarget) => {
    opened.current++
    setState(mapStateOf({ ...(routeCharacter ? { ch: routeCharacter } : {}), ...target }))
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
              onChange={(next) => {
                if (next.ch !== undefined) rememberMapCharacter(next.ch)
                setState((s) => s && { ...s, ...next })
              }}
            />
          </div>
        )}
      </Dialog>
    </OpenMap.Provider>
  )
}

/** A "show on map" link: opens the map dialog when there is one, else (or in a new tab) the page. */
export function MapLink({ to, className = 'linkish', children, title }: { to: MapTarget; className?: string; children?: ReactNode; title?: string }) {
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
      {children ?? t('map.show')}
    </Link>
  )
}

/** "Show <place> on the map", for a place named in words (a TibiaWiki location, a raid's area);
 * nothing until the map data is loaded, or when the map has no place by that name. */
export function PlaceMapLink({ place, className = 'linkish small', children }: { place: string; className?: string; children?: ReactNode }) {
  const t = useT()
  const areas = useAreas()
  if (!areas || !findPlace(areas, place)) return null
  return (
    <MapLink to={{ p: place }} className={className}>
      {children ?? t('map.areaOnMap', { place })}
    </MapLink>
  )
}

/** "Show on map" for a creature or boss, only when the map knows where it spawns. */
export function CreatureMapLink({ creature, className, ch }: { creature: string; className?: string; ch?: string }) {
  const { spawns } = useSpawns()
  if (!spawns?.spawns[creature]) return null
  return <MapLink to={{ c: creature, ...(ch ? { ch } : {}) }} className={className} />
}
