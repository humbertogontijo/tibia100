/**
 * One pass over every auction: who holds what (entry holder counts, monster steps, outfit addons),
 * how many auctions each metric could count (population, per listing day), the per-auction counts
 * behind the distributions and the score sample, holder bitsets, and each auction's snapshot.
 * Mutates the catalog entries' counts in place.
 */
import mountsWiki from '@tibia100/data/tibia-wiki/mounts'
import outfitsWiki from '@tibia100/data/tibia-wiki/outfits'
import { COMPLETION_PARTS, monsterEchoPoints, outfitComplete, type CompletionParts } from '@tibia100/shared/completion'
import type { ScoreRow } from '@tibia100/shared/scoreTable'
import {
  HOLDER_LISTS,
  METRICS,
  normalizeName,
  STEP_MAX,
  type AuctionRow,
  type BazaarSnapshot,
  type EntryBase as Base,
  type HolderList,
  type Metric,
  type SiteCatalog,
} from '@tibia100/shared/siteData'
import type { DerivedAuction } from '@tibia100/tibia-bazaar/store'
import { ECHO_WARDEN_RELEASE } from '../releases.ts'
import type { CatalogIndex, QuestProof, Tracked } from './catalog.ts'
import { encodeBits, stepString } from './encode.ts'
import { KNOWN_STORE_LOOKS, KNOWN_STORE_MOUNTS, MOUNT_ID_FIXES, OUTFIT_LOOK_FIXES } from './fixes.ts'
import { titleLookupKey } from './wikiText.ts'

/** Auctions per listing day (`derived.day`, see `derive.ts`). */
export type PerDay = Map<string, number>

/** The auction table and, per holder list and entry index, a bitset over its rows: "who had it". */
export type Holders = {
  rows: AuctionRow[]
  bits: Record<HolderList, Map<number, Uint8Array>>
  bitBytes: number
}

export type Tally = ReturnType<typeof tallyAuctions>

/**
 * Ids auctions use that match no wiki entry (tracked or store): new items, or the wiki has the id
 * wrong. Reported in the build output; see MOUNT_ID_FIXES / OUTFIT_LOOK_FIXES.
 */
function knownIds() {
  const looks = new Set<number>(KNOWN_STORE_LOOKS)
  for (const o of outfitsWiki) for (const id of [o.male_id, o.female_id]) if (id) looks.add(Number(id))
  for (const f of Object.values(OUTFIT_LOOK_FIXES)) looks.add(f.male).add(f.female)
  const mounts = new Set<string>([...KNOWN_STORE_MOUNTS, ...Object.values(MOUNT_ID_FIXES).flat()])
  for (const m of mountsWiki) for (const id of [m.mount_id, ...(m.mount_client_ids ?? [])]) if (id) mounts.add(String(id))
  return { looks, mounts }
}

/** A space-separated key list of `derived` as keys (none for an empty string). */
const keysOf = (s: string | null | undefined): string[] => (s ? s.split(' ') : [])

/**
 * A section's progress from `derived` (see `derive.ts`): the keys, and per key its step (NaN when
 * the page's value wasn't a whole number), mastery and echo flags. Null when the auction has none.
 */
type Progress = { keys: string[]; steps: string; mastery: string; echo: string | null }

const progressOf = (keys: string | null, steps: string | null, mastery: string | null, echo: string | null): Progress | null =>
  keys == null ? null : { keys: keysOf(keys), steps: steps ?? '', mastery: mastery ?? '', echo }

/** Step `i` of a progress list: its digit, or NaN for `-`. */
const stepAt = (p: Progress, i: number) => {
  const c = p.steps.charCodeAt(i) - 48
  return c >= 0 && c <= 9 ? c : Number.NaN
}

/** `auctions` oldest first (see `loadAuctions`); `idx` over the sorted catalog. */
export function tallyAuctions(
  facts: readonly DerivedAuction[],
  c: Tracked & Pick<SiteCatalog, 'title'>,
  idx: CatalogIndex,
  questProof: Map<string, QuestProof>,
) {
  const { achievement, bestiary, bosstiary, quest, outfit, mount, title } = c
  const known = knownIds()
  const unmatchedLooks = new Map<number, number>()
  const unmatchedMounts = new Map<string, number>()
  const unmatchedTitles = new Map<string, number>()

  const population = Object.fromEntries(METRICS.map((m) => [m, 0])) as Record<Metric, number>
  // The same, per auction start day.
  const populationByDay = Object.fromEntries(METRICS.map((m) => [m, new Map<string, number>()])) as Record<Metric, PerDay>
  let day = ''
  const counted = (metric: Metric) => {
    population[metric] += 1
    populationByDay[metric].set(day, (populationByDay[metric].get(day) ?? 0) + 1)
  }
  const counts = Object.fromEntries(METRICS.map((m) => [m, [] as number[]])) as Record<Metric, number[]>
  const pointCounts: number[] = []
  let titlePopulation = 0
  let animusPopulation = 0
  const titlePopulationByDay: PerDay = new Map()
  const animusPopulationByDay: PerDay = new Map()
  const animusCount = new Array<number>(bestiary.length).fill(0)
  let echoPopulation = 0
  const echoPopulationByDay: PerDay = new Map()
  const echoCount = new Array<number>(bestiary.length).fill(0)
  /** Earliest listing day of an auction with an Echo Warden killed: where the data starts to show. */
  let echoFirstKill: { day: string; auction: number } | null = null
  /** Per auction that kept every detail section, its counts (see `ScoreRow`, `scores.ts`). */
  const scoreRows: ScoreRow[] = []
  const worlds = new Set<string>()
  let minEnd: string | null = null
  let maxEnd: string | null = null
  const latestByName = new Map<string, BazaarSnapshot>()
  const byAuctionId = new Map<number, BazaarSnapshot>()

  // Auction table, newest first by auction id (ids follow listing order): the row of an auction is
  // its position in `auctions.parquet`, so the table and the id lookups are one sorted file.
  const total = facts.length
  const rowOf = new Map([...facts].sort((a, b) => b.auction_id - a.auction_id).map((f, r) => [f.auction_id, r]))
  const auctionRows: AuctionRow[] = new Array(total)
  const bitBytes = Math.ceil(total / 8)
  const holderBits = Object.fromEntries(HOLDER_LISTS.map((l) => [l, new Map<number, Uint8Array>()])) as Holders['bits']
  let row = 0
  const remember = (list: HolderList, i: number) => {
    const map = holderBits[list]
    let bits = map.get(i)
    if (!bits) map.set(i, (bits = new Uint8Array(bitBytes)))
    bits[row >> 3]! |= 1 << (row & 7)
  }

  const indicesOf = (keys: string[], map: Map<string, number>) => {
    const out = new Set<number>()
    for (const k of keys) {
      const i = map.get(k)
      if (i != null) out.add(i)
    }
    return out
  }

  for (const f of facts) {
    const d = f.derived
    if (f.world) worlds.add(f.world)
    const unknown = new Set(f.unknown_metrics ?? [])
    day = d.day
    const achievementIds = keysOf(d.achievement_ids)
    const questKeys = keysOf(d.quest_keys)
    const mountIds = keysOf(d.mount_ids)
    const progress = {
      bestiary: progressOf(d.bestiary_progress, d.bestiary_steps, d.bestiary_mastery, d.bestiary_echo),
      bosstiary: progressOf(d.bosstiary_progress, d.bosstiary_steps, null, null),
    }
    if (!minEnd || day < minEnd) minEnd = day
    if (!maxEnd || day > maxEnd) maxEnd = day
    row = rowOf.get(f.auction_id)!
    auctionRows[row] = [
      f.auction_id,
      f.character_name,
      f.level,
      d.vocation,
      f.world,
      day,
    ]

    if (!unknown.has('achievement') && !unknown.has('quest')) {
      const finished = new Set(questKeys)
      for (const a of new Set(achievementIds)) {
        const c = questProof.get(a)
        if (!c) continue
        c.holders += 1
        if (finished.has(c.quest)) c.finished += 1
      }
    }

    const sets = {
      achievement: indicesOf(achievementIds, idx.achievement),
      bestiary: indicesOf(keysOf(d.bestiary_keys), idx.bestiary),
      bosstiary: indicesOf(keysOf(d.bosstiary_keys), idx.bosstiary),
      quest: indicesOf(questKeys, idx.quest),
      mount: indicesOf(mountIds, idx.mountById),
    }
    const outfitAddons = new Map<number, number>()
    for (const id of mountIds) if (!known.mounts.has(id)) unmatchedMounts.set(id, (unmatchedMounts.get(id) ?? 0) + 1)
    for (const slug of keysOf(d.outfit_slugs)) {
      const [look, addons] = slug.split(':').map(Number)
      if (!known.looks.has(look!)) unmatchedLooks.set(look!, (unmatchedLooks.get(look!) ?? 0) + 1)
      const i = idx.outfitByLook.get(look!)
      if (i == null) continue
      outfitAddons.set(i, (outfitAddons.get(i) ?? 0) | (addons! & 3))
    }

    const lists: [Metric, Base[], Set<number>][] = [
      ['achievement', achievement, sets.achievement],
      ['quest', quest, sets.quest],
      ['mount', mount, sets.mount],
    ]
    // Bestiary / bosstiary: only auctions that recorded each monster's step count, and a monster
    // counts once complete. Index → step, or null when the auction has no steps.
    const steps = { bestiary: null as Map<number, number> | null, bosstiary: null as Map<number, number> | null }
    for (const [metric, list, byKey] of [
      ['bestiary', bestiary, idx.bestiary],
      ['bosstiary', bosstiary, idx.bosstiary],
    ] as const) {
      const recorded = progress[metric]
      if (unknown.has(metric) || !recorded) continue
      const byIndex = new Map<number, number>()
      for (let k = 0; k < recorded.keys.length; k++) {
        const i = byKey.get(recorded.keys[k]!)
        const step = stepAt(recorded, k)
        if (i == null || !Number.isInteger(step)) continue
        byIndex.set(i, Math.max(0, Math.min(STEP_MAX[metric], step)))
      }
      steps[metric] = byIndex
      counted(metric)
      let complete = 0
      for (const [i, step] of byIndex) {
        const e = list[i]!
        e.steps[step]! += 1
        if (step === STEP_MAX[metric]) {
          complete++
          e.holders! += 1
          remember(metric, i)
        }
      }
      counts[metric].push(complete)
    }
    // Titles and Animus Masteries: only auctions that kept the detail sections list them.
    let titleSet: Set<number> | null = null
    if (d.titles) {
      titleSet = new Set()
      titlePopulation += 1
      titlePopulationByDay.set(day, (titlePopulationByDay.get(day) ?? 0) + 1)
      for (const name of d.titles) {
        const i = idx.titleByName.get(titleLookupKey(name))
        if (i == null) unmatchedTitles.set(name, (unmatchedTitles.get(name) ?? 0) + 1)
        else titleSet.add(i)
      }
      for (const i of titleSet) {
        title[i]!.holders! += 1
        remember('title', i)
      }
    }
    let animusSet: Set<number> | null = null
    if (progress.bestiary && !unknown.has('bestiary')) {
      animusSet = new Set()
      animusPopulation += 1
      animusPopulationByDay.set(day, (animusPopulationByDay.get(day) ?? 0) + 1)
      const { keys, mastery } = progress.bestiary
      for (let k = 0; k < keys.length; k++) {
        const i = idx.bestiary.get(keys[k]!)
        if (i != null && mastery[k] === '1') animusSet.add(i)
      }
      for (const i of animusSet) {
        animusCount[i]! += 1
        remember('animus', i)
      }
    }
    // Echo Wardens: the page's fourth bestiary column, when it has one.
    let echoSet: Set<number> | null = null
    const echo = progress.bestiary && !unknown.has('bestiary') ? progress.bestiary.echo : null
    if (echo !== null && progress.bestiary!.keys.length) {
      echoSet = new Set()
      const { keys } = progress.bestiary!
      for (let k = 0; k < keys.length; k++) {
        const i = idx.bestiary.get(keys[k]!)
        if (i != null && echo[k] === '1') echoSet.add(i)
      }
      if (echoSet.size && (!echoFirstKill || day < echoFirstKill.day)) echoFirstKill = { day, auction: f.auction_id }
      if (day >= ECHO_WARDEN_RELEASE) {
        echoPopulation += 1
        echoPopulationByDay.set(day, (echoPopulationByDay.get(day) ?? 0) + 1)
        for (const i of echoSet) {
          echoCount[i]! += 1
          remember('echo', i)
        }
      }
    }

    if (!unknown.has('achievement')) {
      let pts = 0
      for (const i of sets.achievement) pts += achievement[i]!.points ?? 0
      pointCounts.push(pts)
      if (steps.bestiary && steps.bosstiary && titleSet && animusSet && !unknown.has('quest') && !unknown.has('outfit') && !unknown.has('mount')) {
        // Counts, as the score counts them (see `CompletionParts`).
        const p: CompletionParts = {
          achievements: sets.achievement.size,
          charm: 0,
          boss: 0,
          animus: animusSet.size,
          echo: 0,
          outfits: 0,
          mounts: sets.mount.size,
          quests: sets.quest.size,
          titles: titleSet.size,
        }
        for (const step of steps.bestiary.values()) if (step === STEP_MAX.bestiary) p.charm++
        for (const step of steps.bosstiary.values()) if (step === STEP_MAX.bosstiary) p.boss++
        outfit.forEach((o, i) => {
          if (outfitComplete(outfitAddons.get(i) ?? null, o.addonRule, o.default)) p.outfits++
        })
        // Echo Wardens only where the page has the column (auctions are still being refilled with it).
        if (echoSet) for (const i of echoSet) if (monsterEchoPoints(bestiary[i]!) > 0) p.echo++
        scoreRows.push(COMPLETION_PARTS.map((k) => (k === 'echo' && !echoSet ? null : p[k])))
      }
    }
    for (const [metric, list, set] of lists) {
      if (unknown.has(metric)) continue
      counted(metric)
      counts[metric].push(set.size)
      for (const i of set) {
        list[i]!.holders! += 1
        remember(metric, i)
      }
    }
    if (!unknown.has('outfit')) {
      counted('outfit')
      counts.outfit.push(outfitAddons.size)
      for (const [i, addons] of outfitAddons) {
        const o = outfit[i]!
        o.holders! += 1
        remember('outfit', i)
        if (addons & 1) o.addons[0] += 1
        if (addons & 2) o.addons[1] += 1
        if (addons === 3) o.addons[2] += 1
      }
    }

    let o = ''
    for (let i = 0; i < outfit.length; i++) {
      const a = outfitAddons.get(i)
      o += a == null ? '.' : String(a)
    }
    o = o.replace(/\.+$/, '')
    const snap: BazaarSnapshot = {
      i: f.auction_id,
      n: f.character_name,
      w: f.world,
      v: d.vocation,
      l: f.level,
      s: d.sex === 'female' ? 'f' : 'm',
      d: day,
      a: encodeBits(sets.achievement, achievement.length),
      b: encodeBits(sets.bestiary, bestiary.length),
      x: encodeBits(sets.bosstiary, bosstiary.length),
      bs: stepString(steps.bestiary, bestiary.length),
      xs: stepString(steps.bosstiary, bosstiary.length),
      t: titleSet ? encodeBits(titleSet, title.length) : undefined,
      am: animusSet ? encodeBits(animusSet, bestiary.length) : undefined,
      ew: echoSet ? encodeBits(echoSet, bestiary.length) : undefined,
      q: encodeBits(sets.quest, quest.length),
      m: encodeBits(sets.mount, mount.length),
      o: o || undefined,
      u: unknown.size ? ([...unknown].filter((m) => METRICS.includes(m as Metric)) as Metric[]) : undefined,
    }
    byAuctionId.set(f.auction_id, snap)
    const nameKey = normalizeName(f.character_name)
    const prev = latestByName.get(nameKey)
    if (!prev || prev.d < day) latestByName.set(nameKey, snap)
  }

  return {
    total,
    window: { from: minEnd as string | null, to: maxEnd as string | null },
    worlds,
    population,
    populationByDay,
    counts,
    pointCounts,
    scoreRows,
    title: { population: titlePopulation, byDay: titlePopulationByDay },
    animus: { population: animusPopulation, byDay: animusPopulationByDay, count: animusCount },
    echo: { population: echoPopulation, byDay: echoPopulationByDay, count: echoCount, firstKill: echoFirstKill as { day: string; auction: number } | null },
    unmatched: { looks: unmatchedLooks, mounts: unmatchedMounts, titles: unmatchedTitles },
    latestByName,
    byAuctionId,
    holders: { rows: auctionRows, bits: holderBits, bitBytes } satisfies Holders,
  }
}
