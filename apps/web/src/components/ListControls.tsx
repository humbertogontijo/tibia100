/**
 * The controls above every list (a category's full list, its to-do list, titles / Animus / Echo):
 * a search box, the filters (have / missing, then dropdowns), then the sort below them. One layout, so every category reads the same.
 */
import type { ReactNode } from 'react'
import { TIERS, TIER_LABEL, tierOf, type Tier } from '../lib/rarity'
import { IconSearch } from './icons'
import { useT } from '../i18n'

export type Choice<T extends string> = { value: T; label: ReactNode; count?: number; disabled?: boolean }

/** A dropdown filter. `''` is "any" (labelled `anyLabel`). Counts show after each option. */
export function FilterSelect<T extends string>({
  label,
  value,
  options,
  onChange,
  anyLabel,
  hint,
}: {
  label: string
  value: T | ''
  options: Choice<T>[]
  onChange: (v: T | '') => void
  anyLabel?: string
  /** Hover text explaining the filter. */
  hint?: string
}) {
  const t = useT()
  return (
    <label className="filter-select" title={hint}>
      <span>{label}</span>
      <select className="select" value={value} onChange={(e) => onChange(e.target.value as T | '')}>
        <option value="">{anyLabel ?? t('filter.any')}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled ?? o.count === 0}>
            {o.label}
            {o.count != null ? ` (${o.count})` : ''}
          </option>
        ))}
      </select>
    </label>
  )
}

/** An on / off filter, as a checkbox. `count`: how many entries turning it on adds or keeps. */
export function FilterCheck({
  label,
  checked,
  onChange,
  count,
  hint,
}: {
  label: string
  checked: boolean
  onChange: (on: boolean) => void
  count?: number
  /** Hover text explaining the filter. */
  hint?: string
}) {
  return (
    <label className="filter-check" title={hint}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        {label}
        {count != null ? ` (${count})` : ''}
      </span>
    </label>
  )
}

/** The rarity filter, with how many entries each tier has. */
export function RarityFilter({ value, onChange, pcts }: { value: Tier | ''; onChange: (v: Tier | '') => void; pcts: (number | null)[] }) {
  const t = useT()
  const counts: Partial<Record<Tier, number>> = {}
  for (const p of pcts) counts[tierOf(p)] = (counts[tierOf(p)] ?? 0) + 1
  return (
    <FilterSelect
      label={t('filter.rarity')}
      value={value}
      onChange={onChange}
      options={TIERS.map((x) => ({ value: x, label: TIER_LABEL[x], count: counts[x] ?? 0 }))}
    />
  )
}

/**
 * The sort. The first `primary` options are buttons, so the usual ways to order a list (easiest,
 * biggest prize…) are one tap away; the rest sit in a "More" dropdown. With `primary` 0 it is one
 * dropdown. The game's own order is one of the options where the category has one (see `gameOrder`).
 */
export function SortControl<S extends string>({
  value,
  options,
  onChange,
  primary = 0,
  dir,
  onFlip,
}: {
  value: S
  options: Choice<S>[]
  onChange: (v: S) => void
  primary?: number
  /** The order's direction, shown on a button that reverses it (with `onFlip`). */
  dir?: 'asc' | 'desc'
  onFlip?: () => void
}) {
  const t = useT()
  if (options.length < 2) return <div className="sort-control" />
  const quick = options.slice(0, primary)
  const rest = options.slice(primary)
  const inRest = rest.some((o) => o.value === value)
  return (
    <div className="sort-control">
      {quick.length > 0 && (
        <>
          <span className="sort-label">{t('planner.sort')}</span>
          <div className="seg sort-seg" role="group" aria-label={t('planner.sort')}>
            {quick.map((o) => (
              <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
                {o.label}
              </button>
            ))}
          </div>
        </>
      )}
      {rest.length > 0 && (
        <label className={`filter-select${quick.length ? ' sort-more' : ''}${quick.length && inRest ? ' on' : ''}`}>
          <span className={quick.length ? 'sr-only' : undefined}>{quick.length ? t('sort.more') : t('planner.sort')}</span>
          <select
            className="select"
            value={quick.length && !inRest ? '' : value}
            onChange={(e) => e.target.value && onChange(e.target.value as S)}
          >
            {quick.length > 0 && (
              <option value="" disabled hidden>
                {t('sort.more')}
              </option>
            )}
            {rest.map((o) => (
              <option key={o.value} value={o.value} disabled={o.disabled}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {dir && onFlip && (
        <button
          type="button"
          className="btn btn-sm sort-dir"
          onClick={onFlip}
          title={dir === 'asc' ? t('sort.ascHint') : t('sort.descHint')}
          aria-label={dir === 'asc' ? t('sort.ascHint') : t('sort.descHint')}
        >
          {dir === 'asc' ? t('sort.asc') : t('sort.desc')}
        </button>
      )}
    </div>
  )
}

/**
 * The whole bar: the search box, then the filters (have / missing, then the dropdowns, with
 * "Clear" when any is set), then the sort and the count.
 */
export function ListFilters({
  search,
  actions,
  sort,
  view,
  show,
  filters,
  count,
  onClear,
}: {
  search?: { value: string; onChange: (v: string) => void; placeholder: string; label: string }
  /** Buttons beside the search box. */
  actions?: ReactNode
  sort?: ReactNode
  /** How the list is laid out (e.g. creatures or hunting areas), on its own row. */
  view?: ReactNode
  show?: ReactNode
  filters?: ReactNode
  count?: ReactNode
  /** Set when a filter or the search is on. */
  onClear?: () => void
}) {
  const t = useT()
  return (
    <div className="filters">
      {(search || actions) && (
        <div className="filters-top">
          {search && (
            <label className="search">
              <IconSearch />
              <span className="sr-only">{search.label}</span>
              <input
                className="input"
                type="search"
                placeholder={search.placeholder}
                value={search.value}
                onChange={(e) => search.onChange(e.target.value)}
              />
            </label>
          )}
          {actions}
        </div>
      )}
      {view && <div className="filters-show filters-view">{view}</div>}
      {show && (
        <div className="filters-show">
          {show}
        </div>
      )}
      {(filters || onClear) && (
        <div className="filters-bar">
          {filters}
          {onClear && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClear}>
              {t('cat.clear')}
            </button>
          )}
        </div>
      )}
      {(sort || count) && (
        <div className="filters-bar filters-sort">
          {sort}
          {count && <span className="filters-count muted small num">{count}</span>}
        </div>
      )}
    </div>
  )
}
