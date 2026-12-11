/**
 * What a shared day link brings (`pages/Share.tsx`), before any of it is kept: a player's day on one
 * world (`share/kinds/day.ts`, the same post the network carries): the guide answers about world
 * changes they input from the game, their Observer's facts, and the Dream Scar turn. The same list
 * as Today's Network → Receive (`SharerList`), with one player: who sent it, how much, a preview;
 * the player adds it (`data/imported.ts`, kept until server save; the Dream Scar turn until cleared)
 * and Today opens. Nothing is added by opening the link.
 */
import { useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { SharedStamp } from '@tibia100/tibia-observer'
import { SharerList, type SharerOffer } from '../components/SharerList'
import { setDreamScarOffset } from '../data/dreamScar'
import { importShared } from '../nostr/hooks'
import type { DayShare } from '../share/kinds/day'
import { useT } from '../i18n'

export function SharedDayView({ shared, from }: { shared: DayShare; from: SharedStamp }) {
  const t = useT()
  const navigate = useNavigate()
  const offer = useMemo<SharerOffer>(() => {
    const stamp = <T,>(x: T) => ({ ...x, shared: true as const, sharedBy: from })
    return {
      from,
      rank: -1,
      followed: false,
      lastAt: 0,
      guide: [...shared.guide].sort((a, b) => a.change.localeCompare(b.change)),
      miniWorldChanges: shared.miniWorldChanges.map(stamp),
      raidAnnouncements: shared.raidAnnouncements.map(stamp),
      events: shared.events.map(stamp),
      dreamScar: shared.dreamScar ?? null,
    }
  }, [shared, from])

  return (
    <div className="today-import">
      <div className="page-head">
        <div>
          <h1>{t('ti.title')}</h1>
          <p>{t('ti.sub', { world: shared.world })}</p>
        </div>
      </div>

      <div className="stack gap-16">
        <section className="card card-pad">
          <SharerList
            world={shared.world}
            sharers={[offer]}
            extraActions={
              <Link to="/today" className="btn btn-ghost">
                {t('common.cancel')}
              </Link>
            }
            onAdd={([s]) => {
              if (s) importShared(shared.world, { guide: s.guide, miniWorldChanges: s.miniWorldChanges, raidAnnouncements: s.raidAnnouncements, events: s.events }, from)
              if (s?.dreamScar != null) setDreamScarOffset(shared.world, s.dreamScar)
              navigate('/today', { replace: true })
            }}
          />
        </section>
        <p className="muted small">{t('ti.where', { world: shared.world })}</p>
      </div>
    </div>
  )
}
