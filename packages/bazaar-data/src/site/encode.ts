/** Compact encodings for the bundle's files. */

/** Most rows in the score sample (`countSample`). */
export const COUNT_SAMPLE_MAX = 10_000

/** At most `max` rows, evenly spaced (deterministic, so an unchanged input builds the same file). */
export function evenSample<T>(rows: T[], max: number): T[] {
  if (rows.length <= max) return rows
  return Array.from({ length: max }, (_, i) => rows[Math.floor((i * rows.length) / max)]!)
}
/** Holder files list at most this many auctions inline; more are table indices. */
export const INLINE_MAX = 200

/** A base64url bitset over `size` indices; undefined when none is set. */
export function encodeBits(indices: Iterable<number>, size: number): string | undefined {
  const bytes = new Uint8Array(Math.ceil(size / 8))
  let any = false
  for (const i of indices) {
    bytes[i >> 3]! |= 1 << (i & 7)
    any = true
  }
  if (!any) return undefined
  return Buffer.from(bytes).toString('base64url')
}

/** Values at percentiles 0..100. */
export function quantiles(values: number[]): number[] {
  if (!values.length) return []
  const sorted = [...values].sort((a, b) => a - b)
  return Array.from({ length: 101 }, (_, p) =>
    sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * (sorted.length - 1)))]!,
  )
}

/** One char per index (`.` none, else the step), trailing `.` trimmed; undefined without steps. */
export function stepString(steps: Map<number, number> | null, n: number): string | undefined {
  if (!steps) return undefined
  let s = ''
  for (let i = 0; i < n; i++) s += steps.has(i) ? String(steps.get(i)) : '.'
  return s.replace(/\.+$/, '') || undefined
}
