/**
 * Network → Send on Today: the player's day on a world, as one post (`share/kinds/day.ts`), sent one
 * of two ways:
 *
 * - Copy a link (`/s#…`): the post in a link, for anyone it's sent to: the player's own day, what
 *   they added from others, and the Dream Scar turn.
 * - Post my day: the same post on the network, with only the player's own (never what others
 *   shared). Replaced by a note while sharing is automatic (Account → Network), which already
 *   sends it. Once posted, the player can delete it (then it's theirs to post again by hand).
 */
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import type { GuideReport } from '@tibia100/shared/worldStatus'
import type { AllNotifications, EventNotification, MiniWorldChangeNotification, RaidAnnouncementNotification } from '@tibia100/tibia-observer'
import { useDreamScarOffset } from '../data/dreamScar'
import { useImported } from '../data/imported'
import { useWorldStatus } from '../data/worldStatus'
import { deleteMyDay, shareDayByHand } from '../nostr/hooks'
import { useMyDayPost } from '../nostr/myDay'
import { useNostrSettings } from '../nostr/settings'
import { useObserverLive } from '../observer/useObserver'
import { serverDay, worldKey } from '../share/day'
import { dayCodec, type DayShare } from '../share/kinds/day'
import { useShareLink } from '../share/useShareLink'
import { IconCheck, IconCopy, IconEye, IconKeyboard, IconLink, IconNetwork } from './icons'
import { useToast } from './ui'
import { useT } from '../i18n'

const same = (a: unknown, b: string) => worldKey(a) === worldKey(b)

type Facts = { miniWorldChanges: MiniWorldChangeNotification[]; raidAnnouncements: RaidAnnouncementNotification[]; events: EventNotification[] }

/** The player's own Observer facts about `world` (never what others shared). */
function ownFacts(all: Partial<AllNotifications> | null, world: string): Facts {
  return {
    miniWorldChanges: (all?.miniWorldChanges ?? []).filter((m) => !m.shared && same(m.world, world)),
    raidAnnouncements: (all?.raidAnnouncements ?? []).filter((r) => !r.shared && same(r.worldName, world)),
    events: (all?.events ?? []).filter((e) => !e.shared),
  }
}

/** What the player has about `world` today: their own, and (for a link) what they added from others. */
function useDay(world: string) {
  const status = useWorldStatus(world)
  const imported = useImported()
  const live = useObserverLive()
  const all = live.linked ? live.all : null
  const [dreamScar] = useDreamScarOffset(world)
  const ownGuide = JSON.stringify(status?.guide ?? {})
  return useMemo(() => {
    const day = serverDay(Date.now())
    const guide: GuideReport[] = Object.values(status?.guide ?? {})
    const mine: DayShare = { world, day, guide, ...ownFacts(all, world) }
    // Others' (added by hand) first, so the player's own wins where both have something.
    const added = new Map<string, GuideReport>()
    for (const { from: _, ...g } of Object.values(imported.guide[worldKey(world)] ?? {})) added.set(g.change, g)
    for (const g of guide) added.set(g.change, g)
    const link: DayShare = {
      ...mine,
      guide: [...added.values()],
      miniWorldChanges: [...imported.miniWorldChanges.filter((m) => same(m.world, world)), ...mine.miniWorldChanges],
      raidAnnouncements: [...imported.raidAnnouncements.filter((r) => same(r.worldName, world)), ...mine.raidAnnouncements],
      events: [...imported.events, ...mine.events],
      dreamScar,
    }
    return { mine, link, all, observer: live.linked }
    // `status` is a new object each render: its guide's JSON says whether it changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [world, ownGuide, imported, all, dreamScar, live.linked])
}

/** The Send tab: a link to copy, and a post to the network (unless that's automatic). */
export function SendTab({ world, onDone }: { world: string; onDone: () => void }) {
  const t = useT()
  const { share: auto } = useNostrSettings()
  const day = useDay(world)
  const mine = useMyDayPost(world)
  return (
    <div className="network-send">
      <section className="stack gap-8">
        <h3 className="network-h">
          <IconLink /> {t('sd.tabLink')}
        </h3>
        <LinkPart world={world} day={day.link} />
      </section>
      <hr className="network-divider" />
      <section className="stack gap-8">
        <h3 className="network-h">
          <IconNetwork /> {t('sd.tabNostr')}
        </h3>
        {auto && mine !== 'deleted' ? (
          <p className="muted small m-0">
            {t('sd.autoOn')}.{' '}
            <Link to="/account#network" onClick={onDone}>
              {t('sd.autoOnLink')}
            </Link>
          </p>
        ) : (
          <PostPart world={world} day={day.mine} all={day.all} observer={day.observer} onDone={onDone} />
        )}
        {auto && mine === 'deleted' && <p className="muted small m-0">{t('sd.deletedAuto', { world })}</p>}
        {mine === 'posted' && <DeletePart world={world} />}
      </section>
    </div>
  )
}

const isEmpty = (d: DayShare) => d.guide.length + d.miniWorldChanges.length + d.raidAnnouncements.length + d.events.length === 0 && d.dreamScar == null

/** What's in a day, one line per kind (with where it comes from: input from the game, or Observer). */
function DayCounts({ day }: { day: DayShare }) {
  const t = useT()
  const raids = new Set(day.raidAnnouncements.map((r) => String(r.raidId))).size
  const rows: [number, string, 'manual' | 'observer'][] = [
    [day.guide.length, t('sr.guideN', { n: day.guide.length }), 'manual'],
    [day.miniWorldChanges.length, t('sr.mwcN', { n: day.miniWorldChanges.length }), 'observer'],
    [raids, t('sr.raidN', { n: raids }), 'observer'],
    [day.events.length, t('sr.eventN', { n: day.events.length }), 'observer'],
  ]
  return (
    <ul className="stack gap-4 nostr-kinds">
      {rows
        .filter(([n]) => n > 0)
        .map(([, label, source]) => {
          const hint = t(source === 'manual' ? 'nostr.fromManual' : 'nostr.fromObserver')
          return (
            <li key={label} className="share-kind small">
              <IconCheck />
              <span>{label}</span>
              <span className="share-source" title={hint} aria-label={hint} role="img">
                {source === 'manual' ? <IconKeyboard /> : <IconEye />}
              </span>
            </li>
          )
        })}
      {day.dreamScar != null && (
        <li className="share-kind small">
          <IconCheck />
          <span>{t('sd.dreamScar')}</span>
        </li>
      )}
    </ul>
  )
}

function LinkPart({ world, day }: { world: string; day: DayShare }) {
  const t = useT()
  const events = useMemo(() => (isEmpty(day) ? null : [dayCodec.toEvent(day, Date.now())]), [day])
  const link = useShareLink(events)
  const [copied, setCopied] = useState(false)
  if (!events) return <p className="muted small m-0">{t('sd.nothingLink', { world })}</p>
  return (
    <div className="stack gap-12">
      <DayCounts day={day} />
      <p className="muted small m-0">{t('sd.linkNote')}</p>
      <div className="row gap-4">
        <input className="input grow" readOnly value={link ?? ''} aria-label={t('sd.tabLink')} onFocus={(e) => e.target.select()} />
        <button
          type="button"
          className="btn btn-primary"
          disabled={!link}
          onClick={() => link && void navigator.clipboard.writeText(link).then(() => setCopied(true), () => window.prompt('', link))}
        >
          {copied ? <IconCheck /> : <IconCopy />} {copied ? t('wr.copied') : t('sd.copy')}
        </button>
      </div>
    </div>
  )
}

function PostPart({ world, day, all, observer, onDone }: { world: string; day: DayShare; all: Partial<AllNotifications> | null; observer: boolean; onDone: () => void }) {
  const t = useT()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const post = async () => {
    setBusy(true)
    try {
      const result = await shareDayByHand(world, day.guide, all)
      toast(t(result === 'posted' ? 'sd.shared' : result === 'queued' ? 'sd.queued' : 'sd.already', { world }))
      onDone()
    } catch {
      toast(t('sd.failed'))
    } finally {
      setBusy(false)
    }
  }
  if (isEmpty(day)) return <p className="muted small m-0">{t('sd.nothingLink', { world })}</p>
  return (
    <div className="stack gap-12">
      <DayCounts day={day} />
      {!observer && <span className="muted small">{t('nostr.observerOnly')}</span>}
      <p className="muted small m-0">{t('sd.nostrNote')}</p>
      <div>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void post()}>
          {busy ? t('sd.sharing') : t('sd.shareNostr')}
        </button>
      </div>
    </div>
  )
}

/** Deletes the player's post of today's day on `world`. */
function DeletePart({ world }: { world: string }) {
  const t = useT()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const remove = async () => {
    setBusy(true)
    try {
      const result = await deleteMyDay(world)
      if (result !== 'none') toast(t(result === 'deleted' ? 'sd.deleted' : 'sd.deleteQueued', { world }))
    } catch {
      toast(t('sd.deleteFailed'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div>
      <button type="button" className="btn" disabled={busy} onClick={() => void remove()}>
        {busy ? t('sd.deleting') : t('sd.deletePost')}
      </button>
    </div>
  )
}
