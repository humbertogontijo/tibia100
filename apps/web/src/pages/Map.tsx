/**
 * The `/map` page: the map explorer (`components/map/MapExplorer.tsx`) with its state in the URL,
 * so a view can be linked: `?c=<creature key>`, `?z=<floor>`, `?a=<subarea id>`, `?n=<NPC name>`,
 * `?p=<place name>`, `?ch=<character id>`, `?tab=spots`.
 */
import { useSearchParams } from 'react-router-dom'
import { MapExplorer, type MapState } from '../components/map/MapExplorer'
import { mapStateFrom, mapStateParams, rememberMapCharacter } from '../components/map/mapLinks'
import { useT } from '../i18n'

export function MapPage() {
  const t = useT()
  const [params, setParams] = useSearchParams()
  const state = mapStateFrom(params)
  const onChange = (next: Partial<MapState>) => {
    if (next.ch !== undefined) rememberMapCharacter(next.ch)
    setParams(mapStateParams({ ...state, ...next }), { replace: true })
  }
  return (
    <div>
      <div className="page-head">
        <div>
          <h1>{t('map.title')}</h1>
          <p>{t('map.sub')}</p>
        </div>
      </div>
      <MapExplorer state={state} onChange={onChange} />
    </div>
  )
}

