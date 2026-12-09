/**
 * How every list on the site searches, filters and sorts, without React: the rules `useListView`
 * applies, so they behave the same on every page.
 *
 * - A sort is a comparator in its own terms (lower first) plus the direction it opens in; flipping
 *   reverses the comparator only, so the tie-break (usually the name) always reads A–Z.
 * - A filter is off at `''` (a choice) or `false` (an on / off switch). Each option's count is how
 *   many entries it would leave given the search and every *other* filter (faceted counts), so an
 *   option that would empty the list shows 0.
 */

export type Dir = 'asc' | 'desc'

export type SortDef<T> = { compare: (a: T, b: T) => number; dir: Dir }

export type FilterDef<T> =
  | { kind: 'choice'; options: readonly string[]; match: (x: T, v: string) => boolean }
  | { kind: 'check'; match: (x: T) => boolean }

export type FilterValue = string | boolean
export type FilterValues = Record<string, FilterValue>

export const isOn = (v: FilterValue | undefined): boolean => v !== '' && v !== false && v != null

export const flipDir = (d: Dir): Dir => (d === 'asc' ? 'desc' : 'asc')

/** Whether `x` passes every filter that is on, except `skip`. */
export function passes<T>(x: T, defs: Record<string, FilterDef<T>>, values: FilterValues, skip?: string): boolean {
  for (const key in defs) {
    if (key === skip) continue
    const v = values[key]
    if (!isOn(v)) continue
    const d = defs[key]!
    if (d.kind === 'check' ? !d.match(x) : !d.match(x, v as string)) return false
  }
  return true
}

/**
 * Per filter, how many of `items` each option would leave: for a choice, per option value; for a
 * switch, under `'on'`.
 */
export function facetCounts<T>(
  items: readonly T[],
  defs: Record<string, FilterDef<T>>,
  values: FilterValues,
): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {}
  for (const key in defs) {
    const d = defs[key]!
    const counts: Record<string, number> = {}
    if (d.kind === 'check') counts.on = 0
    else for (const o of d.options) counts[o] = 0
    for (const x of items) {
      if (!passes(x, defs, values, key)) continue
      if (d.kind === 'check') {
        if (d.match(x)) counts.on!++
      } else {
        for (const o of d.options) if (d.match(x, o)) counts[o]!++
      }
    }
    out[key] = counts
  }
  return out
}

/** Entries that go after the rest whichever way the list runs (e.g. what's already done), in their own order. */
export type SortLast<T> = { when: (x: T) => boolean; compare: (a: T, b: T) => number }

/**
 * A sorted copy: by `compare`, lowest first when `dir` is asc; ties by `tieBreak` (never reversed).
 * Entries matching `last` follow the rest, by `last.compare` (never reversed either).
 */
export function sortItems<T>(
  items: readonly T[],
  compare: (a: T, b: T) => number,
  dir: Dir,
  tieBreak?: (a: T, b: T) => number,
  last?: SortLast<T>,
): T[] {
  const sign = dir === 'asc' ? 1 : -1
  const tie = (a: T, b: T) => (tieBreak ? tieBreak(a, b) : 0)
  return [...items].sort((a, b) => {
    if (last) {
      const la = last.when(a)
      const lb = last.when(b)
      if (la !== lb) return la ? 1 : -1
      if (la) return last.compare(a, b) || tie(a, b)
    }
    return sign * compare(a, b) || tie(a, b)
  })
}
