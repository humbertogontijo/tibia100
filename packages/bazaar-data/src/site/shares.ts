/**
 * What each entry's holder count is a share *of*: entries released after the sample began count only
 * the characters captured since (see `releases.ts`), and what the recent updates added.
 */
import titlesWiki from '@tibia100/tibia-wiki/generated/v1/titles'
import updatesWiki from '@tibia100/tibia-wiki/generated/v1/updates'
import { METRICS, type EntryBase as Base, type Metric, type SiteCatalog, type UpdateDigest } from '@tibia100/shared/siteData'
import { countSince, versionDates } from '../releases.ts'
import { trackedLists, type Tracked } from './catalog.ts'
import type { PerDay, Tally } from './tally.ts'

/** Named updates kept in the digest, newest first. */
const UPDATE_DIGEST_SIZE = 8

export type ReleasedOn = (version: string | null | undefined) => string | null

/** A game version's release day; versions the update pages don't list are counted in `undated`. */
export function releaseDays() {
  const dayOf = versionDates(updatesWiki)
  const undated = new Map<string, number>()
  const releasedOn: ReleasedOn = (version) => {
    const released = dayOf(version)
    if (version && !released) undated.set(version, (undated.get(version) ?? 0) + 1)
    return released
  }
  return { releasedOn, undated }
}

/** Characters captured since a release, or null when the release predates the sample. */
function capturedSince(perDay: PerDay) {
  const count = countSince(perDay)
  const firstDay = [...perDay.keys()].sort()[0]
  return (released: string | null) => {
    if (!released || !firstDay || released <= firstDay) return null
    return count(released) || null
  }
}

/**
 * Settle the tallied holder counts: zero where it means "not captured", each entry's `since`/`pop`
 * when released mid-sample, and the title, Animus Mastery and Echo Warden counts.
 */
export function settleHolders(
  c: Tracked & Pick<SiteCatalog, 'title'>,
  tally: Tally,
  wikiVersion: Map<Base, string | null>,
  releasedOn: ReleasedOn,
) {
  const lists = trackedLists(c)
  const { title, bestiary } = c
  // Zero holders among tens of thousands of characters almost always means "not captured"
  // (store items the old scrapers skipped, entries newer or renamed vs. the wiki), not "nobody".
  for (const list of Object.values(lists)) {
    for (const e of list) if (e.holders === 0) e.holders = null
  }
  const bestiaryReleased: (string | null)[] = []
  for (const metric of METRICS) {
    const since = capturedSince(tally.populationByDay[metric])
    lists[metric].forEach((e, i) => {
      const released = releasedOn(wikiVersion.get(e))
      if (metric === 'bestiary') bestiaryReleased[i] = released
      const pop = since(released)
      if (pop) Object.assign(e, { since: released, pop })
    })
  }
  // Titles the same way, by the update their wiki row names; Animus Masteries by their creature's release.
  const titleSince = capturedSince(tally.title.byDay)
  title.forEach((t, i) => {
    const released = releasedOn(titlesWiki[i]!.implemented)
    const pop = titleSince(released)
    if (pop) Object.assign(t, { since: released, pop })
  })
  const animusSince = capturedSince(tally.animus.byDay)
  bestiary.forEach((e, i) => {
    const pop = animusSince(bestiaryReleased[i] ?? null)
    if (pop) e.animusPop = pop
  })
  const echoSince = capturedSince(tally.echo.byDay)
  bestiary.forEach((e, i) => {
    const pop = echoSince(bestiaryReleased[i] ?? null)
    if (pop) e.echoPop = pop
  })

  // Titles and animus come from auctions that kept every section, where the list is complete, so
  // zero there does mean nobody (unless no auction had the section at all).
  if (!tally.title.population) for (const t of title) t.holders = null
  if (tally.animus.population) bestiary.forEach((e, i) => (e.animus = tally.animus.count[i]!))
  if (tally.echo.population) bestiary.forEach((e, i) => (e.echo = tally.echo.count[i]!))
}

/**
 * What each recent update added: entries grouped under the named update (Winter Update 2026) that
 * their release falls in, patches after it included.
 */
export function updateDigest(
  c: Tracked & Pick<SiteCatalog, 'title'>,
  wikiVersion: Map<Base, string | null>,
  releasedOn: ReleasedOn,
): UpdateDigest[] {
  const lists = trackedLists(c)
  const named = updatesWiki.filter(
    (u): u is typeof u & { name: string } => Boolean(u.date) && !!(u as { name?: string }).name && !/^patch\b/i.test((u as { name: string }).name),
  )
  const updateOf = (day: string | null) => {
    if (!day) return null
    let hit: (typeof named)[number] | null = null
    for (const u of named) if (u.date <= day && (!hit || u.date > hit.date)) hit = u
    return hit
  }
  const digest = new Map<string, UpdateDigest>()
  const addTo = (day: string | null, metric: Metric | 'title', key: string) => {
    const u = updateOf(day)
    if (!u) return
    let d = digest.get(u.name)
    if (!d) digest.set(u.name, (d = { name: u.name, version: u.version, date: u.date, keys: {} }))
    ;(d.keys[metric] ??= []).push(key)
  }
  for (const metric of METRICS) for (const e of lists[metric]) addTo(releasedOn(wikiVersion.get(e)), metric, e.key)
  c.title.forEach((t, i) => addTo(releasedOn(titlesWiki[i]!.implemented), 'title', t.key))
  return [...digest.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, UPDATE_DIGEST_SIZE)
}
