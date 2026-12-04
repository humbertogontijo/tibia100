/**
 * Tibia completion score, the same definition community tools use (e.g. GuildStats' "Tibia
 * Completed"):
 *
 *   (boss points + charm points + achievement points × 10 + titles × 100) / max possible
 *
 * Charm points include the one-time Echo Warden bonus per creature. Point values follow TibiaWiki
 * (Cyclopedia → Bestiary difficulties, Bosstiary table, Echo Warden). The maxima are not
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

export const ACHIEVEMENT_WEIGHT = 10
export const TITLE_WEIGHT = 100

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

export function bossMaxPoints(bossClass: string | null | undefined): number {
  return bossPointsAt(bossClass, 3)
}

export type CompletionParts = {
  /** Bestiary charm points, Echo Warden bonus included. */
  charm: number
  boss: number
  /** Achievement points × 10. */
  achievements: number
  /** Titles × 100. */
  titles: number
}

export const COMPLETION_PARTS: (keyof CompletionParts)[] = ['charm', 'boss', 'achievements', 'titles']

export function completionTotal(p: CompletionParts): number {
  return p.charm + p.boss + p.achievements + p.titles
}

/** Score in [0, 1]; 0 when nothing can be scored. */
export function completionRatio(have: CompletionParts, max: CompletionParts): number {
  const m = completionTotal(max)
  return m > 0 ? Math.min(1, completionTotal(have) / m) : 0
}
