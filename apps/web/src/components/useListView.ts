/**
 * One list's search, filters, sort and paging, declared once and rendered by `ListBar`. Every list
 * gets the same behaviour from it:
 *
 * - The sort and its direction are remembered per `scope`; picking another sort opens it in its
 *   own direction. Ties break by `tieBreak` (the name, usually), never reversed.
 * - A `show` filter is the one always on screen (All / Have / Missing); it is never "off".
 *   `choice` and `check` filters sit in the Filters panel and show as removable chips when on.
 *   Filters reset when the page is left; only the sort is remembered.
 * - Option counts are faceted (see `lib/listView`). An option that would empty the list is disabled.
 * - Any change goes back to the first page.
 */
import { useDeferredValue, useState, type ReactNode } from 'react'
import { normalizeLookup } from '../data/catalog'
import { useStoredChoice } from '../data/prefs'
import { facetCounts, flipDir, passes, sortItems, type Dir, type FilterDef, type FilterValues, type SortLast } from '../lib/listView'
import { TIERS, TIER_LABEL, tierOf, type Tier } from '../lib/rarity'
import type { Choice } from './ListControls'

export type ListSort<T> = {
  label: string
  /** Lower first; `dir` says which end the list opens on. */
  compare: (a: T, b: T) => number
  dir: Dir
  /** Entries kept after the rest whichever way the list runs (e.g. what's already done). */
  last?: SortLast<T>
}

/** `count` replaces the computed one (e.g. a list shown instead of the rows). */
type Opt = { value: string; label: string; count?: number }

export type ListFilter<T> =
  | {
      kind: 'show'
      label: string
      /** The label may take the option's count ("Have (12)"). */
      options: { value: string; label: string | ((n: number) => ReactNode) }[]
      match: (x: T, v: string) => boolean
      initial: string
    }
  | {
      kind: 'choice'
      label: string
      options: Opt[]
      match: (x: T, v: string) => boolean
      /** The "any" option's label (default "Any"). */
      anyLabel?: string
      hint?: string
      /** Hide the counts (e.g. when they'd be wrong until data loads). */
      noCounts?: boolean
    }
  | {
      kind: 'check'
      label: string
      match: (x: T) => boolean
      hint?: string
      /** On *adds* entries ("Finished": also list those): off, only the ones that `match` pass. */
      includes?: boolean
    }
  /** Free text (e.g. an item a creature drops); off when empty. */
  | { kind: 'text'; label: string; match: (x: T, v: string) => boolean; placeholder?: string; hint?: string }

export type ListViewConfig<T, S extends string> = {
  /** Where the sort is remembered (e.g. "char.titles"). */
  scope: string
  /** In the order they're offered; the first `primary` are buttons, the rest under "More". */
  sorts: Record<S, ListSort<T>>
  defaultSort: S
  primary?: number
  tieBreak?: (a: T, b: T) => number
  /** The text the search box looks in. */
  search?: (x: T) => string | string[]
  filters?: Record<string, ListFilter<T>>
  /** Entries per page; "Show more" adds two pages. */
  page?: number
}

/** A sort control's props, for `SortControl`. */
export type ListSortProps<S extends string> = {
  value: S
  options: Choice<S>[]
  onChange: (v: S) => void
  primary: number
  dir: Dir
  onFlip: () => void
}

export type ListFilterState = {
  key: string
  def: ListFilter<unknown>
  value: string | boolean
  set: (v: string | boolean) => void
  /** Per option value (a switch: under "on"). */
  counts: Record<string, number>
}

export type ListView<T, S extends string> = {
  /** Everything that passes, sorted. */
  items: T[]
  /** The current page of `items`. */
  shown: T[]
  /** How many more `showMore` would reveal (all of them, at most). */
  more: number
  showMore: () => void
  query: string
  setQuery: (q: string) => void
  sort: ListSortProps<S>
  filters: ListFilterState[]
  /** How many entries a page shows now (for lists paged by something else, e.g. groups). */
  limit: number
  /** A filter's current value ('' or false when off). */
  value: (key: string) => string | boolean
  /** The search, a panel filter, or `show` away from its initial value. */
  active: boolean
  clear: () => void
}

const initialValues = (filters: Record<string, ListFilter<never>>): FilterValues =>
  Object.fromEntries(Object.entries(filters).map(([k, f]) => [k, f.kind === 'show' ? f.initial : f.kind === 'check' ? false : '']))

export function useListView<T, S extends string>(all: readonly T[], config: ListViewConfig<T, S>): ListView<T, S> {
  const { scope, sorts, defaultSort, tieBreak, search, page = Infinity } = config
  const defs = config.filters ?? {}
  const sortKeys = Object.keys(sorts) as S[]

  const [sort, setSortRaw] = useStoredChoice<S>(`tibia100.sort.${scope}`, sortKeys, defaultSort)
  const [flip, setFlip] = useStoredChoice<'0' | '1'>(`tibia100.sort.${scope}.flip`, ['0', '1'], '0')
  const [query, setQueryRaw] = useState('')
  const initial = initialValues(defs as Record<string, ListFilter<never>>)
  const [picked, setValues] = useState<FilterValues>(initial)
  // Filters that appeared since (e.g. a character was picked) start at their initial value.
  const valueOf = (from: FilterValues): FilterValues =>
    Object.fromEntries(Object.keys(defs).map((k) => [k, k in from ? from[k]! : initial[k]!]))
  const values = valueOf(picked)
  // Typing stays responsive on long lists: the list follows a moment later.
  const deferredPicked = useDeferredValue(picked)
  const deferredQuery = useDeferredValue(query)
  const [limit, setLimit] = useState(page)
  const firstPage = () => setLimit(page)

  // Filter definitions in the pure form (`show` is a choice that is never off).
  const pure: Record<string, FilterDef<T>> = {}
  for (const [k, f] of Object.entries(defs)) {
    pure[k] =
      f.kind === 'check'
        ? { kind: 'check', match: f.match }
        : f.kind === 'text'
          ? { kind: 'choice', options: [], match: (x, v) => f.match(x, normalizeLookup(v)) }
          : { kind: 'choice', options: f.options.map((o) => o.value), match: f.match }
  }

  const q = normalizeLookup(deferredQuery)
  const applied = valueOf(deferredPicked)
  const searched = q
    ? all.filter((x) => {
        const text = search?.(x) ?? []
        return (Array.isArray(text) ? text : [text]).some((s) => normalizeLookup(s).includes(q))
      })
    : all
  // A switch that includes entries filters while it is off.
  for (const [k, f] of Object.entries(defs)) if (f.kind === 'check' && f.includes) applied[k] = !applied[k]
  const counts = facetCounts(searched, pure, applied)
  const def = sorts[sort]
  const dir = flip === '1' ? flipDir(def.dir) : def.dir
  const items = sortItems(
    searched.filter((x) => passes(x, pure, applied)),
    def.compare,
    dir,
    tieBreak,
    def.last,
  )

  const set = (key: string, v: string | boolean) => {
    setValues((prev) => ({ ...prev, [key]: v }))
    firstPage()
  }
  const active = Boolean(query.trim()) || Object.keys(defs).some((k) => values[k] !== initial[k])

  return {
    items,
    shown: items.slice(0, limit),
    more: Math.max(0, items.length - limit),
    showMore: () => setLimit((l) => l + page * 2),
    limit,
    value: (key) => values[key] ?? '',
    query,
    setQuery: (v) => {
      setQueryRaw(v)
      firstPage()
    },
    sort: {
      value: sort,
      options: sortKeys.map((s) => ({ value: s, label: sorts[s].label })),
      onChange: (v) => {
        setSortRaw(v)
        setFlip('0')
        firstPage()
      },
      primary: config.primary ?? 0,
      dir,
      onFlip: () => {
        setFlip(flip === '1' ? '0' : '1')
        firstPage()
      },
    },
    filters: Object.entries(defs).map(([key, f]) => ({
      key,
      def: f as ListFilter<unknown>,
      value: values[key] ?? '',
      set: (v) => set(key, v),
      counts: Object.fromEntries(
        Object.entries(counts[key] ?? {}).map(([o, n]) => [o, (f.kind === 'choice' ? f.options.find((x) => x.value === o)?.count : undefined) ?? n]),
      ),
    })),
    active,
    clear: () => {
      setQueryRaw('')
      setValues(initial)
      firstPage()
    },
  }
}

/** The rarity filter every catalog list has, by each entry's holder share. */
export function rarityFilter<T>(label: string, pct: (x: T) => number | null): ListFilter<T> {
  return {
    kind: 'choice',
    label,
    options: TIERS.map((x) => ({ value: x, label: TIER_LABEL[x] })),
    match: (x, v) => tierOf(pct(x)) === (v as Tier),
  }
}
