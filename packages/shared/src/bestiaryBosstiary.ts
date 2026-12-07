/**
 * Bestiary / bosstiary progress as shown on Tibia character auction pages
 * (e.g. `#BestiaryProgress` / `#BosstiaryProgress` tables).
 */

/** Bestiary tier: auction Step column uses 0–4. */
export type BestiaryStep = 0 | 1 | 2 | 3 | 4

/** Bosstiary tier: four steps 0–3 (auction HTML may use the same range). */
export type BosstiaryStep = 0 | 1 | 2 | 3

export type BestiaryEntry = {
  /**
   * TibiaWiki `bestiaryname` when known; else compact slug from display name.
   */
  slug?: string
  step: BestiaryStep
  kills: number
  masteryUnlocked: boolean
}

export type BestiaryProgress = {
  entries: BestiaryEntry[]
}

export type BosstiaryEntry = {
  /** See `BestiaryEntry.slug`. */
  slug?: string
  step: BosstiaryStep
  kills: number
}

export type BosstiaryProgress = {
  entries: BosstiaryEntry[]
}

export const BESTIARY_STEP_ORDER: readonly BestiaryStep[] = [0, 1, 2, 3, 4]

export const BOSSTIARY_STEP_ORDER: readonly BosstiaryStep[] = [0, 1, 2, 3]

export function bestiaryCountsByStep(p: BestiaryProgress): Record<BestiaryStep, number> {
  const counts = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0 } as Record<BestiaryStep, number>
  for (const e of p.entries) counts[e.step]++
  return counts
}

export function bosstiaryCountsByStep(p: BosstiaryProgress): Record<BosstiaryStep, number> {
  const counts = { 0: 0, 1: 0, 2: 0, 3: 0 } as Record<BosstiaryStep, number>
  for (const e of p.entries) counts[e.step]++
  return counts
}
