/**
 * Events: what's on now and what's coming, with what each one offers the selected character.
 * Our yearly events (TibiaWiki's dates) merged with what Observer reports on (see
 * `lib/eventCalendar`): Observer catches moved events, undated ones and non-yearly ones like
 * double XP; the wiki's dates give what's ahead. The Today page shows what's on, what starts next
 * and what ended today (`EventsToday`), with a month calendar in a dialog (`EventCalendarLink`).
 */
import { useMemo, useState } from 'react'
import type { EventEntry } from '@tibia100/shared/siteData'
import type { AnyEntry, Catalog, Metric, OutfitEntry } from '../data/catalog'
import { hasComplete, type Character } from '../data/characters'
import { outfitComplete } from '../lib/insights'
import { eventCalendar, eventMonth, monthGrid, type CalendarBar, type EventRow, type Run } from '../lib/eventCalendar'
import { useSharedEvents } from '../nostr/hooks'
import { SharedStampLabel } from './NostrAuthor'
import { ymd } from '../share/day'
import { lastServerSaveMs, serverParts } from '../lib/monsterChecks'
import { activityOffers, type Offer } from '../lib/observerLinks'
import { useObserverLive } from '../observer/useObserver'
import { ObserverHint } from '../observer/ObserverPromo'
import { OfferGrid } from '../observer/WorldNow'
import { IconChevronDown, IconChevronLeft, IconChevronRight } from './icons'
import { WhenGroup } from './WhenGroup'
import { Dialog } from './ui'
import { OfferCount } from './OfferCount'
import { locale, useT } from '../i18n'

const EVENT_METRICS = ['outfit', 'mount', 'achievement', 'quest', 'bosstiary', 'bestiary'] as const satisfies readonly Metric[]
const DAY_MS = 24 * 3600_000

/**
 * What a catalog entry's lists (an event's, a world change's) offer the character, missing first.
 * An outfit counts as done with its addons; having only the outfit is half there.
 */
export function listedOffers(catalog: Catalog, lists: Partial<Record<(typeof EVENT_METRICS)[number], string[]>>, character: Character | null): Offer[] {
  const out: Offer[] = []
  for (const metric of EVENT_METRICS)
    for (const key of lists[metric] ?? []) {
      const e = (catalog.index[metric] as Map<string, AnyEntry>).get(key)
      if (!e) continue
      if (metric === 'outfit') {
        const addons = character?.outfit[key]
        const owned = outfitComplete(e as OutfitEntry, addons)
        out.push({ metric, key, name: e.name, owned, ...(addons != null && !owned ? { partial: 'addons' as const } : {}) })
      } else out.push({ metric, key, name: e.name, owned: character ? hasComplete(character, metric, key) : false })
    }
  return out.sort(
    (a, b) => Number(a.owned) - Number(b.owned) || EVENT_METRICS.indexOf(a.metric as never) - EVENT_METRICS.indexOf(b.metric as never) || a.name.localeCompare(b.name),
  )
}

/** What a row offers: the catalog event's own lists, or (one only Observer knows) what its text names. */
function offersOf(catalog: Catalog, row: EventRow, character: Character | null): Offer[] {
  if (row.entry) return listedOffers(catalog, row.entry, character)
  const n = row.observer!
  return activityOffers(catalog, { kind: 'event', text: [n.eventTitle, n.eventSubtitle].filter(Boolean).join(' '), topic: n.eventTitle || null }, character ?? undefined)
}

const dateFmt = () => new Intl.DateTimeFormat(locale(), { month: 'short', day: 'numeric' })

/** The calendar now, and whether Observer is linked (so "not reported" means something). */
function useEventCalendar(catalog: Catalog) {
  // Not linked, `all` still has what other players' polls report on now.
  const { all, linked } = useObserverLive()
  // Quarter-hour resolution is plenty; recompute when Observer's answer changes.
  const slot = Math.floor(Date.now() / (15 * 60_000))
  const cal = useMemo(
    () => eventCalendar(catalog.event as EventEntry[], all?.events ?? [], Date.now()),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `slot` stands for `Date.now()`
    [catalog, all, slot],
  )
  return { cal, linked }
}

/**
 * The Today page's look: what's on now, every event starting on the next start day, and what
 * ended at today's server save.
 */
export function EventsToday({ catalog, character }: { catalog: Catalog; character: Character | null }) {
  const t = useT()
  const { cal, linked } = useEventCalendar(catalog)
  const list = (rows: EventRow[]) => (
    <ul className="event-list">
      {rows.map((r) => (
        <EventItem key={r.key} catalog={catalog} row={r} character={character} live={linked} />
      ))}
    </ul>
  )
  return (
    // Its heading is the Today section around it.
    <section className="card world-now">
      <WhenGroup when="now">{cal.now.length ? list(cal.now) : <p className="muted small">{linked ? t('events.noneNow') : t('events.noneNowDates')}</p>}</WhenGroup>
      <WhenGroup when="next" count={cal.next.length}>
        {list(cal.next)}
      </WhenGroup>
      <WhenGroup when="earlier" label={t('events.ended')} count={cal.ended.length}>
        {list(cal.ended)}
      </WhenGroup>
    </section>
  )
}

/** "All events": the month's calendar in a dialog. */
export function EventCalendarLink({ catalog, character, className = 'linkish small' }: { catalog: Catalog; character: Character | null; className?: string }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        {t('events.all')}
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={t('events.title')} wide>
        {open && <EventCalendar catalog={catalog} character={character} />}
      </Dialog>
    </>
  )
}

type YM = { year: number; month: number }
const shiftMonth = ({ year, month }: YM, by: number): YM => {
  const m = year * 12 + (month - 1) + by
  return { year: Math.floor(m / 12), month: (m % 12) + 1 }
}

/** A month of events as a calendar (server days), the picked one's offers below, then the undated. */
function EventCalendar({ catalog, character }: { catalog: Catalog; character: Character | null }) {
  const t = useT()
  const { cal, linked } = useEventCalendar(catalog)
  const nowMs = Date.now()
  const here = useMemo(() => {
    const p = serverParts(lastServerSaveMs(nowMs))
    return { year: p.year, month: p.month }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `nowMs` moves on with `cal` (each quarter hour), not every render
  }, [cal])
  const [shown, setShown] = useState<YM>(here)
  const [picked, setPicked] = useState<CalendarBar | null>(null)
  // The events other players' Observer shared on the days shown (Nostr), for the days past.
  const grid = monthGrid(shown.year, shown.month)
  const log = useSharedEvents(character?.world ?? '', ymd(grid.from), ymd(grid.to))
  const weeks = useMemo(() => {
    const seen = log.map((e) => {
      const [year, month, day] = e.day.split('-').map(Number) as [number, number, number]
      return { day: { year, month, day }, event: e.event }
    })
    return eventMonth(catalog.event as EventEntry[], cal, shown.year, shown.month, nowMs, seen)
  }, [catalog, cal, shown, log]) // eslint-disable-line react-hooks/exhaustive-deps -- `nowMs` moves on with `cal` (each quarter hour), not every render
  const rows = useMemo(() => new Map([...cal.now, ...cal.upcoming, ...cal.undated].map((r) => [r.key, r])), [cal])
  // One that isn't on the list now (only Observer knew it, on a day past): from what it said.
  const pickedRow: EventRow | undefined = picked
    ? (rows.get(picked.key) ??
      (picked.observer
        ? { key: picked.key, name: picked.name, entry: null, observer: picked.observer, run: null, next: null, last: null }
        : undefined))
    : undefined
  const isHere = shown.year === here.year && shown.month === here.month
  const title = new Intl.DateTimeFormat(locale(), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(Date.UTC(shown.year, shown.month - 1, 1))
  // 2024-01-01 was a Monday.
  const weekdayFmt = new Intl.DateTimeFormat(locale(), { weekday: 'short', timeZone: 'UTC' })
  const weekdays = Array.from({ length: 7 }, (_, i) => weekdayFmt.format(Date.UTC(2024, 0, 1 + i)))
  const go = (by: number) => {
    setShown((m) => shiftMonth(m, by))
    setPicked(null)
  }
  return (
    <div className="stack gap-16">
      <ObserverHint id="events-live">{t('events.hint')}</ObserverHint>
      <section className="stack gap-8">
        <div className="cal-head">
          <button type="button" className="btn btn-ghost btn-icon" onClick={() => go(-1)} aria-label={t('events.prevMonth')} title={t('events.prevMonth')}>
            <IconChevronLeft />
          </button>
          <h2 className="section-title cal-title" aria-live="polite">
            {title}
          </h2>
          <button type="button" className="btn btn-ghost btn-icon" onClick={() => go(1)} aria-label={t('events.nextMonth')} title={t('events.nextMonth')}>
            <IconChevronRight />
          </button>
          {!isHere && (
            <button type="button" className="linkish small" onClick={() => go((here.year - shown.year) * 12 + here.month - shown.month)}>
              {t('events.thisMonth')}
            </button>
          )}
        </div>
        <div className="cal">
          <div className="cal-week cal-weekdays" aria-hidden>
            {weekdays.map((d) => (
              <div key={d} className="cal-weekday">
                {d}
              </div>
            ))}
          </div>
          {weeks.map((w) => (
            <div key={`${w.days[0]!.date.month}-${w.days[0]!.date.day}`} className="cal-week" style={{ gridTemplateRows: ['var(--cal-num-h)', ...Array<string>(w.lanes).fill('auto'), 'minmax(var(--space-1), 1fr)'].join(' ') }}>
              {w.days.map((d, i) => (
                <div
                  key={i}
                  className={['cal-day', !d.inMonth && 'out', d.today && 'today'].filter(Boolean).join(' ')}
                  style={{ gridColumn: i + 1 }}
                  aria-current={d.today ? 'date' : undefined}
                >
                  <span className="cal-num">{d.date.day}</span>
                </div>
              ))}
              {w.bars.map((b) => (
                <button
                  key={`${b.key}-${b.run.startMs}`}
                  type="button"
                  className={['cal-bar', b.starts && 'starts', b.ends && 'ends', b.live && 'live', b.observer && 'observed', picked?.key === b.key && picked.run.startMs === b.run.startMs && 'picked'].filter(Boolean).join(' ')}
                  style={{ gridColumn: `${b.from + 1} / ${b.to + 2}`, gridRow: b.lane + 2 }}
                  title={`${b.name} · ${range(b.run)}`}
                  onClick={() => setPicked((p) => (p?.key === b.key && p.run.startMs === b.run.startMs ? null : b))}
                >
                  {b.live && <span className="live-dot" aria-hidden />}
                  <span className="cal-bar-name">{b.name}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
        <p className="muted small">{t('events.calNote')}</p>
        {picked && pickedRow ? (
          <ul className="event-list">
            <EventItem key={`${picked.key}-${picked.run.startMs}`} catalog={catalog} row={pickedRow} character={character} live={linked} at={picked.run} defaultOpen />
          </ul>
        ) : (
          <p className="muted small">{t('events.pick')}</p>
        )}
      </section>
      {cal.undated.length > 0 && (
        <section className="stack gap-8">
          <h2 className="section-title">{t('events.undated')}</h2>
          <p className="muted small">{t('events.undatedSub')}</p>
          <ul className="event-list">
            {cal.undated.map((r) => (
              <EventItem key={r.key} catalog={catalog} row={r} character={character} live={linked} />
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

const range = (r: Run) => `${dateFmt().format(r.startMs)} – ${dateFmt().format(r.endMs - DAY_MS / 2)}`

/** `at`: the run picked on the calendar. */
function EventItem({
  catalog,
  row,
  character,
  live,
  at,
  defaultOpen = false,
}: {
  catalog: Catalog
  row: EventRow
  character: Character | null
  live: boolean
  at?: Run
  defaultOpen?: boolean
}) {
  const t = useT()
  const [open, setOpen] = useState(defaultOpen)
  const offers = useMemo(() => offersOf(catalog, row, character), [catalog, row, character])
  // A run on now reads as usual; another one by its dates.
  const other = at && !(at.startMs <= Date.now() && Date.now() < at.endMs) ? at : null
  const when = (() => {
    if (other) {
      const days = Math.ceil((other.startMs - Date.now()) / DAY_MS)
      return other.endMs <= Date.now() ? t('events.ran', { range: range(other) }) : `${range(other)} · ${t('events.inDays', { n: Math.max(1, days) })}`
    }
    if (row.observer) return [t('events.observerOn'), row.observer.eventSubtitle].filter(Boolean).join(' · ')
    if (row.run) return `${t('events.byDates', { range: range(row.run) })}${live ? ` · ${t('events.notReported')}` : ''}`
    if (row.next) {
      const days = Math.max(1, Math.ceil((row.next.startMs - Date.now()) / DAY_MS))
      return `${range(row.next)} · ${t('events.inDays', { n: days })}`
    }
    return row.entry?.time ?? ''
  })()
  return (
    <li className={`card event-item${!other && (row.observer || row.run) ? ' on' : ''}`}>
      <button type="button" className="event-head" aria-expanded={open} onClick={() => setOpen((o) => !o)} disabled={!offers.length}>
        <span className="grow min-0">
          <span className="event-name">
            {!other && (row.observer || row.run) && <span className={row.observer ? 'live-dot' : 'live-dot off'} aria-hidden />}
            {row.name}
          </span>
          <span className="muted small event-when">{when}</span>
        </span>
        {offers.length > 0 && <OfferCount offers={offers} />}
        {offers.length > 0 && (
          <span className="event-chev" aria-hidden>
            <IconChevronDown />
          </span>
        )}
      </button>
      {!other && row.observer?.sharedBy && (
        <p className="small event-stamp shared-line">
          <SharedStampLabel stamp={row.observer.sharedBy} />
        </p>
      )}
      {open && (
        <div className="event-offers">
          <OfferGrid catalog={catalog} offers={offers} name={character?.name ?? t('events.you')} />
        </div>
      )}
    </li>
  )
}
