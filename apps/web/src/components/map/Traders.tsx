/**
 * The travelling traders, for Today (`/today`): where Rashid is today, and Yasir while Tibia Observer
 * reports the Oriental Trader on the character's world (a hint to link Observer otherwise). Each
 * opens the map on them.
 */
import { useMemo } from 'react'
import { LookSprite } from '../LookSprite'
import { MapLink } from './MapDialog'
import { useAreas } from '../../data/areas'
import { orientalTrader, serverWeekday, yasirSpots } from '../../data/mapNpcs'
import { monsterLook } from '../../lib/outfitRender'
import { useObserverLive } from '../../observer/useObserver'
import { useT } from '../../i18n'

export function Traders({ world }: { world: string }) {
  const t = useT()
  const areas = useAreas()
  const { linked, all } = useObserverLive()
  const rashid = areas?.travelers.find((x) => x.name === 'Rashid')
  const yasir = areas?.travelers.find((x) => x.name === 'Yasir')
  const today = rashid?.spots.find((s) => s.day === serverWeekday())
  const visits = world ? orientalTrader(all, world) : []
  const yasirAt = yasir && visits.length ? yasirSpots(yasir, visits.map((v) => v.text)) : null
  if (!rashid || !today) return null
  return (
    <div className="card traders">
      <div className="trader">
        <Look look={rashid.look} name={rashid.name} />
        <div className="grow trader-text">
          <span>{t('map.rashidToday', { town: today.town })}</span>
          <MapLink to={{ n: 'Rashid' }} />
        </div>
      </div>
      {yasir && yasirAt ? (
        <div className="trader">
          <Look look={yasir.look} name={yasir.name} />
          <div className="grow trader-text">
            <span>
              {yasirAt.length === 1 ? t('map.yasirToday', { town: yasirAt[0]!.town, world }) : t('map.yasirTodayMaybe', { world })}
            </span>
            <MapLink to={{ n: 'Yasir' }} />
          </div>
        </div>
      ) : (
        !linked && world && <p className="muted small trader-hint">{t('map.tradersYasirHint')}</p>
      )}
    </div>
  )
}

function Look({ look, name }: { look: number[] | null; name: string }) {
  const value = useMemo(() => (look ? monsterLook(look) : null), [look])
  return <span className="trader-look">{value && <LookSprite look={value} still fallback={null} alt={name} />}</span>
}
