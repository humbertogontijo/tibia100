/**
 * Events: what's on now and what's coming, with what each one offers the selected character.
 * Our yearly events (TibiaWiki's dates) merged with what Observer reports on (see
 * `lib/eventCalendar`): Observer catches moved events, undated ones and non-yearly ones like
 * double XP; the wiki's dates give what's ahead. The Today page shows what's on and the next one
 * (`EventsToday`), with the whole calendar in a dialog (`EventCalendarLink`).
 */
import { useMemo, useState } from 'react'
import type { EventEntry } from '@tibia100/shared/siteData'
import type { AnyEntry, Catalog, Metric, OutfitEntry } from '../data/catalog'
import { hasComplete, type Character } from '../data/characters'
import { outfitComplete } from '../lib/insights'
import { eventCalendar, type EventRow, type Run } from '../lib/eventCalendar'
import { activityOffers, type Offer } from '../lib/observerLinks'
import { useObserverLive } from '../observer/useObserver'
import { ObserverHint } from '../observer/ObserverPromo'
import { OfferGrid } from '../observer/WorldNow'
import { IconChevronDown } from './icons'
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
  const { all, linked } = useObserverLive()
  // Quarter-hour resolution is plenty; recompute when Observer's answer changes.
  const slot = Math.floor(Date.now() / (15 * 60_000))
  const cal = useMemo(
    () => eventCalendar(catalog.event as EventEntry[], all?.events ?? [], Date.now()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [catalog, all, slot],
  )
  return { cal, linked }
}

/** The Today page's look: what's on now, and the next one coming. */
export function EventsToday({ catalog, character }: { catalog: Catalog; character: Character | null }) {
  const t = useT()
  const { cal, linked } = useEventCalendar(catalog)
  const next = cal.upcoming[0]
  return (
    <div className="stack gap-8">
      {cal.now.length > 0 ? (
        <ul className="event-list">
          {cal.now.map((r) => (
            <EventItem key={r.key} catalog={catalog} row={r} character={character} live={linked} />
          ))}
        </ul>
      ) : (
        <p className="muted small">{linked ? t('events.noneNow') : t('events.noneNowDates')}</p>
      )}
      {next && (
        <ul className="event-list">
          <EventItem catalog={catalog} row={next} character={character} live={linked} />
        </ul>
      )}
    </div>
  )
}

/** "All events": the whole calendar in a dialog. */
export function EventCalendarLink({ catalog, character, className = 'linkish small' }: { catalog: Catalog; character: Character | null; className?: string }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        {t('events.all')}
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={t('events.title')} wide>
        <EventCalendar catalog={catalog} character={character} />
      </Dialog>
    </>
  )
}

export function EventCalendar({ catalog, character }: { catalog: Catalog; character: Character | null }) {
  const t = useT()
  const { cal, linked } = useEventCalendar(catalog)
  return (
    <div className="stack gap-16">
      <ObserverHint id="events-live">{t('events.hint')}</ObserverHint>
      <section className="stack gap-8">
        <h2 className="section-title">{t('events.now')}</h2>
        {cal.now.length ? (
          <ul className="event-list">
            {cal.now.map((r) => (
              <EventItem key={r.key} catalog={catalog} row={r} character={character} live={linked} />
            ))}
          </ul>
        ) : (
          <p className="muted small">{linked ? t('events.noneNow') : t('events.noneNowDates')}</p>
        )}
      </section>
      <section className="stack gap-8">
        <h2 className="section-title">{t('events.upcoming')}</h2>
        <ul className="event-list">
          {cal.upcoming.map((r) => (
            <EventItem key={r.key} catalog={catalog} row={r} character={character} live={linked} />
          ))}
        </ul>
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

function EventItem({ catalog, row, character, live }: { catalog: Catalog; row: EventRow; character: Character | null; live: boolean }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const offers = useMemo(() => offersOf(catalog, row, character), [catalog, row, character])
  const range = (r: Run) => `${dateFmt().format(r.startMs)} – ${dateFmt().format(r.endMs - DAY_MS / 2)}`
  const when = (() => {
    if (row.observer) return [t('events.observerOn'), row.observer.eventSubtitle].filter(Boolean).join(' · ')
    if (row.run) return `${t('events.byDates', { range: range(row.run) })}${live ? ` · ${t('events.notReported')}` : ''}`
    if (row.next) {
      const days = Math.max(1, Math.ceil((row.next.startMs - Date.now()) / DAY_MS))
      return `${range(row.next)} · ${t('events.inDays', { n: days })}`
    }
    return row.entry?.time ?? ''
  })()
  return (
    <li className={`card event-item${row.observer || row.run ? ' on' : ''}`}>
      <button type="button" className="event-head" aria-expanded={open} onClick={() => setOpen((o) => !o)} disabled={!offers.length}>
        <span className="grow min-0">
          <span className="event-name">
            {(row.observer || row.run) && <span className={row.observer ? 'live-dot' : 'live-dot off'} aria-hidden />}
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
      {open && (
        <div className="event-offers">
          <OfferGrid catalog={catalog} offers={offers} name={character?.name ?? t('events.you')} />
        </div>
      )}
    </li>
  )
}
