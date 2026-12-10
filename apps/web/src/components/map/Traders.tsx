/**
 * The travelling traders, for Today (`/today`): one card each, as the boosted cards. Rashid's town
 * today, and Yasir's while Tibia Observer reports the Oriental Trader on the character's world (that
 * he isn't there otherwise, or a hint to link Observer). Each opens the map on them.
 */
import { useMemo, type ReactNode } from 'react'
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
    <section className="boosted" aria-label={t('map.tradersTitle')}>
      <TraderCard look={rashid.look} name={rashid.name} eyebrow={t('map.rashidEyebrow')}>
        <span className="muted small">{t('map.rashidToday', { town: today.town })}</span>
        <MapLink to={{ n: 'Rashid' }} />
      </TraderCard>
      {yasir && (
        <TraderCard look={yasir.look} name={yasir.name} eyebrow={t('map.yasirEyebrow')}>
          <span className="muted small">
            {yasirAt
              ? yasirAt.length === 1
                ? t('map.yasirToday', { town: yasirAt[0]!.town, world })
                : t('map.yasirTodayMaybe', { world })
              : linked && world
                ? t('map.yasirAway', { world })
                : t('map.tradersYasirHint')}
          </span>
          {yasirAt && <MapLink to={{ n: 'Yasir' }} />}
        </TraderCard>
      )}
    </section>
  )
}

/** A trader's card, laid out as the boosted and rotation cards: look, eyebrow, name, then the rest. */
function TraderCard({ look, name, eyebrow, children }: { look: number[] | null; name: string; eyebrow: string; children: ReactNode }) {
  return (
    <div className="card boosted-card">
      <Look look={look} name={name} />
      <div className="grow">
        <span className="eyebrow">{eyebrow}</span>
        <b>{name}</b>
        {children}
      </div>
    </div>
  )
}

function Look({ look, name }: { look: number[] | null; name: string }) {
  const value = useMemo(() => (look ? monsterLook(look) : null), [look])
  return <span className="plan-sprite">{value && <LookSprite look={value} still fallback={null} alt={name} />}</span>
}
