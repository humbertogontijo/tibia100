/**
 * Details for one catalog entry: what it is, how rare it is, a TibiaWiki link and the most recent
 * bazaar characters that had it (each linking to its finished auction on tibia.com).
 */
import { createContext, useContext, useDeferredValue, useEffect, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  entryPopulation,
  entryWikiName,
  holderPct,
  isCreatureMetric,
  METRIC_SINGULAR,
  STEP_LABEL,
  STEP_MAX,
  type BestiaryEntry,
  type CreatureMetric,
  type AchievementEntry,
  type AnyEntry,
  type Catalog,
  type Metric,
  type MountEntry,
  type OutfitEntry,
  type QuestEntry,
} from '../data/catalog'
import type { Character } from '../data/characters'
import { allHolderRows, holderPage, loadHolderSet, type AuctionRow, type HolderSet } from '../data/holders'
import { howToGet } from '../lib/howToGet'
import { completeAddons, outfitCompleteHolders, outfitFullPct } from '../lib/insights'
import { formatPct, oneIn, tierOf } from '../lib/rarity'
import { mountSprite, outfitSprite } from '../lib/sprites'
import { CreatureArt } from './LookSprite'
import { CREATURE_ELEMENTS, useCreatureStats } from '../data/creatures'
import { creatureCharmPoints, creatureEchoPoints } from '@tibia100/shared/completion'
import { Dialog, Sprite, StepBar, TierBadge } from './ui'
import { fmt, fmtDate, t, useLang, useT } from '../i18n'

const WIKI = 'https://tibia.fandom.com/wiki/'

export function wikiUrl(metric: Metric, entry: AnyEntry): string {
  const page = (title: string) => WIKI + encodeURIComponent(title.replace(/ /g, '_'))
  switch (metric) {
    case 'outfit':
      return page(`${entry.name} Outfits`)
    case 'quest': {
      const q = entry as QuestEntry
      return q.wiki
        ? page(q.wiki)
        : `${WIKI}Special:Search?query=${encodeURIComponent(entry.name)}`
    }
    case 'bestiary':
    case 'bosstiary':
      return page(entryWikiName(entry as BestiaryEntry))
    default:
      return page(entry.name)
  }
}

export function auctionUrl(auctionId: number): string {
  return `https://www.tibia.com/charactertrade/?subtopic=pastcharactertrades&page=details&auctionid=${auctionId}`
}

const fmtDay = (d: string) => {
  const ms = Date.parse(`${d}T00:00:00Z`)
  return Number.isNaN(ms) ? d : fmtDate(ms, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' })
}

export function entryArt(metric: Metric, entry: AnyEntry): string | string[] | null {
  switch (metric) {
    case 'outfit': {
      const o = entry as OutfitEntry
      return outfitSprite(o.male ?? o.female, completeAddons(o))
    }
    case 'mount': {
      const m = entry as MountEntry
      return mountSprite(m.ids[0] ?? m.key)
    }
    default:
      return null
  }
}

export function EntryDetailsDialog({
  catalog,
  metric,
  entry,
  onClose,
  owned,
  ownedStep,
  owners,
}: {
  catalog: Catalog
  metric: Metric
  entry: AnyEntry | null
  onClose: () => void
  /** Whether the character being viewed has it (undefined: no character). */
  owned?: boolean
  /** Bestiary / bosstiary: the character's step (-1 or undefined: unknown). */
  ownedStep?: number
  /** Comparing: whether each character has it (and its step; -1 unknown). Replaces `owned`. */
  owners?: EntryOwner[]
}) {
  useLang()
  if (!entry) return null

  const outfitEntry = metric === 'outfit' ? (entry as OutfitEntry) : null
  // Outfits are ranked by how many have them complete (with their addons).
  const pct = outfitEntry ? outfitFullPct(catalog, outfitEntry) : holderPct(catalog, metric, entry)
  const holders = outfitEntry ? outfitCompleteHolders(outfitEntry) : entry.holders
  const tier = tierOf(pct)
  const sprite = entryArt(metric, entry)
  const ach = metric === 'achievement' ? (entry as AchievementEntry) : null
  const outfit = metric === 'outfit' ? (entry as OutfitEntry) : null
  const odds = oneIn(pct)
  const creature = isCreatureMetric(metric) ? metric : null
  const steps = creature ? (entry as BestiaryEntry).steps : undefined
  const stepTotal = steps?.reduce((a, b) => a + b, 0) ?? 0
  const how = howToGet(catalog, metric, entry)

  return (
    <Dialog
      open
      onClose={onClose}
      title={entry.name}
      subtitle={<span style={{ textTransform: 'capitalize' }}>{METRIC_SINGULAR[metric]}</span>}
    >
      <div className="details-head">
        {(creature || sprite) && (
          <div className="details-art">
            {creature ? (
              <CreatureArt metric={creature} entry={entry as BestiaryEntry} />
            ) : (
              <Sprite src={sprite} alt={entry.name} />
            )}
          </div>
        )}
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="details-stats">
            <span className={`details-pct tier-${tier}`}>{pct == null ? t('ui.noneSeen') : formatPct(pct)}</span>
            <TierBadge tier={tier} />
          </div>
          <p className="muted small" style={{ marginTop: 4 }}>
            {holders == null
              ? creature
                ? creature === 'bosstiary'
                  ? t('details.noneMastery')
                  : t('details.noneCompleted')
                : t('details.none')
              : `${t(
                  creature
                    ? creature === 'bosstiary'
                      ? 'details.holdersMastery'
                      : 'details.holdersCompleted'
                    : outfit && outfit.addonRule !== 'none'
                      ? outfit.addonRule === 'one'
                        ? 'details.holdersOneAddon'
                        : 'details.holdersBoth'
                      : 'details.holders',
                  { n: holders },
                )}${odds ? ` · ${odds}` : ''}`}
          </p>
          {entry.since && entry.pop != null && (
            <p className="muted small">{t('details.since', { n: fmt(entry.pop), date: fmtDay(entry.since) })}</p>
          )}
          {outfit && outfit.holders != null && outfit.addonRule !== 'none' && (
            <p className="muted small">
              {t('details.addonCounts', { outfit: outfit.holders, a1: outfit.addons[0], a2: outfit.addons[1] })}
              {outfit.addonRule === 'one' ? ` ${t('details.onlyOne')}` : ` · ${t('details.both', { n: outfit.addons[2] })}`}
            </p>
          )}
          {owners && (
            <ul className="details-owners">
              {owners.map((o, i) => (
                <li key={i} className={ownerComplete(o, creature != null, metric) ? 'has' : undefined}>
                  <span>
                    {ownerComplete(o, creature != null, metric) ? '✓ ' : o.owned ? '' : '✗ '}
                    {t(
                      ownerComplete(o, creature != null, metric)
                        ? 'details.ownerHas'
                        : o.owned
                          ? 'details.ownerStarted'
                          : 'details.ownerLacks',
                      { name: o.name },
                    )}
                  </span>
                  {creature && o.owned &&
                    (o.step != null && o.step >= 0 ? (
                      <StepBar metric={creature} step={o.step} />
                    ) : (
                      <span className="step-unknown">{t('details.ownerStepUnknown')}</span>
                    ))}
                </li>
              ))}
            </ul>
          )}
          {creature && owned && (
            <div style={{ marginTop: 8 }}>
              {ownedStep != null && ownedStep >= 0 ? (
                <StepBar metric={creature} step={ownedStep} />
              ) : (
                <span className="step-unknown">{t('details.stepUnknown')}</span>
              )}
            </div>
          )}
          <div className="details-actions">
            {owned && !creature && <span className="details-owned-tag">✓ {t('details.hasIt')}</span>}
            <a className="btn btn-sm" href={wikiUrl(metric, entry)} target="_blank" rel="noreferrer">
              {t('details.wiki')}
            </a>
          </div>
        </div>
      </div>

      {(how.length > 0 || entry.free) && (
        <section className="details-text details-how">
          <h3 className="details-h">
            {t('details.howToGet')}{' '}
            <span className="tag">{entry.free ? t('acctType.free') : t('acctType.premium')}</span>
          </h3>
          {how.map((line, i) => (
            <p key={i}>{line}</p>
          ))}
        </section>
      )}

      {creature && <CreatureFacts metric={creature} entry={entry} />}

      {creature && steps && stepTotal > 0 && (
        <StepReach metric={creature} steps={steps} population={entryPopulation(catalog, creature, entry)} />
      )}

      {ach && (ach.description || ach.spoiler || ach.points != null) && (
        <div className="details-text">
          {ach.description && <p>{ach.description}</p>}
          <p className="muted small">
            {[
              ach.points != null ? t('details.points', { n: ach.points }) : null,
              ach.grade != null ? t('cat.grade', { n: ach.grade }) : null,
              ach.secret ? t('plan.secret') : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {ach.spoiler && (
            <details className="spoiler">
              <summary>{t('details.spoiler')}</summary>
              <p>{ach.spoiler}</p>
            </details>
          )}
        </div>
      )}

      {entry.holders != null && <HolderList key={`${metric}:${entry.key}`} catalog={catalog} metric={metric} entry={entry} />}
    </Dialog>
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

/** Every auction that had the entry: paginated, newest first, searchable by name/world/vocation. */
function HolderList({ catalog, metric, entry }: { catalog: Catalog; metric: Metric; entry: AnyEntry }) {
  const [set, setSet] = useState<Load<HolderSet>>({ status: 'loading' })
  const [page, setPage] = useState(0)
  const [query, setQuery] = useState('')
  const q = fold(useDeferredValue(query))
  const [rows, setRows] = useState<Load<{ rows: AuctionRow[]; total: number }>>({ status: 'loading' })
  const t = useT()

  useEffect(() => {
    let live = true
    loadHolderSet(catalog, metric, entry.key).then(
      (value) => live && setSet({ status: 'ok', value }),
      () => live && setSet({ status: 'error' }),
    )
    return () => {
      live = false
    }
  }, [catalog, metric, entry.key])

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

  const n = set.status === 'ok' ? set.value.n : (entry.holders ?? 0)
  const total = rows.status === 'ok' ? rows.value.total : null
  const pages = total != null ? Math.max(1, Math.ceil(total / PAGE_SIZE)) : 1

  return (
    <section>
      <h3 className="details-h">
        {t('details.soldWith')} <span className="muted">· {fmt(n)}</span>
      </h3>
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
                <a href={auctionUrl(id)} target="_blank" rel="noreferrer" className="holder-name">
                  {name}
                </a>
                <span className="muted small">
                  {t('details.levelVoc', { level, vocation })} · {world}
                </span>
                <span className="muted small num holder-date">{fmtDay(date)}</span>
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
                  {t('details.newer')}
                </button>
                <button type="button" className="btn btn-sm" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>
                  {t('details.older')}
                </button>
              </span>
            )}
          </div>
          <p className="muted small" style={{ marginTop: 6 }}>
            {t('details.newestFirst')}
          </p>
        </>
      )}
    </section>
  )
}

/** How far bazaar characters got with a creature: for each step, the share that reached it. */
function StepReach({ metric, steps, population }: { metric: CreatureMetric; steps: number[]; population: number }) {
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
        <div key={s} className={`step-reach-row${s === STEP_MAX[metric] ? ' done' : ''}`}>
          <StepBar metric={metric} step={s} showLabel={false} />
          <span className="lbl">{STEP_LABEL[metric][s]}</span>
          <span className="bar">
            <span style={{ width: `${(100 * pct) / top}%` }} />
          </span>
          <span className="num small">
            {formatPct(pct)} <span className="muted">· {fmt(n)}</span>
          </span>
        </div>
      ))}
    </div>
  )
}

/** One compared character's hold on an entry (`owned`: listed, so for creatures maybe only started). */
export type EntryOwner = { name: string; owned: boolean; step?: number }

/** Has it outright: creatures and bosses only at their last step. */
function ownerComplete(o: EntryOwner, creature: boolean, metric: Metric): boolean {
  return o.owned && (!creature || o.step === STEP_MAX[metric as 'bestiary' | 'bosstiary'])
}

function ownerOf(c: Character, target: EntryTarget): EntryOwner {
  const m = target.metric
  const owned = m === 'outfit' ? target.key in c.outfit : c[m].includes(target.key)
  const step = owned && isCreatureMetric(m) ? (c.steps?.[m]?.[target.key] ?? -1) : undefined
  return { name: c.name, owned, step }
}

/** Something to open in the details dialog: a catalog entry by list and key. */
export type EntryTarget = { metric: Metric; key: string }

const OpenEntry = createContext<((t: EntryTarget) => void) | null>(null)

/** Opens an entry's details, when the page has an `EntryDetailsProvider` (null otherwise). */
export const useOpenEntry = () => useContext(OpenEntry)

/**
 * Lets anything under it (plan rows, title lists, showcase badges) open the details dialog, the same
 * one the category lists use, with the character's ownership when there is one.
 */
export function EntryDetailsProvider({
  catalog,
  character,
  compare,
  children,
}: {
  catalog: Catalog
  character?: Character
  /** Two characters side by side: the dialog says which of them has it. */
  compare?: Character[]
  children: ReactNode
}) {
  const [target, setTarget] = useState<EntryTarget | null>(null)
  const entry = target ? ((catalog.index[target.metric] as Map<string, AnyEntry>).get(target.key) ?? null) : null
  let owned: boolean | undefined
  let ownedStep: number | undefined
  if (target && character) {
    const o = ownerOf(character, target)
    owned = o.owned
    ownedStep = o.step
  }
  const owners = target && compare ? compare.map((c) => ownerOf(c, target)) : undefined
  return (
    <OpenEntry.Provider value={setTarget}>
      {children}
      <EntryDetailsDialog
        catalog={catalog}
        metric={target?.metric ?? 'achievement'}
        entry={entry}
        onClose={() => setTarget(null)}
        owned={owned}
        ownedStep={ownedStep}
        owners={owners}
      />
    </OpenEntry.Provider>
  )
}

/**
 * Props that make a list row open details on click or Enter, leaving its own buttons, checkboxes
 * and links alone. Nothing when `open` is null.
 */
export function openRowProps(open: (() => void) | null) {
  if (!open) return {}
  const inner = (e: MouseEvent | KeyboardEvent) =>
    (e.target as HTMLElement).closest('button, input, a, label, summary') != null && e.target !== e.currentTarget
  return {
    role: 'button',
    tabIndex: 0,
    'data-openable': '',
    onClick: (e: MouseEvent) => {
      if (!inner(e)) open()
    },
    onKeyDown: (e: KeyboardEvent) => {
      if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return
      e.preventDefault()
      open()
    },
  }
}

/** Loot rarities, most common first (TibiaWiki's words). */
const LOOT_ORDER = ['always', 'common', 'uncommon', 'semi-rare', 'rare', 'very rare']

/** A creature's combat numbers, element modifiers and loot (TibiaWiki), once `creatures.json` loads. */
function CreatureFacts({ metric, entry }: { metric: CreatureMetric; entry: AnyEntry }) {
  const t = useT()
  const all = useCreatureStats()
  const s = all?.[entry.key]
  const b = metric === 'bestiary' ? (entry as BestiaryEntry) : null
  if (!s && !b) return null
  const facts = [
    s?.hp != null ? t('creature.hp', { n: fmt(s.hp) }) : null,
    s?.exp != null ? t('creature.exp', { n: fmt(s.exp) }) : null,
    s?.hp && s.exp != null ? t('creature.ratio', { n: (s.exp / s.hp).toFixed(2) }) : null,
    s?.armor != null ? t('creature.armor', { n: s.armor }) : null,
    s?.mitigation != null ? t('creature.mitigation', { n: s.mitigation }) : null,
    s?.speed != null ? t('creature.speed', { n: s.speed }) : null,
    b ? t('creature.charm', { n: creatureCharmPoints(b) }) : null,
    b ? (b.noEcho ? t('creature.noEcho') : t('creature.echo', { n: creatureEchoPoints(b) })) : null,
  ].filter(Boolean)
  const loot = [...(s?.loot ?? [])].sort(
    (x, y) => (LOOT_ORDER.indexOf(x[1] ?? '') + 1 || 99) - (LOOT_ORDER.indexOf(y[1] ?? '') + 1 || 99),
  )
  return (
    <section className="details-text creature-facts">
      {facts.length > 0 && (
        <p className="muted small">
          {facts.join(' · ')}
          {' · '}
          <Link to={`/map?c=${encodeURIComponent(entry.key)}`} className="linkish">
            {t('map.show')}
          </Link>
        </p>
      )}
      {s?.res && (
        <ul className="res-list" aria-label={t('creature.resistances')}>
          {CREATURE_ELEMENTS.filter((el) => s.res![el] != null).map((el) => {
            const v = s.res![el]!
            return (
              <li key={el} className={v > 100 ? 'weak' : v < 100 ? 'strong' : undefined} title={t('creature.resTip')}>
                <span>{t(`element.${el}`)}</span>
                <b>{v}%</b>
              </li>
            )
          })}
        </ul>
      )}
      {loot.length > 0 && (
        <details className="spoiler">
          <summary>{t('creature.loot', { n: loot.length })}</summary>
          <p className="small">
            {loot.map(([name, rarity], i) => (
              <span key={name + i}>
                {i > 0 && ', '}
                {name}
                {rarity && <span className="muted"> ({rarity})</span>}
              </span>
            ))}
          </p>
        </details>
      )}
    </section>
  )
}
