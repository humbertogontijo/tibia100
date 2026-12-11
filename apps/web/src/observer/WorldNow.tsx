/**
 * "Now on <world>": raids, mini world changes and events Observer reports for a character's world.
 * Each one is a tile saying how many of the things it offers this character is still missing;
 * selecting a tile opens everything it offers, the ones the character already has marked as such.
 * Shows only while something is going on (or always, given what to say when nothing is) and
 * Observer is linked; until then, a hint to link it.
 *
 * Every tile has two rows: what it is and what it brings, then its details. A raid's details are its
 * stage (area revealed, subarea revealed, started, likely over) and times: the alert (when the alarm
 * sounded, or else when Observer announced it) and when it starts or started; they wrap rather than
 * hide when the tile is narrow. Opened, a raid shows its stages with their times. A raid the alarm sounded for and
 * nobody looked at yet says "New" until opened.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { RaidEntry } from '@tibia100/shared/siteData'
import { RAID_ON_MS, RAID_SUBAREA_LEAD_MS, worldActivity, type AllNotifications, type RaidStage, type SharedStamp, type WorldActivity } from '@tibia100/tibia-observer'
import { METRIC_SINGULAR, type AnyEntry, type Catalog, type OutfitEntry } from '../data/catalog'
import { useCharacters, type Character } from '../data/characters'
import { useCatalogState } from '../data/CatalogProvider'
import { activityOffers, miniWorldChange, possibleRaids, raidBroadcasts, raidOf, type Offer, type RelatedEntry } from '../lib/observerLinks'
import { completeAddons } from '../lib/insights'
import { useOpenEntry } from '../components/OpenEntry'
import { EntryArt } from '../components/Slot'
import { IconBell, IconCheck, IconChevronDown, IconMapPin, IconUser } from '../components/icons'
import { SharedStampLabel } from '../components/NostrAuthor'
import { shortKey } from '../nostr/settings'
import { Dialog } from '../components/ui'
import { OfferCount } from '../components/OfferCount'
import { WhenGroup, type When } from '../components/WhenGroup'
import { ObserverHint } from './ObserverPromo'
import { MapLink, PlaceMapLink } from '../components/map/MapDialog'
import { useObserverLive } from './useObserver'
import { useNotifications } from '../data/notifications'
import { raidKey } from '../lib/raidAlarm'
import type { NotificationEntry } from '../lib/notificationLog'
import { locale, useT, type MessageKey } from '../i18n'

const STAGE_LABEL: Record<RaidStage, MessageKey> = {
  area: 'world.stageArea',
  subarea: 'world.stageSubarea',
  started: 'world.stageStarted',
  over: 'world.stageOver',
}

const KINDS: [WorldActivity['kind'], MessageKey][] = [
  ['raid', 'world.raids'],
  ['miniWorldChange', 'world.mwc'],
  ['event', 'world.events'],
]
const time = (iso: string) => new Date(iso).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
/** To the second: Observer's raid times are, and so are the game's broadcasts. */
const timeSec = (ms: number) => new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' })

/** "in 23 min", "12 min ago", "3 hr ago" (`narrow`: "in 23m", "12m ago"). */
export function relTime(ms: number, now: number, style: 'short' | 'narrow' = 'short'): string {
  const min = Math.round((ms - now) / 60_000)
  const fmt = new Intl.RelativeTimeFormat(locale(), { numeric: 'auto', style })
  return Math.abs(min) < 90 ? fmt.format(min, 'minute') : fmt.format(Math.round(min / 60), 'hour')
}

/** The clock, ticking every 30 s (for "in 23 min"). */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(id)
  }, [])
  return now
}

/**
 * `name`: the TibiaWiki raid a started raid is. A raid without one is a guess: its offers are what
 * any of the `possible` raids (TibiaWiki's, for its subarea or area) could bring.
 */
type Row = { item: WorldActivity; offers: Offer[]; missing: number; name?: string; guess?: boolean; possible?: RaidEntry[]; location?: string }

/** `item` as `character` sees it: what it offers them, and a raid's name (or that it is a guess). */
function rowOf(catalog: Catalog, character: Character, item: WorldActivity): Row {
  const offers = activityOffers(catalog, item, character)
  const row: Row = { item, offers, missing: offers.filter((o) => !o.owned).length }
  if (item.kind === 'miniWorldChange') {
    const location = miniWorldChange(catalog, item)?.location
    // The board's variant ("portal by the river near Drefia") says more than the change's area.
    return { ...row, location: item.key.startsWith('board:') && item.detail ? [item.detail, location].filter(Boolean).join(' · ') : location }
  }
  if (item.kind !== 'raid') return row
  const name = raidOf(catalog, item)?.name
  if (name) return { ...row, name }
  return { ...row, guess: true, possible: possibleRaids(catalog, item) }
}

export function WorldNow({
  catalog,
  character,
  kinds,
  empty,
  extra,
  note,
  preview,
}: {
  catalog: Catalog
  character: Character
  /** Only these kinds (all by default). */
  kinds?: WorldActivity['kind'][]
  /** Shown in the card when nothing is on; without it, nothing renders then. */
  empty?: ReactNode
  /** More of what's on, from elsewhere than Observer (the World Board); with it, the card shows unlinked too. */
  extra?: WorldActivity[]
  /** Below everything, inside the card. */
  note?: ReactNode
  /** Show this instead of Observer's answer (a preview of what another player shared): no "new" marks, no hints. */
  preview?: Partial<AllNotifications>
}) {
  const live = useObserverLive()
  const { linked, state } = preview ? { linked: true, state: null } : live
  const all = (preview as AllNotifications | undefined) ?? live.all
  const [shown, setShown] = useState<string | null>(null)
  const t = useT()
  const now = useNow()
  const { history, markRead } = useNotifications()
  const world = character.world.trim()
  const unread = new Set(preview ? [] : history.filter((e) => !e.read).map((e) => e.key))
  const sounded = new Map(preview ? [] : history.map((e) => [e.key, e.at]))
  const keyOf = (item: WorldActivity) => (item.kind === 'raid' && item.raidId ? raidKey(world, item.raidId) : null)
  const everything = useMemo<Row[]>(
    () =>
      [...worldActivity(all, world), ...(extra ?? [])]
        .filter((item) => !kinds || kinds.includes(item.kind))
        .map((item) => rowOf(catalog, character, item))
        // Chances first, then the rest as they came.
        .sort((a, b) => Number(b.missing > 0) - Number(a.missing > 0)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `kinds?.join()` stands for `kinds`, a new array each render
    [all, world, catalog, character, kinds?.join(), extra],
  )
  // Observer keeps the day's raids; the ones long started go below, as earlier today.
  const rows = everything.filter((r) => !r.item.ended)
  const earlier = everything.filter((r) => r.item.ended).sort((a, b) => (b.item.start ?? '').localeCompare(a.item.start ?? ''))
  if (!world) return null
  // Not linked, `all` is what other players' polls saw: shown when it has something.
  if (!linked && !extra && !everything.length) {
    return (
      <ObserverHint id="world-now">
        {t('world.hint', { world, name: character.name })}
      </ObserverHint>
    )
  }
  const unwatched = state?.watch.skipped.mwc.some((w) => w.toLowerCase() === world.toLowerCase())
  if (!rows.length && !earlier.length && !unwatched && !empty && !note) return null
  const groups = KINDS.filter(([kind]) => !kinds || kinds.includes(kind))
  const toggle = (row: Row) => {
    const key = keyOf(row.item)
    if (key && unread.has(key)) markRead([key])
    setShown((k) => (k === row.item.key ? null : row.item.key))
  }
  const section = (key: string, list: Row[], head: { when?: When; label?: string; prefix?: string }) => {
    const open = list.find((r) => r.item.key === shown)
    return (
      <WhenGroup key={key} {...head}>
        <div className="world-now-tiles">
          {list.map((r) => (
            <Tile
              key={r.item.key}
              row={r}
              now={now}
              open={r === open}
              fresh={unread.has(keyOf(r.item) ?? '')}
              sounded={sounded.get(keyOf(r.item) ?? '')}
              onToggle={() => toggle(r)}
            />
          ))}
        </div>
        {open && <Panel catalog={catalog} row={open} name={character.name} />}
      </WhenGroup>
    )
  }

  // With raids, what to say when none is on goes under On now.
  const hasRaids = groups.some(([kind]) => kind === 'raid')
  return (
    // Its heading is the Today section around it.
    <section className={rows.length ? 'card world-now' : 'card world-now idle'}>
      {!rows.length && empty && !hasRaids && <div className="world-now-empty">{empty}</div>}
      {groups.flatMap(([kind, label]) => {
        const group = rows.filter((r) => r.item.kind === kind)
        if (kind !== 'raid') {
          if (!group.length) return []
          return [section(kind, group, { label: groups.length > 1 ? t(label) : undefined })]
        }
        // Raids by when: coming up (soonest first), on now and earlier today (latest first).
        const byStart = (a: Row, b: Row) => (a.item.start ?? '').localeCompare(b.item.start ?? '')
        const parts: [When, Row[]][] = [
          ['next', group.filter((r) => r.item.startsAt).sort(byStart)],
          ['now', group.filter((r) => !r.item.startsAt).sort((a, b) => byStart(b, a))],
          ['earlier', earlier],
        ]
        const prefix = groups.length > 1 ? t(label) : undefined
        return parts.flatMap(([when, list]) => {
          if (list.length) return [section(`raid-${when}`, list, { when, prefix })]
          if (when !== 'now' || !empty) return []
          return [
            <WhenGroup key="raid-now" when="now" prefix={prefix}>
              {empty}
            </WhenGroup>,
          ]
        })
      })}
      {unwatched && <p className="world-now-note muted">{t('world.unwatched', { world })}</p>}
      {note}
    </section>
  )
}

const clock = (ms: number) => time(new Date(ms).toISOString())

/** A tile for what Observer doesn't report (world changes, the catalog's lists): `Tile`'s look. */
export type PlainTile = {
  key: string
  title: string
  /** Its second line (cut when long); with `pin`, a place. */
  line?: string
  pin?: boolean
  offers: Offer[]
  /** Above its offers when opened. */
  about?: ReactNode
}

/** Tiles like the ones Observer's activity shows, one opened at a time below them. */
export function TileGrid({ catalog, tiles, name }: { catalog: Catalog; tiles: PlainTile[]; name: string }) {
  const t = useT()
  const [shown, setShown] = useState<string | null>(null)
  const open = tiles.find((x) => x.key === shown)
  return (
    <div className="world-now-group">
      <div className="world-now-tiles">
        {tiles.map((x) => (
          <button
            key={x.key}
            type="button"
            className={`world-now-tile${x.offers.some((o) => !o.owned) ? ' has' : ''}`}
            aria-expanded={x === open}
            onClick={() => setShown((k) => (k === x.key ? null : x.key))}
          >
            <span className="world-now-tile-body">
              <span className="world-now-tile-row">
                <span className="world-now-tile-title" title={x.title}>
                  {x.title}
                </span>
                <OfferCount offers={x.offers} />
              </span>
              <TileLine cls="world-now-line-text" lead={x.pin ? <IconMapPin /> : undefined} main={x.line} />
            </span>
            <span className="world-now-chev" aria-hidden>
              <IconChevronDown />
            </span>
          </button>
        ))}
      </div>
      {open && (
        <div className="world-now-panel">
          {open.about}
          {open.offers.length ? (
            <OfferGrid catalog={catalog} offers={open.offers} name={name} />
          ) : (
            <p className="world-now-about muted">{t('world.nothingListedLong')}</p>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * A tile, the same for raids, mini world changes and events: what it is and what it brings, then one
 * compact line (see `TileLine`) of what matters about it at a glance. Its description and the rest
 * are a click away, in its panel.
 */
function Tile({
  row,
  now,
  open,
  fresh,
  sounded,
  onToggle,
}: {
  row: Row
  now: number
  open: boolean
  fresh: boolean
  /** When the raid alarm sounded for it (ms), if it did. */
  sounded?: number
  onToggle: () => void
}) {
  const t = useT()
  const { item, offers, missing, name, guess } = row
  const raid = item.kind === 'raid'
  const label = raid ? name || item.detail || item.title : item.title
  // A known raid's place goes on the second row (like a mini world change); before that the place is the title.
  const where = raid && name ? item.detail : ''
  return (
    <button
      type="button"
      className={`world-now-tile${missing ? ' has' : ''}${guess ? ' guess' : ''}${fresh ? ' fresh' : ''}`}
      aria-expanded={open}
      onClick={onToggle}
    >
      <span className="world-now-tile-body">
        <span className="world-now-tile-row">
          {fresh && <span className="world-now-new">{t('notif.new')}</span>}
          <span className="world-now-tile-title" title={label}>
            {label}
          </span>
          {item.sharedBy && <SharedMark stamp={item.sharedBy} />}
          <OfferCount offers={offers} guess={guess} />
        </span>
        {raid ? (
          <>
            {where && <TileLine cls="world-now-line-text" lead={<IconMapPin />} main={where} />}
            <RaidLine item={item} now={now} sounded={sounded} />
          </>
        ) : (
          <OtherLine row={row} />
        )}
      </span>
      <span className="world-now-chev" aria-hidden>
        <IconChevronDown />
      </span>
    </button>
  )
}

/** On a tile (a button, so no menu inside): that another player shared it, and who. */
function SharedMark({ stamp }: { stamp: SharedStamp }) {
  const t = useT()
  const who = stamp.name ?? (stamp.pubkey ? shortKey(stamp.pubkey) : t('stamp.aLink'))
  return (
    <span className="world-now-shared" title={t('stamp.tileTitle', { who })}>
      <IconUser /> {who}
    </span>
  )
}

/**
 * A tile's second line: something before (`lead`), the main fact (`main`, kept whole), and a
 * secondary one at the end (`end`, the first to be cut when the tile is narrow).
 */
function TileLine({ lead, main, end, endTitle, cls }: { lead?: ReactNode; main?: ReactNode; end?: ReactNode; endTitle?: string; cls?: string }) {
  if (!lead && !main && !end) return null
  return (
    <span className={`world-now-tile-meta world-now-line${cls ? ` ${cls}` : ''}`}>
      {lead}
      {main && (
        <span className="world-now-line-main" title={typeof main === 'string' ? main : undefined}>
          {main}
        </span>
      )}
      {end && (
        <span className="world-now-line-end" title={endTitle}>
          {end}
        </span>
      )}
    </span>
  )
}

/**
 * A mini world change: where it is (its description when the catalog doesn't say). When it ends is
 * on its group: they all change at server save (Observer's reports drop them then). An event: what
 * Observer says of it ("Starts today").
 */
function OtherLine({ row: { item, location } }: { row: Row }) {
  return (
    <TileLine
      cls="world-now-line-text"
      lead={location ? <IconMapPin /> : undefined}
      main={(item.kind === 'miniWorldChange' && location) || item.detail || undefined}
    />
  )
}

const STEPS: RaidStage[] = ['area', 'subarea', 'started']

/**
 * A raid's line: its stage as three steps (area, subarea, started), when it starts or started (the
 * group says which) and how long until or since, and its alert: a bell with when the alarm sounded
 * (accent), or when Observer announced it (muted) when it didn't.
 */
function RaidLine({ item, now, sounded }: { item: WorldActivity; now: number; sounded?: number }) {
  const t = useT()
  const start = item.start ? Date.parse(item.start) : NaN
  const announced = item.announced ? Date.parse(item.announced) : NaN
  const alertAt = sounded ?? (Number.isFinite(announced) ? announced : null)
  const current = item.stage === 'over' ? STEPS.length : STEPS.indexOf(item.stage ?? 'area')
  const stageTitle = item.stage ? t(STAGE_LABEL[item.stage]) : undefined
  const alertTitle = [
    Number.isFinite(announced) ? `${t('world.announced', { time: clock(announced) })} (${relTime(announced, now)})` : '',
    sounded != null ? `${t('world.alerted', { time: clock(sounded) })} (${relTime(sounded, now)})` : t('world.noAlarm'),
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <TileLine
      cls="world-now-line-raid"
      lead={
        item.stage && (
          <span className={`world-now-steps stage-${item.stage}`} role="img" aria-label={stageTitle} title={stageTitle}>
            {STEPS.map((s, i) => (
              <span key={s} className={i < current ? 'done' : i === current ? 'now' : undefined} />
            ))}
          </span>
        )
      }
      main={
        Number.isFinite(start) && (
          <span title={t(item.startsAt ? 'world.starts' : 'world.startedAt', { time: clock(start) })}>
            <b>{clock(start)}</b>
            {!item.ended && <span> · {relTime(start, now, 'narrow')}</span>}
          </span>
        )
      }
      end={
        alertAt != null && (
          <span className={sounded != null ? 'world-now-alert rang' : 'world-now-alert'}>
            <IconBell />
            {clock(alertAt)}
          </span>
        )
      }
      endTitle={alertTitle}
    />
  )
}

function Panel({
  catalog,
  row: { item, offers, name: raidName, guess, possible },
  name,
  hideTitle,
}: {
  catalog: Catalog
  row: Row
  name: string
  /** The host already shows the raid's name (e.g. `RaidDialog`'s title). */
  hideTitle?: boolean
}) {
  const t = useT()
  // A raid's place and times are in its timeline.
  const about = item.kind === 'raid' ? '' : item.detail
  return (
    <div className="world-now-panel">
      {!hideTitle && raidName && <h4 className="world-now-panel-title">{raidName}</h4>}
      {about && <p className="world-now-about">{about}</p>}
      {item.sharedBy && (
        <p className="world-now-about small shared-line">
          <SharedStampLabel stamp={item.sharedBy} />
        </p>
      )}
      {guess && <RaidUnknown />}
      {item.kind === 'raid' && item.stage && <RaidTimeline catalog={catalog} item={item} known={!!raidName} />}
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

/**
 * A raid from the notification history, as a dialog: its name on top, then what a raid tile opens
 * (`Panel`), as Observer reports it now. Once Observer stops reporting it, the history's details.
 */
export function RaidDialog({ raid, onClose }: { raid: NotificationEntry; onClose: () => void }) {
  const t = useT()
  const { catalog } = useCatalogState()
  const { all } = useObserverLive()
  const characters = useCharacters()
  const now = useNow()
  const sameWorld = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
  // The character whose raid alarm wanted it, else one on its world.
  const character =
    characters.find((c) => raid.characters.includes(c.id)) ?? characters.find((c) => c.source.kind !== 'shared' && sameWorld(c.world, raid.world))
  const item = worldActivity(all, raid.world, now).find((i) => i.kind === 'raid' && !!i.raidId && raidKey(raid.world, i.raidId) === raid.key)
  const row = catalog && character && item ? rowOf(catalog, character, item) : undefined
  const where = [raid.area, raid.subarea].filter(Boolean).join(' · ')
  return (
    <Dialog open onClose={onClose} title={row?.name || raid.name || where || t('notif.raidOn', { world: raid.world })} subtitle={raid.world} wide>
      {!item ? (
        <p className="world-now-about muted">{t('notif.raidGone')}</p>
      ) : row && catalog && character ? (
        <Panel catalog={catalog} row={row} name={character.name} hideTitle />
      ) : null}
    </Dialog>
  )
}

type Moment = {
  key: string
  /** When: a time, "~" a time when it's a guess, or "then" for a broadcast Observer doesn't report. */
  at: string
  label?: string
  detail?: string
  quote?: string
  state: 'done' | 'now' | 'next'
}

/**
 * A raid, as it went or will go, one moment a line: its area revealed, its subarea, its start with
 * the first broadcast (the one Observer reports, at the start), the broadcasts after it (TibiaWiki's,
 * in order, with no time: the wiki's timing can be off by minutes), and when it's likely over.
 * Moments still to come are muted; a guessed time has a "~".
 */
function RaidTimeline({ catalog, item, known }: { catalog: Catalog; item: WorldActivity; known: boolean }) {
  const t = useT()
  const start = item.start ? Date.parse(item.start) : NaN
  const hasStart = Number.isFinite(start)
  // Observer's times are to the second; so is everything worked out from them.
  const at = (ms: number, guess = false) => `${guess ? '~' : ''}${timeSec(ms)}`
  const order: RaidStage[] = ['area', 'subarea', 'started', 'over']
  const current = order.indexOf(item.stage!)
  const state = (stage: RaidStage): Moment['state'] => {
    const i = order.indexOf(stage)
    return i < current ? 'done' : i === current ? 'now' : 'next'
  }
  const later = known ? raidBroadcasts(raidOf(catalog, item)?.messages ?? []).slice(1) : []
  const subAt = item.revealed?.subarea ? Date.parse(item.revealed.subarea) : hasStart ? start - RAID_SUBAREA_LEAD_MS : NaN
  const moments: Moment[] = [
    {
      key: 'area',
      at: item.revealed?.area ? timeSec(Date.parse(item.revealed.area)) : '',
      label: t('world.stageArea'),
      detail: item.area,
      state: state('area'),
    },
    {
      key: 'subarea',
      at: Number.isFinite(subAt) ? at(subAt, !item.revealed?.subarea) : '',
      label: t('world.stageSubarea'),
      detail: item.subarea || undefined,
      state: state('subarea'),
    },
    {
      key: 'started',
      at: hasStart ? at(start) : '',
      label: t('world.stageStarted'),
      quote: item.message,
      state: state('started'),
    },
    ...later.map((quote, i): Moment => ({ key: `then-${i}`, at: t('world.broadcastLater'), quote, state: state('started') })),
    ...(hasStart
      ? [{ key: 'over', at: at(start + RAID_ON_MS, true), label: t('world.stageOver'), state: state('over') } satisfies Moment]
      : []),
  ]
  return (
    <div className="world-now-timeline-wrap">
      <ol className="world-now-timeline" aria-label={t('world.stages')}>
        {moments.map((m) => (
          <li key={m.key} className={m.state}>
            <span className="world-now-timeline-at">{m.at}</span>
            <span className="world-now-timeline-dot" aria-hidden />
            <span className="world-now-timeline-what">
              {m.label && (
                <span>
                  <b>{m.label}</b>
                  {m.detail && <span className="muted"> · {m.detail}</span>}
                </span>
              )}
              {m.quote && <span className="world-now-quote">“{m.quote}”</span>}
            </span>
          </li>
        ))}
      </ol>
      {later.length > 0 && <p className="world-now-broadcasts-note muted">{t('world.broadcastsNote')}</p>}
    </div>
  )
}

/** A raid not known yet: says so (its timeline says when the subarea and the start come). */
function RaidUnknown() {
  const t = useT()
  return (
    <p className="world-now-unknown">
      <b>{t('world.raidUnknown')}</b>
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
