/**
 * Details for one catalog entry: what it is, how rare it is, and the most recent bazaar characters
 * that had it. A monster that spawns in the world also has its spawn statistics (`MonsterSpawn`).
 */
import { createContext, useContext, useDeferredValue, useEffect, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  entryPopulation,
  holderPct,
  isMonsterMetric,
  METRIC_SINGULAR,
  STEP_LABEL,
  STEP_MAX,
  type BestiaryEntry,
  type BosstiaryEntry,
  type MonsterMetric,
  type AchievementEntry,
  type AnyEntry,
  type Catalog,
  type Metric,
  type OutfitEntry,
} from '../data/catalog'
import type { Character } from '../data/characters'
import { warmBazaar } from '../data/bazaarFiles'
import { allHolderRows, holderPage, loadHolderSet, type AuctionRow, type HolderSet } from '../data/holders'
import { auctionPath } from '../data/lookup'
import { howToGet } from '../lib/howToGet'
import { completeAddons, outfitCompleteHolders, outfitFullPct } from '../lib/insights'
import { formatPct, oneIn, tierOf } from '../lib/rarity'
import { EntryArt, Slot } from './Slot'
import { MonsterArt } from './LookSprite'
import { ITEM_ATLAS_URL, itemCell, useItemAtlas } from '../data/items'
import { CategoryIcon } from './CategoryIcon'
import { assetUrl } from '../lib/paths'
import { MONSTER_ELEMENTS, useMonsterStats, type MonsterElement } from '../data/monsters'
import { killThresholds } from '../data/characterFile'
import { asBossClass, BOSS_STEP_POINTS, monsterCharmPoints, monsterEchoPoints } from '@tibia100/shared/completion'
import { Dialog, StepBar, TierBadge } from './ui'
import { MonsterMapLink } from './map/MapDialog'
import { MonsterSpawn } from './MonsterSpawn'
import { IconInfo } from './icons'
import { fmt, fmtDate, t, useLang, useT } from '../i18n'

const fmtDay = (d: string) => {
  const ms = Date.parse(`${d}T00:00:00Z`)
  return Number.isNaN(ms) ? d : fmtDate(ms, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' })
}

export function EntryDetailsDialog({
  catalog,
  metric,
  entry,
  onClose,
  owned,
  ownedStep,
  ownedKills,
  owners,
  world,
  spawnFirst,
}: {
  catalog: Catalog
  metric: Metric
  entry: AnyEntry | null
  onClose: () => void
  /** Whether the character being viewed has it (undefined: no character). */
  owned?: boolean
  /** Bestiary / bosstiary: the character's step (-1 or undefined: unknown). */
  ownedStep?: number
  /** Bestiary / bosstiary: the character's kills, when a file said. */
  ownedKills?: number
  /** Comparing: whether each character has it (and its step; -1 unknown). Replaces `owned`. */
  owners?: EntryOwner[]
  /** A world spawn: the world to give today's chance on (none: every world's). */
  world?: string
  /** The spawn statistics right under the sheet (the spawn chances tool), not after the loot. */
  spawnFirst?: boolean
}) {
  useLang()
  if (!entry) return null

  const outfitEntry = metric === 'outfit' ? (entry as OutfitEntry) : null
  // Outfits are ranked by how many have them complete (with their addons).
  const pct = outfitEntry ? outfitFullPct(catalog, outfitEntry) : holderPct(catalog, metric, entry)
  const holders = outfitEntry ? outfitCompleteHolders(outfitEntry) : entry.holders
  const tier = tierOf(pct)
  const ach = metric === 'achievement' ? (entry as AchievementEntry) : null
  const outfit = metric === 'outfit' ? (entry as OutfitEntry) : null
  const odds = oneIn(pct)
  const monster = isMonsterMetric(metric) ? metric : null
  const steps = monster ? (entry as BestiaryEntry).steps : undefined
  const stepTotal = steps?.reduce((a, b) => a + b, 0) ?? 0
  // Monsters with step counts show their rarity on the last step of the progress panel instead.
  const reach = monster != null && steps != null && stepTotal > 0
  // Monsters show where they live and the kills they need in their sheet.
  const how = monster ? [] : howToGet(catalog, metric, entry)
  // How many bazaar characters have it (and, comparing, which of the characters do). Monsters
  // show it under their loot, the rest beside their art.
  const rarity = (
    <div className={monster ? 'details-rarity' : 'details-head'}>
      {!monster && (
        <div className="details-art">
          <EntryArt metric={metric} entry={entry} addons={outfit ? completeAddons(outfit) : undefined} />
        </div>
      )}
      <div className="grow min-0">
        {!reach && (
          <>
            <div className="details-stats">
              <span className={`details-pct tier-${tier}`}>{pct == null ? t('ui.noneSeen') : formatPct(pct)}</span>
              <TierBadge tier={tier} />
            </div>
            <p className="muted small mt-4">
              {holders == null
                ? monster
                  ? monster === 'bosstiary'
                    ? t('details.noneMastery')
                    : t('details.noneCompleted')
                  : t('details.none')
                : `${t(
                    monster
                      ? monster === 'bosstiary'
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
          </>
        )}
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
              <li key={i} className={ownerComplete(o, monster != null, metric) ? 'has' : undefined}>
                <span>
                  {ownerComplete(o, monster != null, metric) ? '✓ ' : o.owned ? '' : '✗ '}
                  {t(
                    ownerComplete(o, monster != null, metric)
                      ? 'details.ownerHas'
                      : o.owned
                        ? 'details.ownerStarted'
                        : 'details.ownerLacks',
                    { name: o.name },
                  )}
                </span>
                {monster && o.owned &&
                  (o.step != null && o.step >= 0 ? (
                    <StepBar metric={monster} step={o.step} />
                  ) : (
                    <span className="step-unknown">{t('details.ownerStepUnknown')}</span>
                  ))}
              </li>
            ))}
          </ul>
        )}
        {owned && !monster && (
          <div className="details-actions">
            <span className="details-owned-tag">✓ {t('details.hasIt')}</span>
          </div>
        )}
      </div>
    </div>
  )

  return (
    <Dialog
      open
      wide={monster != null}
      onClose={onClose}
      title={entry.name}
      subtitle={<span className="capitalize">{METRIC_SINGULAR[metric]}</span>}
    >
      {monster && (
        <MonsterSheet catalog={catalog} metric={monster} entry={entry} owned={owned} ownedStep={ownedStep} ownedKills={ownedKills} />
      )}
      {monster && spawnFirst && <MonsterSpawn monsterKey={entry.key} world={world} />}
      {!monster && rarity}

      {(how.length > 0 || (!monster && entry.free)) && (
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

      {monster && <MonsterFacts entry={entry} />}
      {monster && !spawnFirst && <MonsterSpawn monsterKey={entry.key} world={world} />}

      {reach && monster && steps && (
        <StepReach metric={monster} steps={steps} population={entryPopulation(catalog, monster, entry)} />
      )}
      {monster && (!reach || (entry.since && entry.pop != null) || owners) && rarity}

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

      {entry.holders != null && (
        <HolderList key={`${metric}:${entry.key}`} catalog={catalog} metric={metric} entry={entry} onNavigate={onClose} />
      )}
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
function HolderList({
  catalog,
  metric,
  entry,
  onNavigate,
}: {
  catalog: Catalog
  metric: Metric
  entry: AnyEntry
  onNavigate: () => void
}) {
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
    </section>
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

/** One compared character's hold on an entry (`owned`: listed, so for monsters maybe only started). */
export type EntryOwner = { name: string; owned: boolean; step?: number }

/** Has it outright: monsters and bosses only at their last step. */
function ownerComplete(o: EntryOwner, monster: boolean, metric: Metric): boolean {
  return o.owned && (!monster || o.step === STEP_MAX[metric as 'bestiary' | 'bosstiary'])
}

function ownerOf(c: Character, target: EntryTarget): EntryOwner {
  const m = target.metric
  const owned = m === 'outfit' ? target.key in c.outfit : c[m].includes(target.key)
  const step = owned && isMonsterMetric(m) ? (c.steps?.[m]?.[target.key] ?? -1) : undefined
  return { name: c.name, owned, step }
}

/** Something to open in the details dialog: a catalog entry by list and key. */
export type EntryTarget = { metric: Metric; key: string }

const OpenEntry = createContext<((t: EntryTarget) => void) | null>(null)

/** Opens an entry's details, when the page has an `EntryDetailsProvider` (null otherwise). */
export const useOpenEntry = () => useContext(OpenEntry)

/**
 * Lets anything under it (plan rows, title lists, showcase badges) open the details dialog, the same
 * one the category lists use, with the character's ownership when there is one. The layout has one
 * for the whole site (the active character); a page with its own character (or two) has its own.
 */
export function EntryDetailsProvider({
  catalog,
  character,
  compare,
  children,
}: {
  /** Null while it loads: nothing opens until then. */
  catalog: Catalog | null
  character?: Character
  /** Two characters side by side: the dialog says which of them has it. */
  compare?: Character[]
  children: ReactNode
}) {
  const [target, setTarget] = useState<EntryTarget | null>(null)
  const entry = target && catalog ? ((catalog.index[target.metric] as Map<string, AnyEntry>).get(target.key) ?? null) : null
  let owned: boolean | undefined
  let ownedStep: number | undefined
  let ownedKills: number | undefined
  if (target && character) {
    const o = ownerOf(character, target)
    owned = o.owned
    ownedStep = o.step
    if (isMonsterMetric(target.metric)) ownedKills = character.kills?.[target.metric]?.[target.key]
  }
  const owners = target && compare ? compare.map((c) => ownerOf(c, target)) : undefined
  return (
    <OpenEntry.Provider value={setTarget}>
      {children}
      {catalog && (
        <EntryDetailsDialog
          catalog={catalog}
          metric={target?.metric ?? 'achievement'}
          entry={entry}
          onClose={() => setTarget(null)}
          owned={owned}
          ownedStep={ownedStep}
          ownedKills={ownedKills}
          owners={owners}
          world={character?.world}
        />
      )}
    </OpenEntry.Provider>
  )
}

/**
 * A small "details" button for a row whose own click does something else (the map's lists pick on
 * the map): opens the entry's details. Nothing outside an `EntryDetailsProvider`.
 */
export function EntryInfoButton({ target, name }: { target: EntryTarget; name: string }) {
  const open = useOpenEntry()
  const t = useT()
  if (!open) return null
  return (
    <button
      type="button"
      className="btn btn-ghost btn-icon btn-sm row-info"
      aria-label={t('details.openFor', { name })}
      title={t('details.open')}
      onClick={() => open(target)}
    >
      <IconInfo />
    </button>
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
  owned,
  ownedStep,
  ownedKills,
}: {
  catalog: Catalog
  metric: MonsterMetric
  entry: AnyEntry
  owned?: boolean
  ownedStep?: number
  ownedKills?: number
}) {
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
