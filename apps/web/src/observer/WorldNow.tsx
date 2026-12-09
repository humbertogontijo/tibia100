/**
 * "Now on <world>": raids, mini world changes and events Observer reports for a character's world.
 * Each one is a tile saying how many of the things it offers this character is still missing;
 * selecting a tile opens everything it offers, the ones the character already has marked as such.
 * Shows only while something is going on (or always, given what to say when nothing is) and
 * Observer is linked; until then, a hint to link it.
 */
import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { worldActivity, type WorldActivity } from '@tibia100/tibia-observer'
import { METRIC_SINGULAR, type AnyEntry, type Catalog, type Metric, type MountEntry, type OutfitEntry } from '../data/catalog'
import type { Character } from '../data/characters'
import { activityOffers, type Offer, type RelatedEntry } from '../lib/observerLinks'
import { completeAddons } from '../lib/insights'
import { useOpenEntry } from '../components/EntryDetails'
import { CreatureArt, MountArt, OutfitArt } from '../components/LookSprite'
import { IconCheck, IconChevronDown, IconCrown, IconMount, IconScroll, IconShirt, IconSkull, IconTrophy } from '../components/icons'
import { ObserverHint, OBSERVER_PATH } from './ObserverPromo'
import { MapLink, PlaceMapLink } from '../components/map/MapDialog'
import { useObserverLive } from './useObserver'
import { locale, useT, type MessageKey } from '../i18n'

const KINDS: [WorldActivity['kind'], MessageKey][] = [
  ['raid', 'world.raids'],
  ['miniWorldChange', 'world.mwc'],
  ['event', 'world.events'],
]
const METRIC_ICON: Record<Metric, () => ReactNode> = {
  achievement: IconTrophy,
  bestiary: IconSkull,
  bosstiary: IconCrown,
  quest: IconScroll,
  outfit: IconShirt,
  mount: IconMount,
}
const time = (iso: string) => new Date(iso).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })

type Row = { item: WorldActivity; offers: Offer[]; missing: number }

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
  const rows = useMemo<Row[]>(
    () =>
      worldActivity(all, world)
        .filter((item) => !kinds || kinds.includes(item.kind))
        .map((item) => {
          const offers = activityOffers(catalog, item, character)
          return { item, offers, missing: offers.filter((o) => !o.owned).length }
        })
        // Chances first, then the rest as they came.
        .sort((a, b) => Number(b.missing > 0) - Number(a.missing > 0)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all, world, catalog, character, kinds?.join()],
  )
  if (!world) return null
  if (!linked) {
    return (
      <ObserverHint id="world-now">
        {t('world.hint', { world, name: character.name })}
      </ObserverHint>
    )
  }
  const unwatched = state?.watch.skipped.mwc.some((w) => w.toLowerCase() === world.toLowerCase())
  if (!rows.length && !unwatched && !empty) return null
  const groups = KINDS.filter(([kind]) => !kinds || kinds.includes(kind))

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
      {groups.map(([kind, label]) => {
        const group = rows.filter((r) => r.item.kind === kind)
        if (!group.length) return null
        const open = group.find((r) => r.item.key === shown)
        return (
          <div key={kind} className="world-now-group">
            {groups.length > 1 && <div className="world-now-kind">{t(label)}</div>}
            <div className="world-now-tiles">
              {group.map((r) => (
                <Tile key={r.item.key} row={r} open={r === open} onToggle={() => setShown((k) => (k === r.item.key ? null : r.item.key))} />
              ))}
            </div>
            {open && <Panel catalog={catalog} row={open} name={character.name} />}
          </div>
        )
      })}
      {unwatched && <p className="world-now-note muted">{t('world.unwatched', { world })}</p>}
    </section>
  )
}

function Tile({ row: { item, offers, missing }, open, onToggle }: { row: Row; open: boolean; onToggle: () => void }) {
  const t = useT()
  const metrics = [...new Set(offers.filter((o) => !o.owned).map((o) => o.metric))]
  const label = item.kind === 'raid' ? item.detail || item.title : item.title
  return (
    <button type="button" className={missing ? 'world-now-tile has' : 'world-now-tile'} aria-expanded={open} onClick={onToggle}>
      <span className="world-now-tile-title">{label}</span>
      {item.startsAt && <span className="world-now-time">{time(item.startsAt)}</span>}
      {missing > 0 ? (
        <span className="world-now-gain" title={offers.filter((o) => !o.owned).map((o) => o.name).join(', ')}>
          {metrics.slice(0, 3).map((m) => {
            const Icon = METRIC_ICON[m]
            return <Icon key={m} />
          })}
          <b>+{missing}</b>
          {offers.length > missing && <span className="world-now-of">/{offers.length}</span>}
        </span>
      ) : offers.length > 0 ? (
        <span className="world-now-gain all">
          <IconCheck /> {t('world.allHave', { n: offers.length })}
        </span>
      ) : (
        <span className="world-now-gain none">{t('world.nothingListed')}</span>
      )}
      <span className="world-now-chev" aria-hidden>
        <IconChevronDown />
      </span>
    </button>
  )
}

function Panel({ catalog, row: { item, offers }, name }: { catalog: Catalog; row: Row; name: string }) {
  const t = useT()
  const about = [item.kind === 'raid' ? item.title : item.detail, item.startsAt && t('world.starts', { time: time(item.startsAt) })]
    .filter(Boolean)
    .join(' · ')
  return (
    <div className="world-now-panel">
      {about && <p className="world-now-about">{about}</p>}
      {item.kind === 'raid' && item.detail && (
        <p className="world-now-about">
          <PlaceMapLink place={item.detail}>{t('map.raidOnMap')}</PlaceMapLink>
        </p>
      )}
      {item.kind === 'miniWorldChange' && /oriental|yasir/i.test(item.text) && (
        <p className="world-now-about">
          <MapLink to={{ n: 'Yasir' }} className="linkish small" />
        </p>
      )}
      {offers.length ? (
        <OfferGrid catalog={catalog} offers={offers} name={name} />
      ) : (
        <p className="world-now-about muted">{t('world.nothingListedLong')}</p>
      )}
    </div>
  )
}

/** What something offers as thumbnails: the missing ones first, the ones `name` has marked done. */
export function OfferGrid({ catalog, offers, name }: { catalog: Catalog; offers: Offer[]; name: string }) {
  const t = useT()
  const openEntry = useOpenEntry()
  const missing = offers.filter((o) => !o.owned).length
  return (
    <>
      <div className="world-now-panel-label">
        {t('world.offers', { n: offers.length })}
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

function Thumb({ catalog, entry: { metric, key } }: { catalog: Catalog; entry: RelatedEntry }) {
  const entry = (catalog[metric] as AnyEntry[]).find((e) => e.key === key)
  if (entry && (metric === 'bestiary' || metric === 'bosstiary')) return <CreatureArt metric={metric} entry={entry} />
  if (entry && metric === 'outfit') {
    const o = entry as OutfitEntry
    return <OutfitArt outfit={o} addons={completeAddons(o)} />
  }
  if (entry && metric === 'mount') return <MountArt mount={entry as MountEntry} />
  const Icon = METRIC_ICON[metric]
  return <Icon />
}
