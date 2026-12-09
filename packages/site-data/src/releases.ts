/**
 * When each entry came out, so its rarity counts only the characters that could have it.
 *
 * Tibia adds content with each update, while the bazaar sample spans months: a mount from an update
 * two weeks old would otherwise be measured against every character sold before it existed. An
 * entry's share is therefore taken over the auctions listed on or after its release day.
 *
 * Release days have one source, TibiaWiki's update pages (`generated/v1/updates`): every entry maps
 * to a game version (its wiki `implemented`, or its id neighbour's), and the version to a day.
 */
import type { UpdateCatalogEntry } from '@tibia100/tibia-wiki/types'
import type { AuctionFact } from '@tibia100/tibia-bazaar/models'

/** The version line of a build: `15.40.bc14e9` → `15.40`, `7.8` → `7.8`. */
export function versionLine(version: string): string | null {
  const m = /^(\d+)\.(\d+)/.exec(version.trim())
  return m ? `${m[1]}.${m[2]}` : null
}

/** How the wiki writes a version or update in `implemented` fields → a lookup key. */
function updateKey(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, '')
    .replace(/^Updates\//i, '')
    .replace(/\s*\?$/, '')
    .trim()
    .toLowerCase()
}

/**
 * Wiki `implemented` → the day it went live. It may name a build (`15.32.fc9100`: that build's day),
 * an update (`Summer Update 2026`, as titles do: its day), or a build the update pages don't list
 * (`15.40.ba705a`, a test-server build: the first day of its version line, 15.40). Null when the
 * update pages know none of these.
 */
export function versionDates(updates: readonly UpdateCatalogEntry[]): (version: string | null | undefined) => string | null {
  const exact = new Map<string, string>()
  const byLine = new Map<string, string>()
  const earliest = (map: Map<string, string>, key: string, date: string) => {
    if (!map.has(key) || date < map.get(key)!) map.set(key, date)
  }
  for (const { version, date, name } of updates) {
    earliest(exact, updateKey(version), date)
    if (name) earliest(exact, updateKey(name), date)
    const line = versionLine(version)
    if (line) earliest(byLine, line, date)
  }
  return (version) => {
    const key = version ? updateKey(version) : ''
    if (!key) return null
    const line = versionLine(key)
    return exact.get(key) ?? (line ? byLine.get(line) : undefined) ?? null
  }
}

/**
 * Versions for entries the wiki doesn't date, from their id neighbours. Ids grow with each update
 * (achievement ids, mount ids, outfit looks, creature race ids), so an undated entry is at least as
 * new as the nearest lower id that has a version: it gets that one. Entries without an id, or with
 * no dated entry below them, stay null.
 */
export function fillVersionsById(entries: readonly { id: number | null | undefined; version: string | null | undefined }[]): (string | null)[] {
  const out = entries.map((e) => e.version?.trim() || null)
  const order = entries
    .map((e, i) => ({ id: e.id, i }))
    .filter((x): x is { id: number; i: number } => x.id != null && Number.isFinite(x.id))
    .sort((a, b) => a.id - b.id)
  let below: string | null = null
  for (const { i } of order) {
    if (out[i]) below = out[i]
    else out[i] = below
  }
  return out
}

/**
 * Echo Wardens came with the Summer Update 2026 (15.30, released 2026-07-13). Auction pages show the
 * column for older characters too (all "not killed"), so shares count only auctions listed since.
 */
export const ECHO_WARDEN_RELEASE = '2026-07-13'

/** Calendar day the auction was listed (`details.auction_start`); end date if start was never stored. */
export function auctionStartDay(f: Pick<AuctionFact, 'auction_end_date' | 'details'>): string {
  return f.details?.auction_start?.slice(0, 10) || f.auction_end_date
}

/** Auctions per listing day → how many were listed on or after a given day. */
export function countSince(perDay: ReadonlyMap<string, number>): (day: string) => number {
  const days = [...perDay.keys()].sort()
  const suffix = new Array<number>(days.length + 1).fill(0)
  for (let i = days.length - 1; i >= 0; i--) suffix[i] = suffix[i + 1]! + perDay.get(days[i]!)!
  return (day) => {
    let lo = 0
    let hi = days.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (days[mid]! < day) lo = mid + 1
      else hi = mid
    }
    return suffix[lo]!
  }
}
