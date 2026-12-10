/**
 * The world changes (the big ones, `catalog.wc`): where each happens and what it offers the
 * character, in the same rows as events. Nothing reports their state, so each says what to ask a
 * Guide NPC. Today (`/today`) shows the few with the most the character is missing; the whole list
 * is a click away (`WorldChangesLink`).
 */
import { useMemo, useState } from 'react'
import type { WorldChangeEntry } from '@tibia100/shared/siteData'
import type { Catalog } from '../data/catalog'
import type { Character } from '../data/characters'
import type { Offer } from '../lib/observerLinks'
import { OfferGrid } from '../observer/WorldNow'
import { listedOffers } from './EventCalendar'
import { IconChevronDown } from './icons'
import { OfferCount } from './OfferCount'
import { Dialog } from './ui'
import { useT } from '../i18n'

type Row = { change: WorldChangeEntry; offers: Offer[]; missing: number }

/** Every world change with its offers, the ones with most missing first. */
function useRows(catalog: Catalog, character: Character | null): Row[] {
  return useMemo(
    () =>
      (catalog.wc ?? [])
        .map((change) => {
          const offers = listedOffers(catalog, change, character)
          return { change, offers, missing: offers.filter((o) => !o.owned).length }
        })
        .sort((a, b) => b.missing - a.missing || b.offers.length - a.offers.length || a.change.name.localeCompare(b.change.name)),
    [catalog, character],
  )
}

/** Today's look: the few with the most still to get. */
export function WorldChangesToday({ catalog, character, limit = 3 }: { catalog: Catalog; character: Character | null; limit?: number }) {
  const t = useT()
  const rows = useRows(catalog, character).filter((r) => r.missing > 0)
  if (!rows.length) return <p className="muted small">{t('wc.allDone')}</p>
  return (
    <div className="stack gap-8">
      <p className="muted small">{t('wc.sub')}</p>
      <ul className="event-list">
        {rows.slice(0, limit).map((r) => (
          <WorldChangeItem key={r.change.key} catalog={catalog} row={r} character={character} />
        ))}
      </ul>
    </div>
  )
}

/** "All world changes": the whole list in a dialog. */
export function WorldChangesLink({ catalog, character, className = 'linkish small' }: { catalog: Catalog; character: Character | null; className?: string }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        {t('wc.all')}
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={t('wc.title')} wide>
        <WorldChanges catalog={catalog} character={character} />
      </Dialog>
    </>
  )
}

export function WorldChanges({ catalog, character }: { catalog: Catalog; character: Character | null }) {
  const t = useT()
  const rows = useRows(catalog, character)
  return (
    <div className="stack gap-8">
      <p className="muted small">{t('wc.sub')}</p>
      <ul className="event-list">
        {rows.map((r) => (
          <WorldChangeItem key={r.change.key} catalog={catalog} row={r} character={character} />
        ))}
      </ul>
    </div>
  )
}

function WorldChangeItem({ catalog, row: { change, offers }, character }: { catalog: Catalog; row: Row; character: Character | null }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const where = [change.location, change.keyword ? t('wc.ask', { keyword: change.keyword }) : t('wc.noGuide')].join(' · ')
  return (
    <li className="card event-item">
      <button type="button" className="event-head" aria-expanded={open} onClick={() => setOpen((o) => !o)} disabled={!offers.length}>
        <span className="grow min-0">
          <span className="event-name">{change.name}</span>
          <span className="muted small event-when">{where}</span>
        </span>
        <OfferCount offers={offers} />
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
