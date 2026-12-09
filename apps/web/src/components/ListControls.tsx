/**
 * The controls above every list: `ListBar` (search, Filters, show, sort, active filters), driven by
 * `useListView`, and the pieces it and the map tools' `ToolBar` are built from. One layout, so every
 * list reads the same.
 */
import type { ReactNode } from 'react'
import { IconSearch, IconSliders, IconX } from './icons'
import { Popover } from './Popover'
import type { ListFilter, ListFilterState, ListView } from './useListView'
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
 * The bar above every list, driven by `useListView`. Compact on purpose:
 *
 * 1. the search box, the "Filters" button (with how many are on) and any `actions`;
 * 2. the `show` choice (All / Have / Missing), any `view` switch, the sort and the count;
 * 3. only while something is filtered: a removable chip per panel filter and "Clear filters" (the
 *    count moves here).
 *
 * The panel holds the less-used filters (rarity, type, switches) and any `settings`; on a phone it
 * opens as a sheet.
 */
export function ListBar<T, S extends string>({
  list,
  search,
  actions,
  view,
  count,
  settings,
}: {
  list: ListView<T, S>
  search?: { label: string; placeholder: string }
  actions?: ReactNode
  /** How the list is laid out (e.g. creatures or areas), beside the show choice. */
  view?: ReactNode
  /** The count (e.g. "37 titles"). */
  count?: (n: number) => ReactNode
  /** Options at the end of the panel that change what the list holds but aren't filters (they
   * stay set; no chip). */
  settings?: ReactNode
}) {
  const show = list.filters.filter((f) => f.def.kind === 'show')
  const panel = list.filters.filter((f) => f.def.kind !== 'show')
  const countEl = count && <span className="filters-count muted small num">{count(list.items.length)}</span>
  return (
    <div className="list-bar">
      {(search || panel.length > 0 || actions) && (
        <div className="list-bar-top">
          {search && (
            <label className="search">
              <IconSearch />
              <span className="sr-only">{search.label}</span>
              <input
                className="input"
                type="search"
                placeholder={search.placeholder}
                value={list.query}
                onChange={(e) => list.setQuery(e.target.value)}
              />
            </label>
          )}
          {panel.length > 0 && <FiltersButton list={list} settings={settings} />}
          {actions}
        </div>
      )}
      <div className="list-bar-main">
        {show.map((f) => {
          const d = f.def as Extract<ListFilter<unknown>, { kind: 'show' }>
          return (
            <div key={f.key} className="seg list-bar-show" role="group" aria-label={d.label}>
              {d.options.map((o) => (
                <button key={o.value} type="button" aria-pressed={f.value === o.value} onClick={() => f.set(o.value)}>
                  {typeof o.label === 'function' ? o.label(f.counts[o.value] ?? 0) : o.label}
                </button>
              ))}
            </div>
          )
        })}
        {view}
        <SortControl {...list.sort} />
        {!list.active && countEl}
      </div>
      {list.active && <ActiveFilters list={list} count={countEl} />}
    </div>
  )
}

/** The panel filters behind a button that counts the ones on; on a phone, a sheet. */
export function FiltersButton<T, S extends string>({
  list,
  settings,
  small = false,
}: {
  list: ListView<T, S>
  settings?: ReactNode
  small?: boolean
}) {
  const t = useT()
  const panel = list.filters.filter((f) => f.def.kind !== 'show')
  const on = panel.filter(isFilterOn)
  return (
    <Popover
      className="list-bar-panel"
      buttonClass={`btn${small ? ' btn-sm' : ''} list-bar-filters-btn${on.length ? ' on' : ''}`}
      label={t('common.filters')}
      button={
        <>
          <IconSliders />
          <span className="list-bar-filters-word">{t('common.filters')}</span>
          {on.length > 0 && <span className="tool-filters-n">{on.length}</span>}
        </>
      }
    >
      {(close) => (
        <>
          <span className="list-bar-panel-title">{t('common.filters')}</span>
          {panel.map((f) => (
            <PanelFilter key={f.key} f={f} />
          ))}
          {settings}
          <span className="list-bar-panel-foot">
            <button type="button" className="btn btn-ghost btn-sm" disabled={!on.length} onClick={() => on.forEach(turnOff)}>
              {t('cat.clear')}
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={close}>
              {t('filter.done')}
            </button>
          </span>
        </>
      )}
    </Popover>
  )
}

/** While something is filtered: a removable chip per panel filter that is on, "Clear filters", the count. */
export function ActiveFilters<T, S extends string>({ list, count }: { list: ListView<T, S>; count?: ReactNode }) {
  const t = useT()
  const on = list.filters.filter((f) => f.def.kind !== 'show' && isFilterOn(f))
  return (
    <div className="list-bar-active">
      {on.map((f) => {
        const d = f.def
        const text =
          d.kind === 'choice'
            ? `${d.label}: ${d.options.find((o) => o.value === f.value)?.label ?? String(f.value)}`
            : d.kind === 'text'
              ? `${d.label}: ${String(f.value).trim()}`
              : d.label
        return (
          <button
            key={f.key}
            type="button"
            className="list-chip"
            aria-label={t('filter.remove', { name: text })}
            title={t('filter.remove', { name: text })}
            onClick={() => turnOff(f)}
          >
            {text}
            <IconX />
          </button>
        )
      })}
      <button type="button" className="btn btn-ghost btn-sm" onClick={list.clear}>
        {t('cat.clear')}
      </button>
      {count}
    </div>
  )
}

const isFilterOn = (f: ListFilterState) => f.value !== '' && f.value !== false && !(typeof f.value === 'string' && !f.value.trim())
const turnOff = (f: ListFilterState) => f.set(f.def.kind === 'check' ? false : '')

function PanelFilter({ f }: { f: ListFilterState }) {
  const d = f.def
  if (d.kind === 'check')
    return (
      <FilterCheck
        label={d.label}
        hint={d.hint}
        checked={f.value === true}
        count={d.includes ? undefined : f.counts.on}
        onChange={(v) => f.set(v)}
      />
    )
  if (d.kind === 'text')
    return (
      <label className="filter-select filter-text" title={d.hint}>
        <span>{d.label}</span>
        <input className="input" type="search" value={f.value as string} placeholder={d.placeholder} onChange={(e) => f.set(e.target.value)} />
      </label>
    )
  if (d.kind !== 'choice') return null
  return (
    <FilterSelect
      label={d.label}
      hint={d.hint}
      anyLabel={d.anyLabel}
      value={f.value as string}
      onChange={(v) => f.set(v)}
      options={d.options.map((o) => ({
        value: o.value,
        label: o.label,
        count: d.noCounts ? undefined : f.counts[o.value],
        // Keep the current pick selectable even when the other filters leave it empty.
        disabled: !d.noCounts && f.counts[o.value] === 0 && f.value !== o.value,
      }))}
    />
  )
}
