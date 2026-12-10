/**
 * "Now on <world>": raids, mini world changes and events Observer reports for a character's world.
 * Each one is a tile saying how many of the things it offers this character is still missing;
 * selecting a tile opens everything it offers, the ones the character already has marked as such.
 * Shows only while something is going on (or always, given what to say when nothing is) and
 * Observer is linked; until then, a hint to link it.
 */
import { useMemo, useState, type ReactNode } from 'react'
import type { RaidEntry } from '@tibia100/shared/siteData'
import { Link } from 'react-router-dom'
import { RAID_SUBAREA_LEAD_MS, worldActivity, type WorldActivity } from '@tibia100/tibia-observer'
import { METRIC_SINGULAR, type AnyEntry, type Catalog, type OutfitEntry } from '../data/catalog'
import type { Character } from '../data/characters'
import { activityOffers, possibleRaids, raidOf, type Offer, type RelatedEntry } from '../lib/observerLinks'
import { completeAddons } from '../lib/insights'
import { useOpenEntry } from '../components/EntryDetails'
import { EntryArt } from '../components/Slot'
import { IconCheck, IconChevronDown } from '../components/icons'
import { OfferCount } from '../components/OfferCount'
import { ObserverHint, OBSERVER_PATH } from './ObserverPromo'
import { MapLink, PlaceMapLink } from '../components/map/MapDialog'
import { useObserverLive } from './useObserver'
import { locale, useT, type MessageKey } from '../i18n'

const KINDS: [WorldActivity['kind'], MessageKey][] = [
  ['raid', 'world.raids'],
  ['miniWorldChange', 'world.mwc'],
  ['event', 'world.events'],
]
const time = (iso: string) => new Date(iso).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })

/**
 * `name`: the TibiaWiki raid a started raid is. A raid without one is a guess: its offers are what
 * any of the `possible` raids (TibiaWiki's, for its subarea or area) could bring.
 */
type Row = { item: WorldActivity; offers: Offer[]; missing: number; name?: string; guess?: boolean; possible?: RaidEntry[] }

export function WorldNow({
  catalog,
  character,
  kinds,
  title,
  empty,
}: {
  catalog: Catalog
  character: Character
  /** Only these kinds (all by default). */
  kinds?: WorldActivity['kind'][]
  /** Heading, instead of "Now on <world>". */
  title?: string
  /** Shown in the card when nothing is on; without it, nothing renders then. */
  empty?: ReactNode
}) {
  const { linked, all, state } = useObserverLive()
  const [shown, setShown] = useState<string | null>(null)
  const t = useT()
  const world = character.world.trim()
  const everything = useMemo<Row[]>(
    () =>
      worldActivity(all, world)
        .filter((item) => !kinds || kinds.includes(item.kind))
        .map((item) => {
          const offers = activityOffers(catalog, item, character)
          const row: Row = { item, offers, missing: offers.filter((o) => !o.owned).length }
          if (item.kind !== 'raid') return row
          const name = raidOf(catalog, item)?.name
          if (name) return { ...row, name }
          return { ...row, guess: true, possible: possibleRaids(catalog, item) }
        })
        // Chances first, then the rest as they came.
        .sort((a, b) => Number(b.missing > 0) - Number(a.missing > 0)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all, world, catalog, character, kinds?.join()],
  )
  // Observer keeps the day's raids; the ones long started go below, as earlier today.
  const rows = everything.filter((r) => !r.item.ended)
  const earlier = everything.filter((r) => r.item.ended).sort((a, b) => (b.item.start ?? '').localeCompare(a.item.start ?? ''))
  if (!world) return null
  if (!linked) {
    return (
      <ObserverHint id="world-now">
        {t('world.hint', { world, name: character.name })}
      </ObserverHint>
    )
  }
  const unwatched = state?.watch.skipped.mwc.some((w) => w.toLowerCase() === world.toLowerCase())
  if (!rows.length && !earlier.length && !unwatched && !empty) return null
  const groups = KINDS.filter(([kind]) => !kinds || kinds.includes(kind))
  const toggle = (key: string) => setShown((k) => (k === key ? null : key))
  const section = (key: string, label: string | null, list: Row[], cls?: string) => {
    const open = list.find((r) => r.item.key === shown)
    return (
      <div key={key} className={cls ? `world-now-group ${cls}` : 'world-now-group'}>
        {label && <div className="world-now-kind">{label}</div>}
        <div className="world-now-tiles">
          {list.map((r) => (
            <Tile key={r.item.key} row={r} open={r === open} onToggle={() => toggle(r.item.key)} />
          ))}
        </div>
        {open && <Panel catalog={catalog} row={open} name={character.name} />}
      </div>
    )
  }

  return (
    <section className={rows.length ? 'card world-now' : 'card world-now idle'} aria-label={title ?? t('world.nowOn', { world })}>
      <div className="world-now-head">
        <span className={rows.length ? 'live-dot' : 'live-dot off'} aria-hidden />
        <b>{title ?? t('world.nowOn', { world })}</b>
        <span className="grow" />
        <Link to={OBSERVER_PATH} className="btn btn-sm btn-ghost">
          Observer
        </Link>
      </div>
      {!rows.length && empty && <div className="world-now-empty">{empty}</div>}
      {groups.flatMap(([kind, label]) => {
        const group = rows.filter((r) => r.item.kind === kind)
        if (kind !== 'raid') return group.length ? [section(kind, groups.length > 1 ? t(label) : null, group)] : []
        // Raids by when: coming up (soonest first), on now and earlier today (latest first).
        const byStart = (a: Row, b: Row) => (a.item.start ?? '').localeCompare(b.item.start ?? '')
        const parts: [string, MessageKey, Row[], string?][] = [
          ['raid-next', 'world.raidsNext', group.filter((r) => r.item.startsAt).sort(byStart)],
          ['raid-now', 'world.raidsNow', group.filter((r) => !r.item.startsAt).sort((a, b) => byStart(b, a))],
          ['raid-earlier', 'world.earlier', earlier, 'world-now-earlier'],
        ]
        return parts
          .filter(([, , list]) => list.length)
          .map(([key, sub, list, cls]) => section(key, groups.length > 1 ? `${t(label)} · ${t(sub)}` : t(sub), list, cls))
      })}
      {unwatched && <p className="world-now-note muted">{t('world.unwatched', { world })}</p>}
    </section>
  )
}

function Tile({ row: { item, offers, missing, name, guess }, open, onToggle }: { row: Row; open: boolean; onToggle: () => void }) {
  const label = item.kind === 'raid' ? name || item.detail || item.title : item.title
  // Every raid shows its start time; the group it's in says whether that's ahead or behind.
  const at = item.kind === 'raid' ? item.start || null : null
  return (
    <button type="button" className={`world-now-tile${missing ? ' has' : ''}${guess ? ' guess' : ''}`} aria-expanded={open} onClick={onToggle}>
      <span className="world-now-tile-title">{label}</span>
      {at && <span className="world-now-time">{time(at)}</span>}
      <OfferCount offers={offers} guess={guess} />
      <span className="world-now-chev" aria-hidden>
        <IconChevronDown />
      </span>
    </button>
  )
}

function Panel({ catalog, row: { item, offers, name: raidName, guess, possible }, name }: { catalog: Catalog; row: Row; name: string }) {
  const t = useT()
  const started = item.kind === 'raid' && !item.startsAt && item.start ? t('world.startedAt', { time: time(item.start) }) : null
  const about = [
    item.kind === 'raid' ? (raidName ? item.detail : item.title) : item.detail,
    item.startsAt ? t('world.starts', { time: time(item.startsAt) }) : started,
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <div className="world-now-panel">
      {about && <p className="world-now-about">{about}</p>}
      {item.kind === 'raid' && item.message && <p className="world-now-about world-now-quote">“{item.message}”</p>}
      {guess && <RaidUnknown item={item} />}
      {item.kind === 'raid' && item.detail && (
        <p className="world-now-about">
          <PlaceMapLink place={item.detail}>{t('map.raidOnMap')}</PlaceMapLink>
        </p>
      )}
      {item.kind === 'miniWorldChange' && /oriental|yasir/i.test(item.text) && (
        <p className="world-now-about">
          <MapLink to={{ n: 'Yasir' }} />
        </p>
      )}
      {guess && possible?.length ? (
        <PossibleRaids catalog={catalog} raids={possible} offers={offers} name={name} />
      ) : offers.length ? (
        <OfferGrid catalog={catalog} offers={offers} name={name} label={guess ? t('world.couldBring', { n: offers.length }) : undefined} />
      ) : (
        <p className="world-now-about muted">{t('world.nothingListedLong')}</p>
      )}
    </div>
  )
}

/** A raid not known yet: says so, and (until it's revealed) when the subarea should be. */
function RaidUnknown({ item }: { item: WorldActivity }) {
  const t = useT()
  const start = item.start ? Date.parse(item.start) : NaN
  const sub = !!item.startsAt && !item.subarea && Number.isFinite(start) ? time(new Date(start - RAID_SUBAREA_LEAD_MS).toISOString()) : null
  return (
    <p className="world-now-unknown">
      <b>{t('world.raidUnknown')}</b>
      {sub && <span className="muted"> · {t('world.raidUnknownWhen', { sub })}</span>}
    </p>
  )
}

/**
 * Each raid a raid not yet known could be, one line each (the ones with most missing first);
 * selecting one opens what it would bring.
 */
function PossibleRaids({ catalog, raids, offers, name }: { catalog: Catalog; raids: RaidEntry[]; offers: Offer[]; name: string }) {
  const t = useT()
  const [open, setOpen] = useState<string | null>(null)
  const groups = raids
    .map((r) => {
      const keys = new Set([...(r.bosstiary ?? []).map((k) => `bosstiary:${k}`), ...(r.bestiary ?? []).map((k) => `bestiary:${k}`)])
      const own = offers.filter((o) => keys.has(`${o.metric}:${o.key}`))
      return { raid: r, offers: own, missing: own.filter((o) => !o.owned).length }
    })
    .filter((g) => g.offers.length)
    .sort((a, b) => b.missing - a.missing)
  return (
    <div className="world-now-possible">
      <div className="world-now-kind">{t('world.possibleRaids', { n: groups.length })}</div>
      {groups.map((g) => {
        const shown = open === g.raid.key
        return (
          <div key={g.raid.key} className="world-now-possible-raid">
            <button
              type="button"
              className={`world-now-tile${g.missing ? ' has' : ''}`}
              aria-expanded={shown}
              onClick={() => setOpen((k) => (k === g.raid.key ? null : g.raid.key))}
            >
              <span className="world-now-tile-title">{g.raid.name}</span>
              <OfferCount offers={g.offers} />
              <span className="world-now-chev" aria-hidden>
                <IconChevronDown />
              </span>
            </button>
            {shown && <OfferGrid catalog={catalog} offers={g.offers} name={name} />}
          </div>
        )
      })}
    </div>
  )
}

/** What something offers as thumbnails: the missing ones first, the ones `name` has marked done. */
export function OfferGrid({ catalog, offers, name, label }: { catalog: Catalog; offers: Offer[]; name: string; label?: string }) {
  const t = useT()
  const openEntry = useOpenEntry()
  const missing = offers.filter((o) => !o.owned).length
  return (
    <>
      <div className="world-now-panel-label">
        {label ?? t('world.offers', { n: offers.length })}
        <span className="world-now-legend">
          <span className="missing">{t('world.missingN', { n: missing, name })}</span>
          <span className="owned">{t('world.ownedN', { n: offers.length - missing })}</span>
        </span>
      </div>
      <ul className="world-now-gains">
        {offers.map((r) => (
          <li key={`${r.metric}:${r.key}`} className={r.owned ? 'owned' : 'missing'}>
            <button type="button" onClick={() => openEntry?.({ metric: r.metric, key: r.key })} title={r.owned ? t('cat.youHave') : undefined}>
              <span className="world-now-thumb">
                <Thumb catalog={catalog} entry={r} />
                {r.owned && (
                  <span className="world-now-owned" aria-label={t('cat.youHave')}>
                    <IconCheck />
                  </span>
                )}
              </span>
              <span className="world-now-gain-text">
                <span className="world-now-gain-name">{r.name}</span>
                <span className="world-now-gain-metric">
                  {METRIC_SINGULAR[r.metric]}
                  {r.partial === 'addons' && <span className="world-now-partial"> · {t('world.addonsMissing')}</span>}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}

function Thumb({ catalog, entry: { metric, key, name } }: { catalog: Catalog; entry: RelatedEntry }) {
  const entry = (catalog[metric] as AnyEntry[]).find((e) => e.key === key)
  const addons = entry && metric === 'outfit' ? completeAddons(entry as OutfitEntry) : undefined
  return <EntryArt metric={metric} entry={entry ?? { key, name }} addons={addons} />
}
