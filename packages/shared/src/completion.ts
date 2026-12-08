/**
 * Tibia completion score, counted the way Tibia Draptor counts it: nine categories (achievements,
 * bestiary, bosstiary, Animus Masteries, Echo Wardens, outfits, mounts, quest lines, titles), each
 * as finished entries ÷ everything available, averaged with equal weight. Partial progress (a boss
 * at Expertise, an outfit missing an addon) counts for nothing until it's done. Players can leave
 * categories out.
 *
 *   category = finished ÷ everything available
 *   score    = mean of the counted categories (`completionRatio`); shown rounded per category and
 *              again overall, as Draptor does (`completionPercent`)
 *
 * The game's points (charm, boss and achievement points) are shown next to the counts but don't
 * make the score. GuildStats' "Tibia Completed" is a points formula (achievement points × 10 and
 * titles × 100); `guildstatsRatio` reproduces it for reference.
 *
 * Point values follow TibiaWiki (Cyclopedia → Bestiary difficulties, Bosstiary table, Echo Warden).
 * The maxima are not hard-coded: callers count over the current catalog, so the score keeps up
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

/** Charm points the game gives where the difficulty rule doesn't hold, by catalog key. */
export const CHARM_POINT_CORRECTIONS: Record<string, number> = {
  // Harmless and Very Rare would make 2; the Cyclopedia gives 5.
  berrypest: 5,
}

/** A bestiary entry as the per-creature point rules need it. `noEcho`: can't spawn as an Echo Warden. */
export type CharmCreature = { key: string; difficulty?: string | null; rare?: boolean; noEcho?: boolean }

/** Charm points for completing this creature's bestiary entry. */
export function creatureCharmPoints(e: CharmCreature): number {
  return CHARM_POINT_CORRECTIONS[e.key] ?? charmPointsFor(e.difficulty, e.rare)
}

/** Charm points for this creature's Echo Warden: none for creatures that can't be one (Rare and Very Rare). */
export function creatureEchoPoints(e: CharmCreature): number {
  return e.noEcho ? 0 : echoPointsFor(e.difficulty)
}

/** Only Common and Uncommon creatures spawn as Echo Wardens. */
export function canBeEchoWarden(occurrence: string | null | undefined): boolean {
  return occurrence !== 'Rare' && occurrence !== 'Very Rare'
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

/** Whether an outfit is complete at an addon mask: owned (or everyone's) with every addon there is. */
export function outfitComplete(addons: number | null | undefined, rule?: 'none' | 'one', everyone = false): boolean {
  if (addons == null && !everyone) return false
  return outfitItems(addons ?? 0, rule, everyone) === outfitMaxItems(rule, everyone)
}

export function bossMaxPoints(bossClass: string | null | undefined): number {
  return bossPointsAt(bossClass, 3)
}

/**
 * What a character has (or the most there is) per category, counted in entries the way Tibia
 * Draptor counts them: only finished ones. `charm` is the bestiary (completed entries) and `boss`
 * the bosstiary (bosses at Mastery); the keys predate the switch to counts and live on in saved
 * preferences and links.
 */
export type CompletionParts = {
  achievements: number
  /** Bestiary entries completed. */
  charm: number
  /** Bosses at Mastery. */
  boss: number
  /** Animus Masteries unlocked. */
  animus: number
  /** Echo Wardens defeated (creatures that can spawn one). */
  echo: number
  /** Outfits complete (every addon there is; see `outfitItems`). */
  outfits: number
  mounts: number
  /** Finished quest lines. */
  quests: number
  titles: number
}

export type PartKey = keyof CompletionParts

/** The nine categories, in Tibia Draptor's order (also the column order of the bazaar score sample). */
export const COMPLETION_PARTS: PartKey[] = ['achievements', 'charm', 'boss', 'animus', 'echo', 'outfits', 'mounts', 'quests', 'titles']

/** What a player can leave out of the score: any category. */
export type ScorePart = PartKey
export const SCORE_PARTS: ScorePart[] = COMPLETION_PARTS

/** The bazaar score sample leaves Echo Wardens out: stored auctions are still being refilled with them
 * (fact schema 4), and a sample needs every auction in it to have the column. */
export const SAMPLE_PARTS: PartKey[] = COMPLETION_PARTS.filter((k) => k !== 'echo')

/**
 * Display groups (the score card's areas), clockwise from the top. They only arrange the
 * categories; every category weighs the same in the score.
 */
export type Axis = 'bestiary' | 'bosses' | 'feats' | 'collection'
export const AXES: Axis[] = ['bestiary', 'bosses', 'feats', 'collection']
export const AXIS_PARTS: Record<Axis, PartKey[]> = {
  bestiary: ['charm', 'echo', 'animus'],
  bosses: ['boss'],
  feats: ['achievements', 'titles', 'quests'],
  collection: ['outfits', 'mounts'],
}

/** How complete one category is, in [0, 1] (0 when there is nothing to have). */
export function partRatio(have: CompletionParts, max: CompletionParts, k: PartKey): number {
  return max[k] > 0 ? Math.min(1, have[k] / max[k]) : 0
}

/** Each category's share of the score when `parts` count: the same for every counted one. */
export function partWeights(parts: PartKey[] = COMPLETION_PARTS): Record<PartKey, number> {
  const on = COMPLETION_PARTS.filter((k) => parts.includes(k))
  return Object.fromEntries(COMPLETION_PARTS.map((k) => [k, on.includes(k) ? 1 / on.length : 0])) as Record<PartKey, number>
}

/** The score from each category's share in [0, 1]: their plain average over `parts`. */
export function weightedScore(share: (k: PartKey) => number, parts: PartKey[] = COMPLETION_PARTS): number {
  const w = partWeights(parts)
  return COMPLETION_PARTS.reduce((n, k) => n + (w[k] ? w[k] * share(k) : 0), 0)
}

/** The counted categories that have something to have. */
const live = (max: CompletionParts, parts: PartKey[]) => parts.filter((k) => max[k] > 0)

/**
 * The score in [0, 1]: the plain average of each category's share over `parts` (all by default).
 * Categories with nothing available are skipped; 0 when none is left. Unrounded: for ordering and
 * comparing. The number shown is `completionPercent`.
 */
export function completionRatio(have: CompletionParts, max: CompletionParts, parts: PartKey[] = COMPLETION_PARTS): number {
  return weightedScore((k) => partRatio(have, max, k), live(max, parts))
}

/**
 * The score as Tibia Draptor shows it: each category rounded to a whole percent, those averaged
 * and rounded again. Shown as the headline so both sites give the same number.
 */
export function completionPercent(have: CompletionParts, max: CompletionParts, parts: PartKey[] = COMPLETION_PARTS): number {
  const ks = live(max, parts)
  if (!ks.length) return 0
  return Math.round(ks.reduce((n, k) => n + Math.round(100 * partRatio(have, max, k)), 0) / ks.length)
}

/** The point totals GuildStats' formula adds up. */
export type GuildstatsPoints = { charm: number; boss: number; achievements: number; titles: number }

/** GuildStats' "Tibia Completed": (charm + boss points + achievement points × 10 + titles × 100) ÷ max. */
export function guildstatsRatio(have: GuildstatsPoints, max: GuildstatsPoints): number {
  const sum = (p: GuildstatsPoints) =>
    p.charm + p.boss + p.achievements * GUILDSTATS_ACHIEVEMENT_WEIGHT + p.titles * GUILDSTATS_TITLE_WEIGHT
  const m = sum(max)
  return m > 0 ? Math.min(1, sum(have) / m) : 0
}
