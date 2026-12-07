/**
 * Tibia completion score: how complete each category is, averaged in two levels.
 *
 *   category = have ÷ everything available
 *   area     = mean of its counted categories
 *   score    = mean of the areas that have a counted category
 *
 * The four areas (see `AXIS_PARTS`) are the radar's axes: bestiary, bosses, feats (achievements,
 * titles, quest lines) and collection (outfits, mounts). Grouping first keeps each area at a
 * quarter of the score however its categories are split: the bestiary is one area whether Animus
 * Masteries count or not, and a quest that also gives achievements moves one area, not two.
 *
 * Each category is counted in the game's own unit where it has one (charm points, boss points,
 * achievement points) and in plain items otherwise (titles, quest lines, outfits and addons,
 * mounts, Animus Masteries). Players can leave categories out.
 *
 * GuildStats' "Tibia Completed" is a different formula (a points sum with achievement points × 10
 * and titles × 100); `guildstatsRatio` reproduces it for reference.
 *
 * Charm points come from finished bestiary entries plus, when counted, the one-time Echo Warden
 * bonus per creature (players can leave Echo Wardens out on their own). Point values follow
 * TibiaWiki (Cyclopedia → Bestiary difficulties, Bosstiary table, Echo Warden). The maxima are not
 * hard-coded: callers sum these per-entry values over the current catalog, so the score keeps up
 * with new creatures, bosses, achievements and titles.
 */

export type BestiaryDifficulty = 'Harmless' | 'Trivial' | 'Easy' | 'Medium' | 'Hard' | 'Challenging'
export type BossClass = 'Bane' | 'Archfoe' | 'Nemesis'

export const BESTIARY_DIFFICULTIES: BestiaryDifficulty[] = ['Harmless', 'Trivial', 'Easy', 'Medium', 'Hard', 'Challenging']
export const BOSS_CLASSES: BossClass[] = ['Bane', 'Archfoe', 'Nemesis']

/** Charm points for completing an ordinary creature's bestiary entry ("Very Rare" ones give double). */
export const CHARM_POINTS: Record<BestiaryDifficulty, number> = {
  Harmless: 1,
  Trivial: 5,
  Easy: 15,
  Medium: 25,
  Hard: 50,
  Challenging: 100,
}

/** One-time charm point bonus for the first Echo Warden of each creature. */
export const ECHO_WARDEN_POINTS: Record<BestiaryDifficulty, number> = {
  Harmless: 1,
  Trivial: 2,
  Easy: 5,
  Medium: 10,
  Hard: 15,
  Challenging: 30,
}

/** Kills to reach the first, second and final detail stage. */
export const BESTIARY_KILLS: Record<BestiaryDifficulty, [number, number, number]> = {
  Harmless: [5, 10, 25],
  Trivial: [10, 100, 250],
  Easy: [25, 250, 500],
  Medium: [50, 500, 1000],
  Hard: [100, 1000, 2500],
  Challenging: [200, 2000, 5000],
}
export const VERY_RARE_KILLS: [number, number, number] = [2, 3, 5]

/** Boss points held at each bosstiary step (0 killed, 1 Prowess, 2 Expertise, 3 Mastery). */
export const BOSS_STEP_POINTS: Record<BossClass, [number, number, number, number]> = {
  Bane: [0, 5, 20, 50],
  Archfoe: [0, 10, 40, 100],
  Nemesis: [0, 10, 40, 100],
}

/** Kills to reach Prowess, Expertise and Mastery. */
export const BOSS_KILLS: Record<BossClass, [number, number, number]> = {
  Bane: [25, 100, 300],
  Archfoe: [5, 20, 60],
  Nemesis: [1, 3, 5],
}

/** GuildStats' weights, only for `guildstatsRatio`. */
export const GUILDSTATS_ACHIEVEMENT_WEIGHT = 10
export const GUILDSTATS_TITLE_WEIGHT = 100

export function asDifficulty(s: string | null | undefined): BestiaryDifficulty | null {
  return BESTIARY_DIFFICULTIES.includes(s as BestiaryDifficulty) ? (s as BestiaryDifficulty) : null
}

export function asBossClass(s: string | null | undefined): BossClass | null {
  return BOSS_CLASSES.includes(s as BossClass) ? (s as BossClass) : null
}

/** Charm points a completed bestiary entry gives (0 when the difficulty is unknown). */
export function charmPointsFor(difficulty: string | null | undefined, veryRare = false): number {
  const d = asDifficulty(difficulty)
  return d ? CHARM_POINTS[d] * (veryRare ? 2 : 1) : 0
}

export function echoPointsFor(difficulty: string | null | undefined): number {
  const d = asDifficulty(difficulty)
  return d ? ECHO_WARDEN_POINTS[d] : 0
}

/** Boss points held at a bosstiary step (step clamped to 0..3; unknown class gives 0). */
export function bossPointsAt(bossClass: string | null | undefined, step: number): number {
  const c = asBossClass(bossClass)
  if (!c) return 0
  return BOSS_STEP_POINTS[c][Math.max(0, Math.min(3, Math.trunc(step)))]!
}

/**
 * Outfit items (the outfit and each addon count one) held at an addon mask (bit 1 first addon,
 * bit 2 second; null = not owned). `rule`: `none` the outfit has no addons, `one` only one addon
 * can be had. `everyone`: every character starts with the outfit, so only its addons count.
 */
export function outfitItems(addons: number | null | undefined, rule?: 'none' | 'one', everyone = false): number {
  if (addons == null) return 0
  const base = everyone ? 0 : 1
  if (rule === 'none') return base
  const bits = (addons & 1 ? 1 : 0) + (addons & 2 ? 1 : 0)
  return base + (rule === 'one' ? Math.min(1, bits) : bits)
}

export function outfitMaxItems(rule?: 'none' | 'one', everyone = false): number {
  return outfitItems(3, rule, everyone)
}

export function bossMaxPoints(bossClass: string | null | undefined): number {
  return bossPointsAt(bossClass, 3)
}

/** What a character has (or the most there is) per category, each in its own unit. */
export type CompletionParts = {
  /** Bestiary charm points, plus the Echo Warden bonus when it counts. */
  charm: number
  /** Boss points. */
  boss: number
  /** Achievement points. */
  achievements: number
  titles: number
  /** Finished quest lines. */
  quests: number
  /** Outfit items: see `outfitItems`. */
  outfits: number
  mounts: number
  /** Animus Masteries. */
  animus: number
}

export type PartKey = keyof CompletionParts

/** The categories, in display order (also the column order of the bazaar score sample). */
export const COMPLETION_PARTS: PartKey[] = ['charm', 'boss', 'achievements', 'titles', 'quests', 'outfits', 'mounts', 'animus']
/** The categories GuildStats' "Tibia Completed" covers. */
export const GUILDSTATS_PARTS: PartKey[] = ['charm', 'boss', 'achievements', 'titles']

/**
 * What a player can leave out of the score: the categories, plus Echo Wardens, which live inside
 * the charm points (leaving them out drops their bonus from both sides of the charm ratio).
 */
export type ScorePart = PartKey | 'echo'
export const SCORE_PARTS: ScorePart[] = [...COMPLETION_PARTS, 'echo']

/** The score's four areas (the radar's axes, clockwise from the top), each grouping categories. */
export type Axis = 'bestiary' | 'bosses' | 'feats' | 'collection'
export const AXES: Axis[] = ['bestiary', 'bosses', 'feats', 'collection']
export const AXIS_PARTS: Record<Axis, PartKey[]> = {
  bestiary: ['charm', 'animus'],
  bosses: ['boss'],
  feats: ['achievements', 'titles', 'quests'],
  collection: ['outfits', 'mounts'],
}

/** How complete one category is, in [0, 1] (0 when there is nothing to have). */
export function partRatio(have: CompletionParts, max: CompletionParts, k: PartKey): number {
  return max[k] > 0 ? Math.min(1, have[k] / max[k]) : 0
}

/**
 * Each category's share of the score when `parts` count: a quarter per area that has a counted
 * category, split evenly between its counted categories. Categories that don't count get 0.
 */
export function partWeights(parts: PartKey[] = COMPLETION_PARTS): Record<PartKey, number> {
  const out = Object.fromEntries(COMPLETION_PARTS.map((k) => [k, 0])) as Record<PartKey, number>
  const areas = AXES.map((a) => AXIS_PARTS[a].filter((k) => parts.includes(k))).filter((ks) => ks.length)
  for (const ks of areas) for (const k of ks) out[k] = 1 / areas.length / ks.length
  return out
}

/** The score from each category's share in [0, 1], weighted by `partWeights`. */
export function weightedScore(share: (k: PartKey) => number, parts: PartKey[] = COMPLETION_PARTS): number {
  const w = partWeights(parts)
  return COMPLETION_PARTS.reduce((n, k) => n + (w[k] ? w[k] * share(k) : 0), 0)
}

/**
 * The score in [0, 1] over the categories in `parts` (all by default), averaged per area then over
 * areas (see the top of this file). Categories with nothing available are skipped; 0 when none is
 * left.
 */
export function completionRatio(have: CompletionParts, max: CompletionParts, parts: PartKey[] = COMPLETION_PARTS): number {
  return weightedScore(
    (k) => partRatio(have, max, k),
    parts.filter((k) => max[k] > 0),
  )
}

/** GuildStats' "Tibia Completed": (charm + boss points + achievement points × 10 + titles × 100) ÷ max. */
export function guildstatsRatio(have: CompletionParts, max: CompletionParts): number {
  const sum = (p: CompletionParts) =>
    p.charm + p.boss + p.achievements * GUILDSTATS_ACHIEVEMENT_WEIGHT + p.titles * GUILDSTATS_TITLE_WEIGHT
  const m = sum(max)
  return m > 0 ? Math.min(1, sum(have) / m) : 0
}
