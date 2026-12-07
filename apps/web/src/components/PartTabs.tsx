import { useEffect, useRef, type ReactNode } from 'react'
import { animusPct, holderPct, titlePct, type AnyEntry, type Catalog, type Metric, type OutfitEntry } from '../data/catalog'
import { PART_LABEL, PARTS, type Completion, type PartKey } from '../lib/completion'
import { outfitFullPct } from '../lib/insights'
import { TIER_MAX_PCT } from '../lib/rarity'
import { fmt, tr, useT } from '../i18n'

/** The catalog list behind each category (titles and Animus Masteries have their own lists). */
export const PART_METRIC: Partial<Record<PartKey, Metric>> = {
  charm: 'bestiary',
  boss: 'bosstiary',
  achievements: 'achievement',
  quests: 'quest',
  outfits: 'outfit',
  mounts: 'mount',
}

const LEGACY: Record<string, PartKey> = {
  bestiary: 'charm',
  echo: 'charm',
  bosstiary: 'boss',
  achievement: 'achievements',
  quest: 'quests',
  outfit: 'outfits',
  mount: 'mounts',
  title: 'titles',
}

/** Reads a `?tab=` / `?cat=` value: a category key, or the older per-list names. */
export function parsePart(v: string | null, fallback: PartKey): PartKey {
  if (!v) return fallback
  if ((PARTS as string[]).includes(v)) return v as PartKey
  return LEGACY[v] ?? fallback
}

/** How many entries in the category are held by under 1% of characters (or nobody seen). */
export function rareCount(catalog: Catalog, part: PartKey): number {
  const rare = (pct: number | null) => pct == null || pct < TIER_MAX_PCT.epic
  if (part === 'titles') return catalog.title.filter((t) => rare(titlePct(catalog, t))).length
  if (part === 'animus') return catalog.bestiary.filter((e) => rare(animusPct(catalog, e))).length
  const m = PART_METRIC[part]!
  return (catalog[m] as AnyEntry[]).filter((e) =>
    rare(m === 'outfit' ? outfitFullPct(catalog, e as OutfitEntry) : holderPct(catalog, m, e)),
  ).length
}

/** Number of entries listed under a category. */
export function partSize(catalog: Catalog, part: PartKey): number {
  if (part === 'titles') return catalog.title.length
  if (part === 'animus') return catalog.bestiary.length
  return catalog[PART_METRIC[part]!].length
}

/**
 * One tab per completion category, shared by the character page (what's left in each) and Explore
 * (how big each is and how much of it is rare).
 */
export function PartTabs({
  catalog,
  selected,
  onSelect,
  completion,
}: {
  catalog: Catalog
  selected: PartKey
  onSelect: (k: PartKey) => void
  /** With a character's completion, each tab says what's left; without one, the category's size. */
  completion?: Completion
}) {
  const t = useT()
  const ref = useRef<HTMLDivElement>(null)
  // On phones the tabs are one swipeable row: keep the selected one in view.
  useEffect(() => {
    const row = ref.current
    const tab = row?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (!row || !tab || row.scrollWidth <= row.clientWidth) return
    const left = tab.offsetLeft - row.offsetLeft
    if (left - 16 < row.scrollLeft || left + tab.offsetWidth + 16 > row.scrollLeft + row.clientWidth)
      row.scrollTo({ left: left - 16, behavior: 'smooth' })
  }, [selected])

  return (
    <div ref={ref} className="plan-tabs part-tabs" role="tablist" aria-label={t('tabs.categories')}>
      {PARTS.map((k) => {
        let sub: ReactNode
        let off = false
        if (completion) {
          off = !completion.parts.includes(k)
          const pct = completion.max[k] ? Math.floor((1000 * completion.have[k]) / completion.max[k]) / 10 : 0
          sub = off ? t('tabs.notCounted') : pct >= 100 ? t('tabs.complete') : t('tabs.pctDone', { pct })
        } else {
          sub = (
            <>
              {tr('tabs.sizeRare', { size: fmt(partSize(catalog, k)), rare: <b className="rare">{rareCount(catalog, k)}</b> })}
            </>
          )
        }
        return (
          <button
            key={k}
            type="button"
            role="tab"
            className={off ? 'part-tab-off' : undefined}
            aria-selected={selected === k}
            onClick={() => onSelect(k)}
          >
            <span>{PART_LABEL[k]}</span>
            <small>{sub}</small>
          </button>
        )
      })}
    </div>
  )
}
