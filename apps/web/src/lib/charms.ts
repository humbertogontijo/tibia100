/**
 * Charm budget: what a character has earned and spent on charms (TibiaWiki, Cyclopedia → Charms
 * and Minor Charms).
 *
 * - Major charms cost charm points, earned from finished bestiary entries and Echo Wardens.
 * - Minor charms cost Minor Charm Echoes, earned by unlocking and upgrading major charms (50, 100
 *   and 200 for stages I–III) plus 100 for a promoted character.
 *
 * Spending more than was earned is possible here (the stages are ticked by hand, and charm points
 * from creatures not entered yet are missing), so `available` can go below zero: the planner shows
 * that as entries still to fill in.
 */
import type { Catalog, CharmEntry } from '../data/catalog'
import type { Character } from '../data/characters'
import { maxParts } from './completion'
import { charmPointsOf } from './progress'

export const STAGES = 3
/** Minor Charm Echoes a major charm gives at each stage it reaches. */
export const ECHOES_PER_MAJOR_STAGE = [50, 100, 200] as const
export const PROMOTION_ECHOES = 100

/** What reaching `stage` (0-3) costs in total: the sum of the stages up to it. */
export function costTo(charm: CharmEntry, stage: number): number {
  let n = 0
  for (let i = 0; i < Math.min(stage, charm.costs.length); i++) n += charm.costs[i]!
  return n
}

/** Minor Charm Echoes a major charm at `stage` has given. */
export function echoesFrom(stage: number): number {
  let n = 0
  for (let i = 0; i < Math.min(stage, STAGES); i++) n += ECHOES_PER_MAJOR_STAGE[i]!
  return n
}

export type Pool = { earned: number; spent: number; available: number; max: number }

export type CharmBudget = {
  /** Charm points (major charms). `max`: everything the catalog's creatures and Echo Wardens give. */
  points: Pool
  /** Minor Charm Echoes (minor charms). `max`: every major charm at stage III, plus promotion. */
  echoes: Pool
  /** Each charm's stage and what its next stage costs (null once at stage III). */
  charms: { charm: CharmEntry; stage: number; next: number | null; affordable: boolean }[]
}

export function charmBudget(catalog: Catalog, c: Character): CharmBudget {
  const stageOf = (key: string) => Math.max(0, Math.min(STAGES, c.charms?.[key] ?? 0))
  let pointsSpent = 0
  let echoesSpent = 0
  let echoesEarned = c.promoted ? PROMOTION_ECHOES : 0
  let echoesMax = PROMOTION_ECHOES
  for (const charm of catalog.charm) {
    const stage = stageOf(charm.key)
    if (charm.type === 'Major') {
      pointsSpent += costTo(charm, stage)
      echoesEarned += echoesFrom(stage)
      echoesMax += echoesFrom(STAGES)
    } else {
      echoesSpent += costTo(charm, stage)
    }
  }
  const earned = charmPointsOf(catalog, c)
  const points = { earned, spent: pointsSpent, available: earned - pointsSpent, max: maxParts(catalog, true).charm }
  const echoes = { earned: echoesEarned, spent: echoesSpent, available: echoesEarned - echoesSpent, max: echoesMax }
  return {
    points,
    echoes,
    charms: catalog.charm.map((charm) => {
      const stage = stageOf(charm.key)
      const next = stage < STAGES ? (charm.costs[stage] ?? null) : null
      const pool = charm.type === 'Major' ? points : echoes
      return { charm, stage, next, affordable: next != null && next <= pool.available }
    }),
  }
}
