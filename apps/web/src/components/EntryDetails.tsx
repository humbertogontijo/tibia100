/**
 * Details for one catalog entry or title. Every kind fills the same sections (`DetailsSections`) and
 * `DetailsFrame` lays them out in one order, so the dialogs read alike: what it is, the character's
 * hold on it, how to get it, the kind's own sections (a monster's spawn statistics), how rare it is,
 * and the bazaar characters sold with it. The footer updates the character (`EntryEditor`).
 */
import { useDeferredValue, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  animusPct,
  echoPct,
  entryPopulation,
  holderPct,
  isMonsterKind,
  isMonsterMetric,
  METRIC_SINGULAR,
  STEP_LABEL,
  STEP_MAX,
  titlePct,
  type BestiaryEntry,
  type BosstiaryEntry,
  type MonsterMetric,
  type AchievementEntry,
  type AnyEntry,
  type Catalog,
  type EntryKind,
  type Metric,
  type OutfitEntry,
  type TitleEntry,
} from '../data/catalog'
import type { Character } from '../data/characters'
import { warmBazaar } from '../data/bazaarFiles'
import { allHolderRows, holderPage, loadHolderSet, type AuctionRow, type HolderList, type HolderSet } from '../data/holders'
import { auctionPath } from '../data/lookup'
import { howToGet } from '../lib/howToGet'
import { completeAddons, outfitCompleteHolders, outfitFullPct } from '../lib/insights'
import { hasEcho } from '../lib/progress'
import { ownedTitles, titleName } from '../lib/titles'
import { formatPct, oneIn, tierOf } from '../lib/rarity'
import { EntryArt, Slot } from './Slot'
import { EntryBadges } from './EntryControls'
import { MonsterArt } from './LookSprite'
import { ITEM_ATLAS_URL, itemCell, useItemAtlas } from '../data/items'
import { CategoryIcon } from './CategoryIcon'
import { assetUrl } from '../lib/paths'
import { MONSTER_ELEMENTS, useMonsterStats, type MonsterElement } from '../data/monsters'
import { killThresholds } from '../data/characterFile'
import { asBossClass, BOSS_STEP_POINTS, monsterCharmPoints, monsterEchoPoints } from '@tibia100/shared/completion'
import { Dialog, Segmented, StepBar, TierBadge } from './ui'
import { MonsterMapLink } from './map/MapDialog'
import { MonsterSpawn } from './MonsterSpawn'
import { IconEdit } from './icons'
import { EntryUpdateBar } from './EntryEditor'
import { applyEdit, type EntryEdit } from '../lib/entryEdit'
import { entryRow, type EntryProgress } from '../lib/entryRow'
import { fmt, fmtDate, t, useLang, useT } from '../i18n'

const fmtDay = (d: string) => {
  const ms = Date.parse(`${d}T00:00:00Z`)
  return Number.isNaN(ms) ? d : fmtDate(ms, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' })
}

/** What the details dialog shows: a catalog list's entry, or a title. */
export type DetailsEntry = AnyEntry | TitleEntry

/**
 * A details dialog's content. `DetailsFrame` always shows the sections in this order; a kind leaves
 * out the ones it has nothing for.
 */
type DetailsSections = {
  /** What it is: its art and the facts that identify it (a monster's is the Cyclopedia page: its
   * sheet and loot). */
  sheet: ReactNode
  /** The viewed character's hold on it, or each compared character's. */
  status?: ReactNode
  /** How to get it. */
  about?: ReactNode
  /** The kind's own sections, each with its heading (a monster's spawn statistics). */
  extra?: ReactNode
  /** How many bazaar characters have it. */
  rarity?: ReactNode
  /** The bazaar auctions that had it: one list, or several to switch between (a monster's completed
   * bestiary entry, Animus Mastery and Echo Warden). */
  soldWith?: HolderSource[]
}

/** One "sold with" list: the holder list and key to read, and how many it should hold. */
type HolderSource = { list: HolderList; key: string; n: number; label?: string }

function DetailsFrame({
  catalog,
  title,
  subtitle,
  wide,
  onClose,
  footer,
  sections: { sheet, status, about, extra, rarity, soldWith },
}: {
  catalog: Catalog
  title: string
  subtitle: string
  wide?: boolean
  onClose: () => void
  /** The character's update (its button, or its controls once open). */
  footer?: ReactNode
  sections: DetailsSections
}) {
  const t = useT()
  return (
    <Dialog open wide={wide} onClose={onClose} title={title} subtitle={<span className="capitalize">{subtitle}</span>} footer={footer}>
      {sheet}
      {status && <DetailsSection title={t('details.progress')}>{status}</DetailsSection>}
      {about}
      {extra}
      {rarity && <DetailsSection title={t('details.rarity')}>{rarity}</DetailsSection>}
      {soldWith && soldWith.length > 0 && <SoldWith catalog={catalog} sources={soldWith} onNavigate={onClose} />}
    </Dialog>
  )
}

function DetailsSection({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="details-section">
      <h3 className="details-h">
        {title}
        {aside && <> {aside}</>}
      </h3>
      {children}
    </section>
  )
}

export function EntryDetailsDialog({
  catalog,
  metric,
  entry,
  onClose,
  character,
  compare,
  world,
  onUpdate,
}: {
  catalog: Catalog
  metric: EntryKind
  entry: DetailsEntry | null
  onClose: () => void
  /** The character whose hold on it is shown (none: nobody's). */
  character?: Character
  /** Characters side by side: which of them has it. Replaces `character`. */
  compare?: Character[]
  /** A world spawn: the world to give today's chance on (none: every world's). */
  world?: string
  /** Saves `character` updated from the dialog. Without it (a shared character, comparing) there's
   * no update button. */
  onUpdate?: (next: Character) => void
}) {
  useLang()
  // While updating, the dialog shows the draft (the sheet's kill bar and corner marks too); its
  // controls are the footer's. The draft is the edits made, applied to the character as it is now,
  // so a save made meanwhile (Undo, another tab) isn't overwritten by a stale copy.
  const [edits, setEdits] = useState<EntryEdit[] | null>(null)
  const draft = useMemo(
    () => (edits && character && entry ? edits.reduce((c, e) => applyEdit(catalog, c, metric, entry.key, e), character) : null),
    [edits, character, catalog, metric, entry],
  )
  if (!entry) return null
  const shown = draft ?? character
  const owners = (compare ?? (shown ? [shown] : [])).map((c) => ownerOf(catalog, c, metric, entry))
  const onEdit = (e: EntryEdit) => setEdits((es) => es && [...es, e])
  const ctx: KindContext = {
    catalog,
    owners,
    single: compare ? undefined : owners[0],
  }
  const footer =
    character && onUpdate && !compare ? (
      draft ? (
        <EntryUpdateBar
          kind={metric}
          entry={entry}
          sex={draft.sex ?? 'male'}
          progress={entryProgress(catalog, metric, entry, draft)}
          onEdit={onEdit}
          // By what the controls show, so ticking something and back leaves Save off.
          changed={
            JSON.stringify(entryProgress(catalog, metric, entry, draft)) !==
            JSON.stringify(entryProgress(catalog, metric, entry, character))
          }
          onSave={() => {
            onUpdate(draft)
            setEdits(null)
          }}
          onCancel={() => setEdits(null)}
        />
      ) : (
        <button type="button" className="btn btn-primary" onClick={() => setEdits([])}>
          <IconEdit />
          {t('details.update', { name: character.name })}
        </button>
      )
    ) : undefined
  if (metric === 'title') {
    const e = entry as TitleEntry
    return (
      <DetailsFrame
        catalog={catalog}
        title={titleName(e, { sex: character?.sex ?? 'male' })}
        subtitle={t('details.kindTitle')}
        onClose={onClose}
        footer={footer}
        sections={titleSections(ctx, e)}
      />
    )
  }
  return (
    <DetailsFrame
      catalog={catalog}
      title={entry.name}
      subtitle={METRIC_SINGULAR[metric]}
      wide={isMonsterMetric(metric)}
      onClose={onClose}
      footer={footer}
      sections={
        isMonsterMetric(metric) ? monsterSections(ctx, metric, entry as AnyEntry, world) : itemSections(ctx, metric, entry as AnyEntry)
      }
    />
  )
}

type KindContext = {
  catalog: Catalog
  /** Whose hold on it to show: the viewed character, or the compared ones. */
  owners: EntryOwner[]
  /** The viewed character's, when it's one character (not comparing). */
  single?: EntryOwner
}

/** Where a character stands on the entry, as the edit controls read it. */
function entryProgress(catalog: Catalog, kind: EntryKind, entry: DetailsEntry, c: Character): EntryProgress {
  if (kind === 'title') {
    const owned = ownedTitles(catalog, c).has(entry.key)
    return { owned, complete: owned }
  }
  return entryRow(catalog, kind, entry as AnyEntry, c)
}

/** The account it takes, beside the art. */
const accountTag = (entry: AnyEntry) => (
  <span key="acct" className="tag">
    {entry.free ? t('acctType.free') : t('acctType.premium')}
  </span>
)

/** Achievements, quests, outfits and mounts. */
function itemSections({ catalog, owners }: KindContext, metric: Exclude<Metric, MonsterMetric>, entry: AnyEntry): DetailsSections {
  const ach = metric === 'achievement' ? (entry as AchievementEntry) : null
  const outfit = metric === 'outfit' ? (entry as OutfitEntry) : null
  const how = howToGet(catalog, metric, entry)
  // Outfits are ranked by how many have them complete (with their addons).
  const pct = outfit ? outfitFullPct(catalog, outfit) : holderPct(catalog, metric, entry)
  const holders = outfit ? outfitCompleteHolders(outfit) : entry.holders
  const holdersKey =
    outfit && outfit.addonRule !== 'none'
      ? outfit.addonRule === 'one'
        ? 'details.holdersOneAddon'
        : 'details.holdersBoth'
      : 'details.holders'
  const tags = [
    accountTag(entry),
    ach?.points != null && (
      <span key="pts" className="tag">
        {t('details.points', { n: ach.points })}
      </span>
    ),
    ach?.grade != null && (
      <span key="grade" className="tag">
        {t('cat.grade', { n: ach.grade })}
      </span>
    ),
    ach?.secret && (
      <span key="secret" className="tag">
        {t('plan.secret')}
      </span>
    ),
  ]
  return {
    sheet: (
      <ItemSheet
        art={<EntryArt metric={metric} entry={entry} addons={outfit ? completeAddons(outfit) : undefined} />}
        text={ach?.description}
        tags={tags}
      />
    ),
    status: owners.length > 0 && <OwnerList kind={metric} owners={owners} outfit={outfit} />,
    about: (how.length > 0 || ach?.spoiler) && (
      <DetailsSection title={t('details.howToGet')}>
        <div className="details-text">
          {how.map((line, i) => (
            <p key={i}>{line}</p>
          ))}
          {ach?.spoiler && (
            <details className="spoiler">
              <summary>{t('details.spoiler')}</summary>
              <p>{ach.spoiler}</p>
            </details>
          )}
        </div>
      </DetailsSection>
    ),
    rarity: (
      <>
        <RarityLine pct={pct} holders={holders} holdersKey={holdersKey} noneKey="details.none" />
        <SinceNote entry={entry} />
        {outfit && outfit.holders != null && outfit.addonRule !== 'none' && (
          <p className="muted small">
            {t('details.addonCounts', { outfit: outfit.holders, a1: outfit.addons[0], a2: outfit.addons[1] })}
            {outfit.addonRule === 'one' ? ` ${t('details.onlyOne')}` : ` · ${t('details.both', { n: outfit.addons[2] })}`}
          </p>
        )}
      </>
    ),
    soldWith: sources([metric, entry.key, entry.holders]),
  }
}

/** The "sold with" lists that have anyone, from [list, key, count, label]. */
const sources = (...lists: [HolderList, string, number | null | undefined, string?][]): HolderSource[] =>
  lists.flatMap(([list, key, n, label]) => (n ? [{ list, key, n, label }] : []))

/** Bestiary and bosstiary: the Cyclopedia sheet, then spawns and loot; bestiary monsters also
 * have their Animus Mastery and Echo Warden. */
function monsterSections(
  { catalog, owners, single }: KindContext,
  metric: MonsterMetric,
  entry: AnyEntry,
  world: string | undefined,
): DetailsSections {
  const b = metric === 'bestiary' ? (entry as BestiaryEntry) : null
  const steps = (entry as BestiaryEntry | BosstiaryEntry).steps
  // Monsters with step counts show their rarity per step.
  const reach = steps != null && steps.reduce((a, c) => a + c, 0) > 0
  return {
    // The Cyclopedia's page: the sheet and the loot.
    sheet: (
      <>
        <MonsterSheet catalog={catalog} metric={metric} entry={entry} owner={single} />
        <MonsterFacts entry={entry} />
      </>
    ),
    // One character's step, Animus Mastery and Echo Warden are on the sheet (its kill bar and the
    // art's corner marks); only compared characters get a list.
    status: single == null && owners.length > 0 && <OwnerList kind={metric} owners={owners} />,
    extra: <MonsterSpawn monsterKey={entry.key} world={world} />,
    rarity: (
      <>
        {reach ? (
          <StepReach metric={metric} steps={steps!} population={entryPopulation(catalog, metric, entry)} />
        ) : (
          <RarityLine
            pct={holderPct(catalog, metric, entry)}
            holders={entry.holders}
            holdersKey={metric === 'bosstiary' ? 'details.holdersMastery' : 'details.holdersCompleted'}
            noneKey={metric === 'bosstiary' ? 'details.noneMastery' : 'details.noneCompleted'}
          />
        )}
        <SinceNote entry={entry} />
        {b && (
          <RarityLine
            label={t('details.animus')}
            pct={animusPct(catalog, b)}
            holders={b.animus ?? null}
            holdersKey="details.holders"
            noneKey="details.none"
          />
        )}
        {b && hasEcho(b) && (
          <RarityLine
            label={t('details.echo')}
            pct={echoPct(catalog, b)}
            holders={b.echo ?? null}
            holdersKey="details.holders"
            noneKey="details.none"
          />
        )}
      </>
    ),
    soldWith: sources(
      [metric, entry.key, entry.holders, t(metric === 'bosstiary' ? 'details.soldMastery' : 'details.soldCompleted')],
      ['animus', entry.key, b?.animus, t('details.animus')],
      ['echo', entry.key, b && hasEcho(b) ? b.echo : null, t('details.echo')],
    ),
  }
}

/** Titles: no account flag (the wiki doesn't say), so the sheet tags whether it can be lost. */
function titleSections({ catalog, owners }: KindContext, entry: TitleEntry): DetailsSections {
  return {
    sheet: (
      <ItemSheet
        art={<EntryArt metric="title" entry={entry} />}
        text={entry.description}
        tags={[
          <span key="kept" className="tag">
            {entry.permanent ? t('filter.permanent') : t('plan.canBeLost')}
          </span>,
        ]}
      />
    ),
    status: owners.length > 0 && <OwnerList kind="title" owners={owners} />,
    about: entry.notes && (
      <DetailsSection title={t('details.howToGet')}>
        <div className="details-text">
          <p>{entry.notes}</p>
        </div>
      </DetailsSection>
    ),
    rarity: (
      <>
        <RarityLine pct={titlePct(catalog, entry)} holders={entry.holders} holdersKey="details.holders" noneKey="details.none" />
        <SinceNote entry={entry} />
      </>
    ),
    soldWith: sources(['title', entry.key, entry.holders]),
  }
}

/** The top of an achievement's, quest's, outfit's, mount's or title's details: its art, what it is
 * and its tags. */
function ItemSheet({ art, text, tags }: { art: ReactNode; text?: string; tags: ReactNode[] }) {
  return (
    <div className="details-head">
      <div className="details-art">{art}</div>
      <div className="grow min-0 details-what">
        {text && <p>{text}</p>}
        <div className="details-tags">{tags}</div>
      </div>
    </div>
  )
}

type HoldersKey = 'details.holders' | 'details.holdersMastery' | 'details.holdersCompleted' | 'details.holdersOneAddon' | 'details.holdersBoth'
type NoneKey = 'details.none' | 'details.noneMastery' | 'details.noneCompleted'

/** One share of bazaar characters: the percent, its tier and how many that is. */
function RarityLine({
  label,
  pct,
  holders,
  holdersKey,
  noneKey,
}: {
  label?: string
  pct: number | null
  holders: number | null
  holdersKey: HoldersKey
  noneKey: NoneKey
}) {
  const t = useT()
  const tier = tierOf(pct)
  const odds = oneIn(pct)
  return (
    <div className="details-rarity-line">
      {label && <h4 className="small">{label}</h4>}
      <div className="details-stats">
        <span className={`details-pct tier-${tier}`}>{pct == null ? t('ui.noneSeen') : formatPct(pct)}</span>
        <TierBadge tier={tier} />
      </div>
      <p className="muted small mt-4">
        {holders == null ? t(noneKey) : `${t(holdersKey, { n: holders })}${odds ? ` · ${odds}` : ''}`}
      </p>
    </div>
  )
}

/** Released after the bazaar sample began: its share is out of the characters listed since. */
function SinceNote({ entry }: { entry: DetailsEntry }) {
  const t = useT()
  if (!entry.since || entry.pop == null) return null
  return <p className="muted small">{t('details.since', { n: fmt(entry.pop), date: fmtDay(entry.since) })}</p>
}

/** Each character's hold on it: has it, started it (monsters), and a monster's or outfit's parts. */
function OwnerList({
  kind,
  owners,
  outfit,
}: {
  kind: EntryKind
  owners: EntryOwner[]
  outfit?: OutfitEntry | null
}) {
  const t = useT()
  const monster = isMonsterKind(kind) ? kind : null
  return (
    <ul className="details-owners">
      {owners.map((o, i) => {
        const done = ownerComplete(o, kind)
        const flags: [string, boolean][] = []
        if (outfit && o.owned && outfit.addonRule !== 'none')
          flags.push([t('cat.addonN', { n: 1 }), ((o.addons ?? 0) & 1) !== 0], [t('cat.addonN', { n: 2 }), ((o.addons ?? 0) & 2) !== 0])
        if (o.animus != null) flags.push([t('details.animus'), o.animus])
        if (o.echo != null) flags.push([t('details.echo'), o.echo])
        return (
          <li key={i} className={done ? 'has' : undefined}>
            <span>
              {done ? '✓ ' : o.owned ? '' : '✗ '}
              {t(done ? 'details.ownerHas' : o.owned ? 'details.ownerStarted' : 'details.ownerLacks', { name: o.name })}
            </span>
            {monster && o.owned &&
              (o.step != null && o.step >= 0 ? (
                <StepBar metric={monster} step={o.step} />
              ) : (
                <span className="step-unknown">{t('details.ownerStepUnknown')}</span>
              ))}
            {flags.length > 0 && (
              <span className="details-flags">
                {flags.map(([label, on]) => (
                  <span key={label} className={on ? 'on' : 'off'}>
                    {on ? '✓' : '✗'} {label}
                  </span>
                ))}
              </span>
            )}
          </li>
        )
      })}
    </ul>
  )
}

const PAGE_SIZE = 20

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

function matches(row: AuctionRow, q: string): boolean {
  return fold(row[1]).includes(q) || fold(row[4]).includes(q) || fold(row[3]).includes(q)
}

type Load<T> = { status: 'loading' } | { status: 'error' } | { status: 'ok'; value: T }

/** The "sold with" section: its lists, switched between when there are several. */
function SoldWith({ catalog, sources, onNavigate }: { catalog: Catalog; sources: HolderSource[]; onNavigate: () => void }) {
  const t = useT()
  const [picked, setPicked] = useState(0)
  const source = sources[Math.min(picked, sources.length - 1)]!
  return (
    <section className="details-section">
      <h3 className="details-h">{t('details.soldWith')}</h3>
      {sources.length > 1 && (
        <Segmented
          label={t('details.soldWith')}
          value={String(sources.indexOf(source))}
          onChange={(v) => setPicked(Number(v))}
          options={sources.map((s, i) => ({
            value: String(i),
            label: (
              <>
                {s.label} <span className="muted">· {fmt(s.n)}</span>
              </>
            ),
          }))}
        />
      )}
      <HolderTable key={`${source.list}:${source.key}`} catalog={catalog} source={source} onNavigate={onNavigate} />
    </section>
  )
}

/** Every auction on one holder list: paginated, newest first, searchable by name/world/vocation. */
function HolderTable({ catalog, source, onNavigate }: { catalog: Catalog; source: HolderSource; onNavigate: () => void }) {
  const [set, setSet] = useState<Load<HolderSet>>({ status: 'loading' })
  const [page, setPage] = useState(0)
  const [query, setQuery] = useState('')
  const q = fold(useDeferredValue(query))
  const [rows, setRows] = useState<Load<{ rows: AuctionRow[]; total: number }>>({ status: 'loading' })
  const t = useT()

  useEffect(() => {
    let live = true
    // The table rows are read right after the set: fetch the table's footer alongside it.
    warmBazaar(catalog, ['auctions'])
    loadHolderSet(catalog, source.list, source.key).then(
      (value) => live && setSet({ status: 'ok', value }),
      () => live && setSet({ status: 'error' }),
    )
    return () => {
      live = false
    }
  }, [catalog, source.list, source.key])

  useEffect(() => {
    if (set.status !== 'ok') return
    let live = true
    setRows({ status: 'loading' })
    const from = page * PAGE_SIZE
    const work = q
      ? allHolderRows(catalog, set.value).then((all) => {
          const hits = all.filter((r) => matches(r, q))
          return { rows: hits.slice(from, from + PAGE_SIZE), total: hits.length }
        })
      : holderPage(catalog, set.value, from, from + PAGE_SIZE).then((r) => ({ rows: r, total: set.value.n }))
    work.then(
      (value) => live && setRows({ status: 'ok', value }),
      () => live && setRows({ status: 'error' }),
    )
    return () => {
      live = false
    }
  }, [catalog, set, page, q])

  const n = set.status === 'ok' ? set.value.n : source.n
  const total = rows.status === 'ok' ? rows.value.total : null
  const pages = total != null ? Math.max(1, Math.ceil(total / PAGE_SIZE)) : 1

  return (
    <div className="holder-table">
      <p className="muted small holder-count">{t('details.soldCount', { n })}</p>
      {n > 5 && (
        <input
          className="input holder-search"
          type="search"
          placeholder={t('details.findPh')}
          aria-label={t('details.find')}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setPage(0)
          }}
        />
      )}
      {set.status === 'error' || rows.status === 'error' ? (
        <p className="muted small">{t('details.loadError')}</p>
      ) : rows.status === 'loading' ? (
        <p className="muted small holder-status">{q ? t('details.searching', { n }) : t('details.loading')}</p>
      ) : rows.value.total === 0 ? (
        <p className="muted small holder-status">
          {q ? (
            t('details.noMatch', {
              query: query.trim(),
              since: catalog.window.from ? fmtDay(catalog.window.from) : t('details.trackingBegan'),
            })
          ) : (
            t('details.noneRecorded')
          )}
        </p>
      ) : (
        <>
          <ul className="holder-list">
            {rows.value.rows.map(([id, name, level, vocation, world, date]) => (
              <li key={id}>
                <Link
                  className="holder-link"
                  to={auctionPath(id)}
                  onClick={(e) => {
                    if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) onNavigate()
                  }}
                >
                  <span className="holder-name">{name}</span>
                  <span className="muted small">
                    {t('details.levelVoc', { level, vocation })} · {world}
                  </span>
                  <span className="muted small num holder-date">{fmtDay(date)}</span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="holder-pager">
            <span className="muted small num">
              {t(q ? 'details.rangeMatches' : 'details.range', {
                from: page * PAGE_SIZE + 1,
                to: Math.min(total!, (page + 1) * PAGE_SIZE),
                n: total!,
              })}
            </span>
            {pages > 1 && (
              <span className="holder-pager-btns">
                <button type="button" className="btn btn-sm" disabled={page === 0} onClick={() => setPage(page - 1)}>
                  {t('details.prev')}
                </button>
                <button type="button" className="btn btn-sm" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>
                  {t('details.next')}
                </button>
              </span>
            )}
          </div>
        </>
      )}
    </div>
  )
}

/** How far bazaar characters got with a monster: for each step, the share that reached it. */
function StepReach({
  metric,
  steps,
  population,
}: {
  metric: MonsterMetric
  steps: number[]
  population: number
}) {
  const rows = Array.from({ length: STEP_MAX[metric] }, (_, i) => i + 1).map((s) => {
    const n = steps.slice(s).reduce((a, b) => a + b, 0)
    return { s, n, pct: population ? (100 * n) / population : 0 }
  })
  const top = Math.max(...rows.map((r) => r.pct), 0.0001)
  const t = useT()
  return (
    <div className="step-reach">
      <h4 className="small">{t('details.progressAmong', { n: population })}</h4>
      {rows.map(({ s, n, pct }) => (
        <div key={s} className={`step-reach-row tier-${tierOf(pct)}`}>
          <StepBar metric={metric} step={s} showLabel={false} />
          <span className="lbl">{STEP_LABEL[metric][s]}</span>
          <span className="bar">
            <span style={{ width: `${(100 * pct) / top}%` }} />
          </span>
          <span className="num small">
            <span className="pct">{formatPct(pct)}</span> <span className="muted">· {fmt(n)}</span>
          </span>
          <TierBadge tier={tierOf(pct)} />
        </div>
      ))}
    </div>
  )
}

/** A character's hold on an entry (`owned`: listed, so for monsters maybe only started). */
export type EntryOwner = {
  name: string
  owned: boolean
  /** Bestiary / bosstiary: the step (-1: unknown) and the kills, when a file said. */
  step?: number
  kills?: number
  /** Outfits: the addons (bits 1 and 2). */
  addons?: number
  /** Bestiary: the Animus Mastery, and the Echo Warden (unset when the monster has none). */
  animus?: boolean
  echo?: boolean
}

/** Has it outright: monsters and bosses only at their last step. */
function ownerComplete(o: EntryOwner, kind: EntryKind): boolean {
  return o.owned && (!isMonsterKind(kind) || o.step === STEP_MAX[kind])
}

function ownerOf(catalog: Catalog, c: Character, kind: EntryKind, entry: DetailsEntry): EntryOwner {
  const name = c.name
  const key = entry.key
  if (kind === 'title') return { name, owned: ownedTitles(catalog, c).has(key) }
  if (kind === 'outfit') return { name, owned: key in c.outfit, addons: c.outfit[key] }
  const owned = c[kind].includes(key)
  if (!isMonsterMetric(kind)) return { name, owned }
  const o: EntryOwner = { name, owned, step: owned ? (c.steps?.[kind]?.[key] ?? -1) : undefined, kills: c.kills?.[kind]?.[key] }
  if (kind === 'bestiary') {
    o.animus = (c.animus ?? []).includes(key)
    if (hasEcho(entry as BestiaryEntry)) o.echo = (c.echo ?? []).includes(key)
  }
  return o
}

/** The Cyclopedia's loot rows, most common first, and the TibiaWiki rarities each takes in. */
const LOOT_ROWS = [
  ['common', ['always', 'common']],
  ['uncommon', ['uncommon']],
  ['semiRare', ['semi-rare']],
  ['rare', ['rare']],
  ['veryRare', ['very rare', 'extremely rare']],
] as const

/** A monster's loot as the Cyclopedia lays it out: a row of item slots per rarity (TibiaWiki). */
function MonsterFacts({ entry }: { entry: AnyEntry }) {
  const t = useT()
  const s = useMonsterStats()?.[entry.key]
  const atlas = useItemAtlas()
  const loot = s?.loot ?? []
  if (loot.length === 0) return null
  const known = new Set<string>(LOOT_ROWS.flatMap(([, wiki]) => wiki))
  const rows = [
    ...LOOT_ROWS.map(([row, wiki]) => [t(`loot.${row}`), loot.filter(([, r]) => r != null && (wiki as readonly string[]).includes(r))] as const),
    [t('loot.unknown'), loot.filter(([, r]) => r == null || !known.has(r))] as const,
  ].filter(([, items]) => items.length > 0)
  return (
    <section>
      <h3 className="details-h">{t('monster.loot', { n: loot.length })}</h3>
      <div className="loot-grid">
        {rows.map(([label, items]) => (
          <div key={label} className="loot-row">
            <span className="loot-rarity">{label}</span>
            <ul className="loot-items">
              {items.map(([name], i) => {
                const cell = atlas ? itemCell(atlas, name) : undefined
                return (
                  <li key={name + i} title={name}>
                    <Slot rated={false} size={36}>
                      {atlas && cell != null ? (
                        <span
                          className="item-sprite"
                          role="img"
                          aria-label={name}
                          style={
                            {
                              '--atlas': `url(${ITEM_ATLAS_URL})`,
                              '--ix': `${-(cell % atlas.cols) * atlas.size}px`,
                              '--iy': `${-Math.floor(cell / atlas.cols) * atlas.size}px`,
                            } as CSSProperties
                          }
                        />
                      ) : (
                        <span className="item-unknown" aria-label={name}>
                          ?
                        </span>
                      )}
                    </Slot>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </div>
    </section>
  )
}

/** Stars the Cyclopedia gives each bestiary difficulty. */
const DIFFICULTY_STARS: Record<string, number> = { Harmless: 0, Trivial: 1, Easy: 2, Medium: 3, Hard: 4, Challenging: 5 }

/**
 * The top of a monster's or boss's details, laid out like the game's Cyclopedia: its picture, the
 * kills per stage (filled to the character's step), difficulty and points, combat numbers, damage
 * taken per element and where it lives.
 */
function MonsterSheet({
  catalog,
  metric,
  entry,
  owner,
}: {
  catalog: Catalog
  metric: MonsterMetric
  entry: AnyEntry
  /** The viewed character's hold on it (none: nobody's, or comparing). */
  owner?: EntryOwner
}) {
  const owned = owner?.owned
  const ownedStep = owner?.step
  const ownedKills = owner?.kills
  const t = useT()
  const s = useMonsterStats()?.[entry.key]
  const e = entry as BestiaryEntry | BosstiaryEntry
  const b = metric === 'bestiary' ? (entry as BestiaryEntry) : null
  const bossClass = metric === 'bosstiary' ? asBossClass(e.class) : null
  const stars = b?.difficulty != null ? DIFFICULTY_STARS[b.difficulty] : undefined
  // Very Rare monsters are `rare`; `noEcho` alone marks the Rare ones.
  const occurrence = b?.rare ? t('monster.veryRare') : b?.noEcho ? t('monster.rare') : null
  const step = owned && ownedStep != null && ownedStep >= 0 ? ownedStep : undefined
  const stage =
    owned == null
      ? null
      : !owned
        ? t('monster.notStarted')
        : step != null
          ? STEP_LABEL[metric][step]
          : t('details.stepUnknown')
  const status = stage && owned && ownedKills != null ? `${stage} · ${t('cat.kills', { n: fmt(ownedKills) })}` : stage
  const stats: [string, string][] = []
  if (s?.hp != null) stats.push([t('monster.statHp'), fmt(s.hp)])
  if (s?.exp != null) stats.push([t('monster.statExp'), fmt(s.exp)])
  if (s?.hp && s.exp != null) stats.push([t('monster.statRatio'), (s.exp / s.hp).toFixed(2)])
  if (s?.speed != null) stats.push([t('monster.statSpeed'), fmt(s.speed)])
  if (s?.armor != null) stats.push([t('monster.statArmor'), fmt(s.armor)])
  if (s?.mitigation != null) stats.push([t('monster.statMitigation'), `${s.mitigation}%`])
  const hasPlaces = (e.loc?.length ?? 0) > 0 || (e.raid?.length ?? 0) > 0
  return (
    <div className="monster-sheet">
      <div className="monster-left">
        {/* The look alone: the client's "unlock" banner is for the lists' slots. */}
        <div className="details-art monster-art">
          <MonsterArt metric={metric} entry={entry} still />
          {/* The bestiary list's corner marks, once unlocked. */}
          {owner && <EntryBadges entry={entry} progress={owner} />}
        </div>
        <span className="tag">{entry.free ? t('acctType.free') : t('acctType.premium')}</span>
      </div>

      <div className="monster-main">
        <KillStages catalog={catalog} metric={metric} entryKey={entry.key} step={step} status={status} done={step === STEP_MAX[metric]} />
        <div className="monster-cols">
          <ul className="monster-traits">
            {stars != null && (
              <li className="monster-stars" title={t('monster.difficulty', { d: b!.difficulty! })} aria-label={t('monster.difficulty', { d: b!.difficulty! })}>
                {Array.from({ length: 5 }, (_, i) => (
                  <span key={i} className={i < stars ? 'on' : undefined} aria-hidden>
                    ★
                  </span>
                ))}
              </li>
            )}
            {bossClass && (
              <li>
                <img className="category-icon" src={assetUrl(`images/icon-bosstiary-${bossClass.toLowerCase()}.png`)} alt="" draggable={false} />
                <b>{bossClass}</b>
              </li>
            )}
            {(e.class && !bossClass) || occurrence ? (
              <li>
                {e.class && !bossClass && <span>{e.class}</span>}
                {occurrence && <span className="tag tag-warn">{occurrence}</span>}
              </li>
            ) : null}
            {b && (
              <li title={t('monster.charmTip')}>
                <CategoryIcon category="bestiary" />
                {t('monster.charm', { n: monsterCharmPoints(b) })}
              </li>
            )}
            {b &&
              (b.noEcho ? (
                <li className="muted">{t('monster.noEcho')}</li>
              ) : (
                <li>
                  <CategoryIcon category="echo" />
                  {t('monster.echo', { n: monsterEchoPoints(b) })}
                </li>
              ))}
            {bossClass && (
              <li>
                <CategoryIcon category="bosstiary" />
                {t('monster.bossPoints', { n: BOSS_STEP_POINTS[bossClass][3] })}
              </li>
            )}
          </ul>
          {stats.length > 0 && (
            <dl className="monster-stats">
              {stats.map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd className="num">{v}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </div>

      <div className="monster-side">
        {s?.res && <Sensitivities res={s.res} />}
        <div className="monster-places">
          <div className="monster-places-head">
            {hasPlaces && <span className="monster-places-h">{t('monster.locations')}</span>}
            <MonsterMapLink monster={entry.key} />
          </div>
          {hasPlaces && (
            <div className="monster-places-box">
              {e.loc && e.loc.length > 0 && <p>{e.loc.join(', ')}</p>}
              {e.raid && e.raid.length > 0 && (
                <p>
                  <span className="monster-places-h">{t('monster.raids')}</span> {e.raid.join(', ')}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/**
 * The Cyclopedia's kill bar: one segment per detail stage (bestiary) or per Prowess, Expertise and
 * Mastery (bosstiary), each labelled with the kills it takes, filled up to the character's step.
 */
function KillStages({
  catalog,
  metric,
  entryKey,
  step,
  status,
  done,
}: {
  catalog: Catalog
  metric: MonsterMetric
  entryKey: string
  step: number | undefined
  status: string | null
  done: boolean
}) {
  const t = useT()
  const kills = killThresholds(catalog, metric, entryKey)
  // The step at which the first segment fills: bestiary steps 0 and 1 are "tracked" and "a kill".
  const first = STEP_MAX[metric] - 2
  return (
    <div className={`kill-stages${done ? ' done' : ''}`}>
      <div className="kill-stages-head">
        <span>{t('monster.killStages')}</span>
        {status && <b className="kill-stages-status">{status}</b>}
      </div>
      <div className="kill-stages-bar">
        {[0, 1, 2].map((i) => {
          const full = step != null && step >= first + i
          // Some kills, short of the first stage.
          const part = i === 0 && step === first - 1
          const label = STEP_LABEL[metric][first + i]
          return (
            <span
              key={i}
              className={`kill-seg${full ? ' on' : part ? ' part' : ''}`}
              title={kills ? `${label} · ${t('cat.kills', { n: fmt(kills[i]) })}` : label}
            >
              {kills ? fmt(kills[i]) : ''}
            </span>
          )
        })}
      </div>
    </div>
  )
}

/**
 * Damage taken per element as the Cyclopedia draws it: the bar's first third is immune (0%), the
 * second resistant (up to 100%) and the last weak (up to 200%).
 */
function Sensitivities({ res }: { res: Partial<Record<MonsterElement, number>> }) {
  const t = useT()
  return (
    <ul className="sens" aria-label={t('monster.resistances')}>
      {MONSTER_ELEMENTS.map((el) => {
        const v = res[el]
        const name = t(`element.${el}`)
        if (v == null)
          return (
            <li key={el} className="sens-row unknown" title={t('monster.resUnknown', { el: name })}>
              <span className="sens-name">{name}</span>
              <span className="sens-bar" aria-hidden />
              <span className="sens-val num">?</span>
            </li>
          )
        const c = Math.min(200, v)
        const fill = c <= 0 ? 1 / 3 : c < 100 ? (1 + c / 100) / 3 : (2 + (c - 100) / 100) / 3
        const tone = c <= 0 ? 'immune' : c < 100 ? 'resist' : c > 100 ? 'weak' : 'neutral'
        return (
          <li key={el} className={`sens-row ${tone}`} title={t('monster.resRow', { el: name, n: v })}>
            <span className="sens-name">{name}</span>
            <span className="sens-bar" aria-hidden>
              <span style={{ '--meter': `${Math.round(fill * 100)}%` } as CSSProperties} />
            </span>
            <span className="sens-val num">{v}%</span>
          </li>
        )
      })}
    </ul>
  )
}
