/** What two characters (or a character and a bazaar snapshot) have and lack, side by side. */
import { useMemo, useState } from 'react'
import { CompletionRadar } from './Completion'
import { openRowProps, useOpenEntry } from './EntryDetails'
import { RarityCell, Segmented } from './ui'
import { EntryArt, Slot } from './Slot'
import {
  holderPct,
  isCreatureMetric,
  STEP_MAX,
  METRIC_LABEL,
  type AnyEntry,
  type Catalog,
  type Metric,
  type OutfitEntry,
  type TitleEntry,
  type BestiaryEntry,
  titlePct,
  animusPct,
  echoPct,
} from '../data/catalog'
import { type Character } from '../data/characters'
import { completionOf, formatCompletion, PART_LABEL, PARTS, type PartKey } from '../lib/completion'
import { hasEcho } from '../lib/progress'
import { ownedTitles } from '../lib/titles'
import { PART_METRIC } from './PartTabs'
import { useCountResets, useScoreParts } from '../data/prefs'
import { byRarity, outfitComplete, outfitPct, ownedSet } from '../lib/insights'
import { tierOf } from '../lib/rarity'
import { fmt, useLang, useT } from '../i18n'

/** The lists the comparison can show: a catalog metric, the character titles, or the bestiary's
 * Echo Wardens and Animus Masteries. */

export type ListKind = Metric | 'title' | 'echo' | 'animus'

/** Lists held or not, with nothing in between to show as in progress. */
const isBinaryList = (l: ListKind): l is 'title' | 'echo' | 'animus' => l === 'title' || l === 'echo' || l === 'animus'
/** The catalog list behind a list's entries (Echo Wardens and Animus Masteries are creatures). */
const entryMetric = (l: ListKind): Metric | 'title' => (l === 'echo' || l === 'animus' ? 'bestiary' : l)
/** A list's heading. */
const listLabel = (l: ListKind): string =>
  l === 'title' ? PART_LABEL.titles : l === 'echo' ? PART_LABEL.echo : l === 'animus' ? PART_LABEL.animus : METRIC_LABEL[l]

type Item = { entry: AnyEntry | TitleEntry; pct: number | null; addons?: number }

/** Where a character stands on an entry: finished, started (an outfit without every addon, a
 * creature short of its last step, an active quest), or nothing of it. */
type Progress = 'done' | 'started' | 'none'

/** What the comparison lists: who has each entry, who has it in progress, or what neither has. */
type View = 'have' | 'started' | 'nobody'

function progressOf(c: Character, metric: Metric, entry: AnyEntry): Progress {
  if (metric === 'outfit') {
    const addons = c.outfit[entry.key]
    if (addons == null) return 'none'
    return outfitComplete(entry as OutfitEntry, addons) ? 'done' : 'started'
  }
  if (isCreatureMetric(metric)) {
    if (!c[metric].includes(entry.key)) return (c.kills?.[metric]?.[entry.key] ?? 0) > 0 ? 'started' : 'none'
    return c.steps?.[metric]?.[entry.key] === STEP_MAX[metric] ? 'done' : 'started'
  }
  if (c[metric].includes(entry.key)) return 'done'
  return metric === 'quest' && (c.questActive ?? []).includes(entry.key) ? 'started' : 'none'
}

const COLUMN_LIMIT = 60
const COMPARE_SLOT = 52
/** The list a category's row opens. */
function listOfPart(k: PartKey): ListKind {
  return k === 'titles' ? 'title' : k === 'echo' ? 'echo' : k === 'animus' ? 'animus' : PART_METRIC[k]!
}

/**
 * The pair's scores (radar and overall percent each) over one row per category the visitor counts:
 * each side's finished entries against the category's total, as the score counts them. Picking a
 * row shows its list below.
 */
export function CompareCompletion({
  catalog,
  a,
  b,
  list,
  onPick,
}: {
  catalog: Catalog
  a: Character
  b: Character
  list: ListKind
  onPick: (list: ListKind) => void
}) {
  const [parts] = useScoreParts()
  const [resets] = useCountResets()
  useLang()
  const ca = completionOf(catalog, a, parts, resets)
  const cb = completionOf(catalog, b, parts, resets)
  // Counted categories by the list they open (one each), in display order.
  const groups = new Map<ListKind, PartKey[]>()
  for (const k of PARTS.filter((k) => parts.includes(k))) {
    const l = listOfPart(k)
    groups.set(l, [...(groups.get(l) ?? []), k])
  }
  return (
    <div className="card card-pad compare-completion" style={{ marginBottom: 24 }}>
      {[
        [a, ca],
        [b, cb],
      ].map(([c, comp], i) => {
        const ch = c as Character
        const cc = comp as typeof ca
        const other = i === 0 ? cb : ca
        return (
          <div key={ch.id} className={`cc-side cmp-${i === 0 ? 'a' : 'b'}${i === 1 ? ' cc-right' : ''}`}>
            <CompletionRadar completion={cc} size={72} />
            <div>
              <div className="muted small">{ch.name}</div>
              <div className={`cc-pct${cc.exact > other.exact ? ' lead' : ''}`}>{formatCompletion(cc.ratio)}</div>
            </div>
          </div>
        )
      })}
      <div className="score cc-parts">
        {[...groups].map(([l, ks]) => (
          <div
            key={l}
            className="score-group"
            role="button"
            tabIndex={0}
            aria-current={list === l}
            onClick={() => onPick(l)}
            onKeyDown={(e) => e.key === 'Enter' && onPick(l)}
          >
            {ks.map((k) => (
              <ScoreRow key={k} label={PART_LABEL[k]} total={ca.max[k]} na={ca.have[k]} nb={cb.have[k]} />
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

/** One category: each side's count and share of its total, with bars that grow outward. */
function ScoreRow({ label, total, na, nb }: { label: string; total: number; na: number; nb: number }) {
  // Bars show real progress: each side against everything in the category, not against the leader.
  const share = (n: number) => (total ? Math.min(100, (100 * n) / total) : 0)
  const pct = (n: number) => `${fmt(Math.floor(share(n) * 10) / 10)}%`
  const t = useT()
  useLang()
  return (
    <div className="score-row">
      <span className={`score-val${na > nb ? ' win' : ''}`}>
        <b>{fmt(na)}</b>
        <small>{pct(na)}</small>
      </span>
      <div className="score-bar left">
        <span style={{ width: `${share(na)}%` }} />
      </div>
      <span className="score-label">
        {label}
        <small>{t('cmp.ofTotal', { n: fmt(total) })}</small>
      </span>
      <div className="score-bar right">
        <span style={{ width: `${share(nb)}%` }} />
      </div>
      <span className={`score-val right${nb > na ? ' win' : ''}`}>
        <b>{fmt(nb)}</b>
        <small>{pct(nb)}</small>
      </span>
    </div>
  )
}

export function Diff({
  catalog,
  metric,
  a,
  b,
  mobileCol,
  setMobileCol,
}: {
  catalog: Catalog
  metric: ListKind
  a: Character
  b: Character
  mobileCol: 'a' | 'both' | 'b'
  setMobileCol: (v: 'a' | 'both' | 'b') => void
}) {
  // What each side holds, as the score counts it: titles ticked or proven by the character's data,
  // Echo Wardens of creatures that can have one, Animus Masteries of catalog creatures.
  const owned = useMemo(() => {
    const of = (c: Character): Set<string> => {
      if (metric === 'title') return ownedTitles(catalog, c)
      if (metric === 'echo') {
        return new Set(
          (c.echo ?? []).filter((k) => {
            const e = catalog.index.bestiary.get(k)
            return e != null && hasEcho(e)
          }),
        )
      }
      if (metric === 'animus') return new Set((c.animus ?? []).filter((k) => catalog.index.bestiary.has(k)))
      return ownedSet(c, metric)
    }
    return [of(a), of(b)]
  }, [catalog, metric, a, b])
  const pctOf = useMemo(
    () => (entry: AnyEntry | TitleEntry, addons?: number) =>
      metric === 'title'
        ? titlePct(catalog, entry as TitleEntry)
        : metric === 'animus'
          ? animusPct(catalog, entry as BestiaryEntry)
          : metric === 'echo'
            ? echoPct(catalog, entry as BestiaryEntry)
            : metric === 'outfit'
          ? outfitPct(catalog, entry as never, addons)
          : holderPct(catalog, metric, entry as AnyEntry),
    [catalog, metric],
  )
  const rarity = metric !== 'echo' || !!catalog.echoPopulation
  const views = useMemo(() => {
    const [sa, sb] = owned as [Set<string>, Set<string>]
    const entries = (
      metric === 'title'
        ? catalog.title
        : metric === 'echo'
          ? catalog.bestiary.filter(hasEcho)
          : catalog[entryMetric(metric) as Metric]
    ) as (AnyEntry | TitleEntry)[]
    const outfitAddons = (c: Character, key: string) => (metric === 'outfit' ? c.outfit[key] : undefined)
    const item = (entry: AnyEntry | TitleEntry, addons?: number): Item => ({
      entry,
      pct: pctOf(entry, addons),
      ...(addons != null ? { addons } : {}),
    })
    const progress = (c: Character, set: Set<string>, entry: AnyEntry | TitleEntry): Progress =>
      isBinaryList(metric) ? (set.has(entry.key) ? 'done' : 'none') : progressOf(c, metric, entry as AnyEntry)
    const out = {
      have: { a: [] as Item[], both: [] as Item[], b: [] as Item[] },
      started: { a: [] as Item[], both: [] as Item[], b: [] as Item[] },
      nobody: [] as Item[],
    }
    for (const entry of entries) {
      const k = entry.key
      const [inA, inB] = [sa.has(k), sb.has(k)]
      // Shared outfits: the bar shows the addons both characters have.
      if (inA && inB) out.have.both.push(item(entry, metric === 'outfit' ? (outfitAddons(a, k) ?? 0) & (outfitAddons(b, k) ?? 0) : undefined))
      else if (inA) out.have.a.push(item(entry, outfitAddons(a, k)))
      else if (inB) out.have.b.push(item(entry, outfitAddons(b, k)))
      const [pa, pb] = [progress(a, sa, entry), progress(b, sb, entry)]
      if (pa === 'started' && pb === 'started') out.started.both.push(item(entry))
      else if (pa === 'started') out.started.a.push(item(entry, outfitAddons(a, k)))
      else if (pb === 'started') out.started.b.push(item(entry, outfitAddons(b, k)))
      if (pa === 'none' && pb === 'none' && !inA && !inB) out.nobody.push(item(entry))
    }
    for (const group of [out.have, out.started]) for (const list of Object.values(group)) list.sort(byRarity)
    out.nobody.sort(byRarity)
    return out
  }, [catalog, metric, a, b, owned, pctOf])

  const [view, setView] = useState<View>('have')
  // Titles, Echo Wardens and Animus Masteries are held or not: nothing to show in progress.
  const shown: View = isBinaryList(metric) && view === 'started' ? 'have' : view
  const t = useT()
  const sides = shown === 'nobody' ? null : views[shown]
  const cols = sides
    ? shown === 'have'
      ? [
          { id: 'a' as const, title: t('cmp.only', { name: a.name }), items: sides.a },
          { id: 'both' as const, title: t('cmp.bothHave'), items: sides.both },
          { id: 'b' as const, title: t('cmp.only', { name: b.name }), items: sides.b },
        ]
      : [
          { id: 'a' as const, title: t('cmp.onlyStarted', { name: a.name }), items: sides.a },
          { id: 'both' as const, title: t('cmp.bothStarted'), items: sides.both },
          { id: 'b' as const, title: t('cmp.onlyStarted', { name: b.name }), items: sides.b },
        ]
    : null
  const count = (v: Exclude<View, 'nobody'>) => views[v].a.length + views[v].both.length + views[v].b.length

  return (
    <section>
      <div className="row between wrap gap-12" style={{ marginBottom: 14 }}>
        <h2 className="section-title">{listLabel(metric)}</h2>
        <Segmented
          label={t('cmp.group')}
          value={shown}
          onChange={setView}
          options={[
            { value: 'have' as const, label: `${t('cmp.view.have')} · ${count('have')}` },
            ...(isBinaryList(metric)
              ? []
              : [{ value: 'started' as const, label: `${t('cmp.view.started')} · ${count('started')}` }]),
            { value: 'nobody' as const, label: `${t('cmp.view.nobody')} · ${views.nobody.length}` },
          ]}
        />
        <div className="show-mobile-only" hidden={!cols}>
          <Segmented
            label={t('cmp.column')}
            value={mobileCol}
            onChange={setMobileCol}
            options={(cols ?? []).map((c) => ({
              value: c.id,
              label: `${c.id === 'both' ? t('cmp.both') : c.id.toUpperCase()} · ${c.items.length}`,
            }))}
          />
        </div>
      </div>
      {cols ? (
        <div className="venn">
          {cols.map((c) => (
            <Column
              key={c.id}
              metric={metric}
              title={c.title}
              items={c.items}
              hiddenOnMobile={mobileCol !== c.id}
              rarity={rarity}
            />
          ))}
        </div>
      ) : (
        <div className="venn venn-one">
          <Column metric={metric} title={t('cmp.neitherTitle')} items={views.nobody} hiddenOnMobile={false} rarity={rarity} />
        </div>
      )}
    </section>
  )
}

/** Two halves under an outfit: left = addon 1, right = addon 2. */
function AddonBar({ addons }: { addons: number }) {
  const t = useT()
  return (
    <span
      className="cmp-addon-bar"
      role="img"
      aria-label={
        addons === 3
          ? t('cmp.addonsBoth')
          : addons === 0
            ? t('cmp.addonsNone')
            : t('cmp.addonN', { n: addons === 1 ? 1 : 2 })
      }
    >
      <span className={(addons & 1) ? 'on' : undefined} />
      <span className={(addons & 2) ? 'on' : undefined} />
    </span>
  )
}

function Column({
  metric,
  title,
  items,
  hiddenOnMobile,
  rarity,
}: {
  metric: ListKind
  title: string
  items: Item[]
  hiddenOnMobile: boolean
  /** Whether the catalog has shares for this list (Echo Wardens only once auctions record them). */
  rarity: boolean
}) {
  const [all, setAll] = useState(false)
  const openEntry = useOpenEntry()
  const shown = all ? items : items.slice(0, COLUMN_LIMIT)
  // Echo Wardens and Animus Masteries are creatures: drawn and opened as bestiary entries.
  const base = entryMetric(metric)
  const t = useT()
  return (
    <div className={`venn-col${hiddenOnMobile ? ' hide-on-mobile' : ''}`}>
      <h3>
        {title} <span>{items.length}</span>
      </h3>
      <div className="list">
        {items.length === 0 ? (
          <div className="empty small">{t('cmp.nothing')}</div>
        ) : (
          shown.map(({ entry, pct, addons }) => {
            const tier = tierOf(pct)
            const outfit = metric === 'outfit' ? (entry as OutfitEntry) : null
            const showAddons = outfit != null && outfit.addonRule !== 'none' && addons != null
            return (
              <div
                key={entry.key}
                className={`entry readonly tier-${tier}${metric === 'outfit' ? ' cmp-outfit' : ''}`}
                {...openRowProps(openEntry && base !== 'title' ? () => openEntry({ metric: base, key: entry.key }) : null)}
              >
                <div className="title" style={{ minWidth: 0 }}>
                  <span className="cmp-art">
                    <Slot tier={tier} size={COMPARE_SLOT}>
                      <EntryArt
                        metric={base}
                        entry={entry}
                        addons={outfit ? (addons ?? 0) : undefined}
                      />
                    </Slot>
                    {showAddons && <AddonBar addons={addons} />}
                  </span>
                  <span className="nm">{entry.name}</span>
                </div>
                {rarity && <RarityCell pct={pct} />}
              </div>
            )
          })
        )}
        {items.length > shown.length && (
          <div className="list-more">
            <button type="button" className="btn btn-sm" onClick={() => setAll(true)}>
              {t('imp.showAll', { n: items.length })}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
