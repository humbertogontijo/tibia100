/**
 * The character's road to 100%: the completion score (rules in `@tibia100/shared/completion`)
 * worked out from what the character has (the planner is `planner.ts`, title proofs `titles.ts`).
 *
 * The score counts finished entries in nine categories, the way Tibia Draptor does, and averages
 * them with equal weight; the headline uses Draptor's rounding so both sites agree. The game's
 * points (charm, boss, achievement) are shown next to the counts. Maxima are counted over the
 * catalog, so they follow game updates. Players can leave categories out (`ScorePart`); the score
 * and the bazaar percentile then cover only the rest. A second score covers only what a free
 * account can get.
 */
import {
  AXES,
  AXIS_PARTS,
  COMPLETION_PARTS,
  SAMPLE_PARTS,
  bossMaxPoints,
  bossPointsAt,
  completionPercent,
  completionRatio,
  creatureCharmPoints,
  creatureEchoPoints,
  guildstatsRatio,
  partRatio,
  SCORE_PARTS,
  type Axis,
  type CompletionParts,
  type PartKey,
  type ScorePart,
} from '@tibia100/shared/completion'
import { STEP_MAX, type Catalog } from '../data/catalog'
import type { Character } from '../data/characters'
import { fmt, labels } from '../i18n'
import { countBeyondOneSide, outfitExclusions, pointsBeyondOneSide, resetOnlyCount, resetOnlyPoints, sideOutfits } from './questChoices'
import { bestiaryDone, bossStep, hasEcho, outfitDone } from './progress'
import { ownedTitles } from './titles'

export type { Axis, CompletionParts, PartKey, ScorePart }
export { AXES, AXIS_PARTS, COMPLETION_PARTS, SCORE_PARTS }

export const PART_LABEL: Record<PartKey, string> = labels({
  achievements: 'part.achievements',
  charm: 'part.charm',
  boss: 'part.boss',
  animus: 'part.animus',
  echo: 'part.echo',
  outfits: 'part.outfits',
  mounts: 'part.mounts',
  quests: 'part.quests',
  titles: 'part.titles',
})

/** What each category counts. */
export const PART_UNIT: Record<PartKey, string> = labels({
  achievements: 'partUnit.achievements',
  charm: 'partUnit.charm',
  boss: 'partUnit.boss',
  animus: 'partUnit.animus',
  echo: 'partUnit.echo',
  outfits: 'partUnit.outfits',
  mounts: 'partUnit.mounts',
  quests: 'partUnit.quests',
  titles: 'partUnit.titles',
})

/** How each category is counted, for explanations. */
export const PART_RULE: Record<PartKey, string> = labels({
  achievements: 'partRule.achievements',
  charm: 'partRule.charm',
  boss: 'partRule.boss',
  animus: 'partRule.animus',
  echo: 'partRule.echo',
  outfits: 'partRule.outfits',
  mounts: 'partRule.mounts',
  quests: 'partRule.quests',
  titles: 'partRule.titles',
})

/** Display order: by area, so Echo Wardens and Animus Masteries sit next to the bestiary. */
export const PARTS: PartKey[] = AXES.flatMap((a) => AXIS_PARTS[a])

/**
 * The category tabs. Echo Wardens and Animus Masteries live in the bestiary one, whose list shows
 * all three.
 */
export const TABS: PartKey[] = PARTS.filter((k) => k !== 'animus' && k !== 'echo')

/** The tab a category's list is in. */
export const tabOf = (k: PartKey): PartKey => (k === 'animus' || k === 'echo' ? 'charm' : k)

/** The score area a category belongs to. */
export function axisOf(k: PartKey): Axis {
  return AXES.find((a) => AXIS_PARTS[a].includes(k))!
}

/** The score card's areas group the categories (every category weighs the same). */
export const AXIS_LABEL: Record<Axis, string> = labels({
  bestiary: 'axis.bestiary',
  bosses: 'axis.bosses',
  feats: 'axis.feats',
  collection: 'axis.collection',
})

const maxCache = new Map<string, WeakMap<Catalog, CompletionParts>>()
const echoCache = new WeakMap<Catalog, number>()

/** Every Echo Warden bonus there is. */
export function maxEchoPoints(catalog: Catalog): number {
  let n = echoCache.get(catalog)
  if (n == null) {
    n = catalog.bestiary.reduce((s, b) => s + creatureEchoPoints(b), 0)
    echoCache.set(catalog, n)
  }
  return n
}

/**
 * Everything there is in each category, counted as the score counts it. Quests where the player
 * picks a side (see `questChoices`) count one side unless `resets`: the others need a paid quest
 * reset. `free`: only what a free account can get; titles have no such flag, so none counts.
 */
export function maxParts(catalog: Catalog, resets = false, free = false): CompletionParts {
  const id = `${resets}:${free}`
  let byCatalog = maxCache.get(id)
  if (!byCatalog) maxCache.set(id, (byCatalog = new WeakMap()))
  let max = byCatalog.get(catalog)
  if (max) return max
  const n = <T extends { free?: true }>(list: T[], ok: (e: T) => boolean = () => true) =>
    list.filter((e) => ok(e) && (!free || e.free)).length
  max = {
    achievements: n(catalog.achievement) - (resets ? 0 : resetOnlyCount(catalog, free)),
    charm: n(catalog.bestiary),
    boss: n(catalog.bosstiary),
    animus: n(catalog.bestiary),
    echo: n(catalog.bestiary, hasEcho),
    outfits: n(catalog.outfit),
    mounts: n(catalog.mount),
    quests: n(catalog.quest),
    titles: free ? 0 : catalog.title.length,
  }
  byCatalog.set(catalog, max)
  return max
}

/** A category's points (charm, boss or achievement points), shown next to its count. */
export type Points = { have: number; max: number }

export type Completion = {
  /** Finished entries per category (see `CompletionParts`). */
  have: CompletionParts
  max: CompletionParts
  /** Categories the player counts. */
  parts: PartKey[]
  /** Same as `parts` (kept for callers that read it). */
  scoreParts: ScorePart[]
  /** Whether achievements behind a quest reset count (see `maxParts`). */
  resets: boolean
  /** 0..1: the score as shown, Tibia Draptor's rounding (whole percent / 100). See `completionPercent`. */
  ratio: number
  /** 0..1: the score unrounded, for ordering. */
  exact: number
  /** The same over what a free account can get (titles left out: nothing says which are free). */
  free: { have: CompletionParts; max: CompletionParts; ratio: number; exact: number }
  /** 0..1: GuildStats' "Tibia Completed" formula, for reference (whatever `parts` is). */
  guildstats: number
  /** The game's points beside the counts: bestiary entries' and Echo Wardens' charm points, boss
   * points, achievement points. */
  points: { charm: Points; echo: Points; boss: Points; achievements: Points }
  counts: {
    bestiary: number
    bestiaryTotal: number
    echo: number
    /** Creatures that have an Echo Warden. */
    echoTotal: number
    /** Bosses killed at least once (any step). */
    bosses: number
    bossesMastered: number
    bossTotal: number
    achievements: number
    achievementPoints: number
    achievementPointsTotal: number
    titles: number
    titlesTotal: number
    /** Titles known by name (ticked or proven by the data, see `ownedTitles`), as opposed to
     * `titles` (how many count, which can come from the tibia.com total). */
    titlesOwned: number
    /** Of `titlesOwned`, the ones the data proves without a tick. */
    titlesFromData: number
    quests: number
    questsTotal: number
    /** Outfits owned (any addons). */
    outfits: number
    outfitsComplete: number
    outfitsTotal: number
    mounts: number
    mountsTotal: number
    animus: number
  }
  /** Which totals came from the tibia.com profile rather than the lists. */
  fromProfile: { achievements: boolean; titles: boolean }
  /** Echo Warden bonus the character has. */
  echoPoints: number
  /** Every Echo Warden bonus there is. */
  echoPointsMax: number
  /** Charm points from completed bestiary entries. */
  entryPoints: number
  /** Every charm point bestiary entries give, Echo Wardens left out. */
  entryPointsMax: number
  /** Every charm point earned, Echo Wardens included (titles go by this). */
  charmPoints: number
  /** Share of bazaar characters (0..100) with a lower score over the same categories, Echo Wardens
   * left out on both sides (auctions don't show them). Null without data. */
  percentile: number | null
}

/** A tibia.com profile this recent is trusted over the summed list (it refreshes every 6 h). */
export const PROFILE_TRUST_MS = 24 * 3600_000

/**
 * Outfits the player marked out of reach (`unobtainable`) that the character hasn't completed:
 * they leave the outfit count's maximum. `free`: only free-account outfits. Outfits on one side of a
 * quest choice are left to `outfitExclusions`, which already takes the other sides out.
 */
export function outOfReach(catalog: Catalog, c: Character, free = false): number {
  let n = 0
  const sides = sideOutfits(catalog)
  for (const key of new Set(c.unobtainable ?? [])) {
    if (sides.has(key)) continue
    const o = catalog.index.outfit.get(key)
    if (o && (!free || o.free) && !outfitDone(o, c.outfit[key])) n++
  }
  return n
}

/** What the character has finished in each category; `free`: only what a free account can get. */
function haveParts(catalog: Catalog, c: Character, titles: number, free: boolean): CompletionParts {
  const ok = (e: { free?: true } | undefined) => e != null && (!free || e.free === true)
  const count = (keys: Iterable<string>, has: (k: string) => boolean) => {
    let n = 0
    for (const k of new Set(keys)) if (has(k)) n++
    return n
  }
  const best = catalog.index.bestiary
  return {
    achievements: count(c.achievement, (k) => ok(catalog.index.achievement.get(k))),
    charm: count(c.bestiary, (k) => ok(best.get(k)) && bestiaryDone(c, k)),
    boss: count(c.bosstiary, (k) => ok(catalog.index.bosstiary.get(k)) && bossStep(c, k) === STEP_MAX.bosstiary),
    animus: count(c.animus ?? [], (k) => ok(best.get(k))),
    echo: count(c.echo ?? [], (k) => ok(best.get(k)) && hasEcho(best.get(k)!)),
    outfits: catalog.outfit.filter((o) => ok(o) && outfitDone(o, c.outfit[o.key])).length,
    mounts: count(c.mount, (k) => ok(catalog.index.mount.get(k))),
    quests: count(c.quest, (k) => ok(catalog.index.quest.get(k))),
    titles: free ? 0 : titles,
  }
}

/** The headline as a ratio: Draptor's whole percent, over 100. */
const shown = (have: CompletionParts, max: CompletionParts, parts: PartKey[]) => completionPercent(have, max, parts) / 100

export function completionOf(
  catalog: Catalog,
  c: Character,
  parts: ScorePart[] = SCORE_PARTS,
  resets = false,
  now = Date.now(),
): Completion {
  const counted = COMPLETION_PARTS.filter((k) => (parts.length ? parts : SCORE_PARTS).includes(k))
  const maxFor = (free: boolean): CompletionParts => {
    const base = maxParts(catalog, resets, free)
    return {
      ...base,
      // A character holding more than one side of a choice raises their own maximum.
      achievements: base.achievements + (resets ? 0 : countBeyondOneSide(catalog, c.achievement, free)),
      // Outfits that exclude each other (Nightmare or Brotherhood) count once, resets or not.
      outfits: base.outfits - outOfReach(catalog, c, free) - outfitExclusions(catalog, c, free).reduce,
    }
  }
  const max = maxFor(false)
  const freeMax = maxFor(true)

  // The game's points, shown next to the counts.
  let entryPoints = 0
  for (const key of new Set(c.bestiary)) {
    const e = catalog.index.bestiary.get(key)
    if (e && bestiaryDone(c, key)) entryPoints += creatureCharmPoints(e)
  }
  let echoPoints = 0
  let echo = 0
  for (const key of new Set(c.echo ?? [])) {
    const e = catalog.index.bestiary.get(key)
    if (!e || !hasEcho(e)) continue
    echoPoints += creatureEchoPoints(e)
    echo++
  }
  let bossPoints = 0
  let bosses = 0
  for (const key of new Set(c.bosstiary)) {
    const e = catalog.index.bosstiary.get(key)
    if (!e) continue
    bossPoints += bossPointsAt(e.class, bossStep(c, key) ?? 0)
    bosses++
  }
  let listedPoints = 0
  for (const key of new Set(c.achievement)) listedPoints += catalog.index.achievement.get(key)?.points ?? 0
  const titlesOwned = ownedTitles(catalog, c, entryPoints + echoPoints)
  const titlesFromData = [...titlesOwned].filter((k) => !(c.title ?? []).includes(k)).length
  // Tibia.com's total is this character's own number. The list can run past it: tibia.com's
  // achievements page covers the whole account, and points can stop counting (after a quest reset)
  // while the achievement stays listed. So a recent profile wins outright; only an old one (a shared
  // character, a failed refresh) loses to a list that has grown since.
  const profilePoints = c.profile?.achievementPoints ?? null
  const profileTitles = c.profile?.titles ?? null
  const profileFresh = c.profile != null && now - (Date.parse(c.profile.checkedAt) || 0) <= PROFILE_TRUST_MS
  const useProfilePoints = profilePoints != null && profilePoints > 0 && (profileFresh || profilePoints >= listedPoints)
  const achievementPoints = useProfilePoints ? profilePoints : listedPoints
  const titles = Math.min(catalog.title.length, Math.max(titlesOwned.size, profileTitles ?? 0))

  const have = haveParts(catalog, c, titles, false)
  const freeHave = haveParts(catalog, c, titles, true)
  const maxPoints = pointMaxima(catalog)
  const achievementPointsMax = maxPoints.achievements - (resets ? 0 : resetOnlyPoints(catalog)) + (resets ? 0 : pointsBeyondOneSide(catalog, c.achievement))
  return {
    have,
    max,
    parts: counted,
    scoreParts: counted,
    resets,
    ratio: shown(have, max, counted),
    exact: completionRatio(have, max, counted),
    free: {
      have: freeHave,
      max: freeMax,
      ratio: shown(freeHave, freeMax, counted),
      exact: completionRatio(freeHave, freeMax, counted),
    },
    // GuildStats counts every charm point, Echo Wardens included, whatever the player counts.
    guildstats: guildstatsRatio(
      { charm: entryPoints + echoPoints, boss: bossPoints, achievements: achievementPoints, titles },
      { charm: maxPoints.charm + maxPoints.echo, boss: maxPoints.boss, achievements: maxPoints.achievements, titles: catalog.title.length },
    ),
    points: {
      charm: { have: entryPoints, max: maxPoints.charm },
      echo: { have: echoPoints, max: maxPoints.echo },
      boss: { have: bossPoints, max: maxPoints.boss },
      achievements: { have: achievementPoints, max: achievementPointsMax },
    },
    counts: {
      bestiary: have.charm,
      bestiaryTotal: max.charm,
      echo,
      echoTotal: max.echo,
      bosses,
      bossesMastered: have.boss,
      bossTotal: max.boss,
      achievements: have.achievements,
      achievementPoints,
      achievementPointsTotal: achievementPointsMax,
      titles,
      titlesTotal: catalog.title.length,
      titlesOwned: titlesOwned.size,
      titlesFromData,
      quests: have.quests,
      questsTotal: max.quests,
      outfits: Object.keys(c.outfit).filter((k) => catalog.index.outfit.has(k)).length,
      outfitsComplete: have.outfits,
      outfitsTotal: catalog.outfit.length,
      mounts: have.mounts,
      mountsTotal: max.mounts,
      animus: have.animus,
    },
    fromProfile: {
      achievements: useProfilePoints,
      titles: profileTitles != null && profileTitles >= titlesOwned.size && profileTitles > 0,
    },
    echoPoints,
    echoPointsMax: maxPoints.echo,
    entryPoints,
    entryPointsMax: maxPoints.charm,
    charmPoints: entryPoints + echoPoints,
    percentile: scorePercentile(catalog, have, counted, resets),
  }
}

const pointCache = new WeakMap<Catalog, { charm: number; echo: number; boss: number; achievements: number }>()

/** Every point there is: bestiary entries' and Echo Wardens' charm points, boss points, achievement
 * points (every side of every quest choice). */
export function pointMaxima(catalog: Catalog): { charm: number; echo: number; boss: number; achievements: number } {
  let p = pointCache.get(catalog)
  if (p) return p
  p = { charm: 0, echo: maxEchoPoints(catalog), boss: 0, achievements: 0 }
  for (const b of catalog.bestiary) p.charm += creatureCharmPoints(b)
  for (const b of catalog.bosstiary) p.boss += bossMaxPoints(b.class)
  for (const a of catalog.achievement) p.achievements += a.points ?? 0
  pointCache.set(catalog, p)
  return p
}

/**
 * Where the character's score falls among bazaar characters' over `parts`. Echo Wardens are left
 * out on both sides (auctions don't show them).
 */
function scorePercentile(catalog: Catalog, have: CompletionParts, parts: PartKey[], resets: boolean): number | null {
  const sample = catalog.countSample
  const ks = parts.filter((k) => k !== 'echo')
  if (!sample?.length || !ks.length) return null
  const max = maxParts(catalog, resets)
  const score = completionRatio(have, max, ks)
  if (score <= 0) return null
  let below = 0
  for (const row of sample) {
    const p = { ...have, echo: 0 }
    SAMPLE_PARTS.forEach((k, i) => (p[k] = row[i] ?? 0))
    if (completionRatio(p, max, ks) < score) below++
  }
  return Math.round((100 * below) / sample.length)
}

/** How complete one category is (0..1). */
export function partShare(c: Completion, k: PartKey): number {
  return partRatio(c.have, c.max, k)
}

/** A score area: the average of its categories the player counts; null when none do. */
export function axisShare(c: Completion, a: Axis): number | null {
  const ks = AXIS_PARTS[a].filter((k) => c.parts.includes(k))
  return ks.length ? completionRatio(c.have, c.max, ks) : null
}

/**
 * A tab's share (0..1): the category's, or for the bestiary tab the bestiary area's (entries, Echo
 * Wardens and Animus Masteries averaged over what counts, all three when none does).
 */
export function tileShare(c: Completion, k: PartKey): number {
  if (k !== 'charm') return partShare(c, k)
  return axisShare(c, 'bestiary') ?? completionRatio(c.have, c.max, AXIS_PARTS.bestiary)
}

/** Whether a tab counts towards the score (the bestiary one: any of its parts). */
export function tileCounted(c: Completion, k: PartKey): boolean {
  return k === 'charm' ? AXIS_PARTS.bestiary.some((p) => c.parts.includes(p)) : c.parts.includes(k)
}

/** "47%": the score as shown (Draptor's whole percent; see `completionPercent`). */
export function formatCompletion(ratio: number): string {
  return `${fmt(Math.round(ratio * 100))}%`
}

/** "47.3%": a category's share, one decimal, never rounding up to 100 before it's done. */
export function formatShare(ratio: number): string {
  const pct = Math.floor(ratio * 1000) / 10
  return `${fmt(pct, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`
}
