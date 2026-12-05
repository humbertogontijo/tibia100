/**
 * Details for one catalog entry: what it is, how rare it is, a TibiaWiki link and the most recent
 * bazaar characters that had it (each linking to its finished auction on tibia.com).
 */
import { createContext, useContext, useDeferredValue, useEffect, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import {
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
import { outfitCompleteHolders, outfitFullPct } from '../lib/insights'
import { formatPct, oneIn, tierOf } from '../lib/rarity'
import { creatureSprites, mountSprite, outfitSprite } from '../lib/sprites'
import { Dialog, Sprite, StepBar, TierBadge } from './ui'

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
    default:
      return page(entry.name)
  }
}

export function auctionUrl(auctionId: number): string {
  return `https://www.tibia.com/charactertrade/?subtopic=pastcharactertrades&page=details&auctionid=${auctionId}`
}

const dateFmt = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' })
const fmtDate = (d: string) => {
  const t = Date.parse(`${d}T00:00:00Z`)
  return Number.isNaN(t) ? d : dateFmt.format(t)
}

function art(metric: Metric, entry: AnyEntry): string | string[] | null {
  switch (metric) {
    case 'outfit': {
      const o = entry as OutfitEntry
      return outfitSprite(o.male ?? o.female, 3)
    }
    case 'mount': {
      const m = entry as MountEntry
      return mountSprite(m.ids[0] ?? m.key)
    }
    case 'bestiary':
    case 'bosstiary':
      return creatureSprites(entry)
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
}: {
  catalog: Catalog
  metric: Metric
  entry: AnyEntry | null
  onClose: () => void
  /** Whether the character being viewed has it (undefined: no character). */
  owned?: boolean
  /** Bestiary / bosstiary: the character's step (-1 or undefined: unknown). */
  ownedStep?: number
}) {
  if (!entry) return null

  const outfitEntry = metric === 'outfit' ? (entry as OutfitEntry) : null
  // Outfits are ranked by how many have them complete (with their addons).
  const pct = outfitEntry ? outfitFullPct(catalog, outfitEntry) : holderPct(catalog, metric, entry)
  const holders = outfitEntry ? outfitCompleteHolders(outfitEntry) : entry.holders
  const tier = tierOf(pct)
  const sprite = art(metric, entry)
  const ach = metric === 'achievement' ? (entry as AchievementEntry) : null
  const outfit = metric === 'outfit' ? (entry as OutfitEntry) : null
  const odds = oneIn(pct)
  const creature = isCreatureMetric(metric) ? metric : null
  const steps = creature ? (entry as BestiaryEntry).steps : undefined
  const stepTotal = steps?.reduce((a, b) => a + b, 0) ?? 0

  return (
    <Dialog
      open
      onClose={onClose}
      title={entry.name}
      subtitle={<span style={{ textTransform: 'capitalize' }}>{METRIC_SINGULAR[metric]}</span>}
    >
      <div className="details-head">
        {sprite && (
          <div className="details-art">
            <Sprite src={sprite} alt={entry.name} />
          </div>
        )}
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="details-stats">
            <span className={`details-pct tier-${tier}`}>{pct == null ? 'None seen' : formatPct(pct)}</span>
            <TierBadge tier={tier} />
          </div>
          <p className="muted small" style={{ marginTop: 4 }}>
            {holders == null
              ? creature
                ? `No character in the bazaar sample has it ${creature === 'bosstiary' ? 'at Mastery' : 'completed'}.`
                : 'No character in the bazaar sample has it.'
              : `${holders.toLocaleString()} ${holders === 1 ? 'character' : 'characters'}${
                  creature ? (creature === 'bosstiary' ? ' at Mastery' : ' completed') : ''
                }${
                  outfit && outfit.addonRule !== 'none'
                    ? ` with ${outfit.addonRule === 'one' ? 'an addon' : 'both addons'}`
                    : ''
                }${odds ? ` · ${odds}` : ''}`}
          </p>
          {outfit && outfit.holders != null && outfit.addonRule !== 'none' && (
            <p className="muted small">
              Outfit: {outfit.holders.toLocaleString()} · Addon 1: {outfit.addons[0].toLocaleString()} · Addon 2:{' '}
              {outfit.addons[1].toLocaleString()}
              {outfit.addonRule === 'one' ? ' (only one can be had)' : ` · Both: ${outfit.addons[2].toLocaleString()}`}
            </p>
          )}
          {creature && owned && (
            <div style={{ marginTop: 8 }}>
              {ownedStep != null && ownedStep >= 0 ? (
                <StepBar metric={creature} step={ownedStep} />
              ) : (
                <span className="step-unknown">This character: step unknown</span>
              )}
            </div>
          )}
          <div className="details-actions">
            {owned && !creature && <span className="details-owned-tag">✓ This character has it</span>}
            <a className="btn btn-sm" href={wikiUrl(metric, entry)} target="_blank" rel="noreferrer">
              Open on TibiaWiki ↗
            </a>
          </div>
        </div>
      </div>

      {creature && steps && stepTotal > 0 && (
        <StepReach metric={creature} steps={steps} population={catalog.population[creature]} />
      )}

      {ach && (ach.description || ach.spoiler || ach.points != null) && (
        <div className="details-text">
          {ach.description && <p>{ach.description}</p>}
          <p className="muted small">
            {[ach.points != null ? `${ach.points} points` : null, ach.grade != null ? `Grade ${ach.grade}` : null, ach.secret ? 'Secret' : null]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {ach.spoiler && (
            <details className="spoiler">
              <summary>How to get it (spoiler)</summary>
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
        Characters sold with it <span className="muted">· {n.toLocaleString()}</span>
      </h3>
      {n > 5 && (
        <input
          className="input holder-search"
          type="search"
          placeholder="Find a character, world or vocation…"
          aria-label="Find a character, world or vocation"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setPage(0)
          }}
        />
      )}
      {set.status === 'error' || rows.status === 'error' ? (
        <p className="muted small">Couldn’t load the list. Check your connection and try again.</p>
      ) : rows.status === 'loading' ? (
        <p className="muted small holder-status">{q ? `Searching ${n.toLocaleString()} auctions…` : 'Loading…'}</p>
      ) : rows.value.total === 0 ? (
        <p className="muted small holder-status">
          {q ? (
            <>
              No sold character matching “{query.trim()}” had this. Only characters sold on the Char Bazaar since{' '}
              {catalog.window.from ? fmtDate(catalog.window.from) : 'tracking began'} are included.
            </>
          ) : (
            'No bazaar characters recorded with this.'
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
                  Level {level} {vocation} · {world}
                </span>
                <span className="muted small num holder-date">{fmtDate(date)}</span>
              </li>
            ))}
          </ul>
          <div className="holder-pager">
            <span className="muted small num">
              {(page * PAGE_SIZE + 1).toLocaleString()}–{Math.min(total!, (page + 1) * PAGE_SIZE).toLocaleString()} of{' '}
              {total!.toLocaleString()}
              {q ? ' matches' : ''}
            </span>
            {pages > 1 && (
              <span className="holder-pager-btns">
                <button type="button" className="btn btn-sm" disabled={page === 0} onClick={() => setPage(page - 1)}>
                  Newer
                </button>
                <button type="button" className="btn btn-sm" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>
                  Older
                </button>
              </span>
            )}
          </div>
          <p className="muted small" style={{ marginTop: 6 }}>
            Newest auction first. Names open the finished auction on tibia.com.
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
  return (
    <div className="step-reach">
      <h4 className="small">Progress among {population.toLocaleString()} bazaar characters</h4>
      {rows.map(({ s, n, pct }) => (
        <div key={s} className={`step-reach-row${s === STEP_MAX[metric] ? ' done' : ''}`}>
          <StepBar metric={metric} step={s} showLabel={false} />
          <span className="lbl">{STEP_LABEL[metric][s]}</span>
          <span className="bar">
            <span style={{ width: `${(100 * pct) / top}%` }} />
          </span>
          <span className="num small">
            {formatPct(pct)} <span className="muted">· {n.toLocaleString()}</span>
          </span>
        </div>
      ))}
    </div>
  )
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
  children,
}: {
  catalog: Catalog
  character?: Character
  children: ReactNode
}) {
  const [target, setTarget] = useState<EntryTarget | null>(null)
  const entry = target ? ((catalog.index[target.metric] as Map<string, AnyEntry>).get(target.key) ?? null) : null
  let owned: boolean | undefined
  let ownedStep: number | undefined
  if (target && character) {
    const m = target.metric
    owned = m === 'outfit' ? target.key in character.outfit : character[m].includes(target.key)
    if (owned && isCreatureMetric(m)) ownedStep = character.steps?.[m]?.[target.key] ?? -1
  }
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
