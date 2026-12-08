/**
 * What a character holds of single catalog entries (a bestiary entry done, a boss's step, an
 * outfit's items) and the game points that adds up to. The building blocks of the score
 * (`completion.ts`), the title proofs (`titles.ts`) and the planner (`planner.ts`).
 */
import { bossPointsAt, creatureCharmPoints, creatureEchoPoints, outfitComplete, outfitItems } from '@tibia100/shared/completion'
import { STEP_MAX, type BestiaryEntry, type Catalog, type OutfitEntry } from '../data/catalog'
import type { Character } from '../data/characters'

/** Outfit items (outfit + addons) held; starting outfits only count their addons. */
export function outfitWorth(o: OutfitEntry, addons: number | null | undefined): number {
  return outfitItems(addons, o.addonRule, o.default === true)
}

/** The outfit has every addon there is (a starting outfit counts as owned). */
export function outfitDone(o: OutfitEntry, addons: number | null | undefined): boolean {
  return outfitComplete(addons, o.addonRule, o.default === true)
}

/** Creatures that can spawn an Echo Warden. */
export const hasEcho = (e: BestiaryEntry): boolean => creatureEchoPoints(e) > 0

export function bestiaryDone(c: Character, key: string): boolean {
  return c.steps?.bestiary?.[key] === STEP_MAX.bestiary && c.bestiary.includes(key)
}

/** Bosstiary step, or null when the boss isn't in the character's list. Listed without a step: 0. */
export function bossStep(c: Character, key: string): number | null {
  if (!c.bosstiary.includes(key)) return null
  return c.steps?.bosstiary?.[key] ?? 0
}

/** Charm points from finished bestiary entries and Echo Wardens. */
export function charmPointsOf(catalog: Catalog, c: Character): number {
  let n = 0
  for (const key of new Set(c.bestiary)) {
    const e = catalog.index.bestiary.get(key)
    if (e && bestiaryDone(c, key)) n += creatureCharmPoints(e)
  }
  for (const key of new Set(c.echo ?? [])) {
    const e = catalog.index.bestiary.get(key)
    if (e) n += creatureEchoPoints(e)
  }
  return n
}

/** Boss points from the character's bosstiary steps (same rules as the completion score). */
export function bossPointsOf(catalog: Catalog, c: Character): number {
  let n = 0
  for (const key of new Set(c.bosstiary)) {
    const e = catalog.index.bosstiary.get(key)
    if (!e) continue
    n += bossPointsAt(e.class, bossStep(c, key) ?? 0)
  }
  return n
}
