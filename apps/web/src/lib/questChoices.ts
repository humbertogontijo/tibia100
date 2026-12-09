/**
 * Quests that make the player pick a side: each side gives its own achievements, and taking one
 * closes the others. Since the Newhaven update the NPC Oblivis can reset these quests (100kk the
 * first time, 10kk less per reset down to 50kk), so the other sides are reachable, just costly.
 *
 * By default the score counts one side per choice (the best one, or the one the character took);
 * players who plan to buy resets can count every side (`resets`).
 *
 * @see https://www.tibiawiki.com.br/wiki/Reset_de_Quest
 */
import { normalizeLookup, type Catalog } from '../data/catalog'
import { outfitDone } from './progress'

type ChoiceSpec = {
  /** Stable id: what a character's `resetPicks` is keyed by. */
  id: string
  quest: string
  /** Resets needed to have every side. */
  resets: number
  /** Each side: the achievement names it gives. */
  sides: string[][]
}

export const QUEST_CHOICE_SPECS: ChoiceSpec[] = [
  { id: 'jack', quest: 'Jack to the Future Quest', resets: 1, sides: [['Truth Be Told'], ["You Don't Know Jack"]] },
  { id: 'djinn', quest: 'The Djinn War Quest', resets: 1, sides: [['Efreet Ally'], ['Marid Ally']] },
  { id: 'secret_service', quest: 'Secret Service Quest', resets: 2, sides: [['Top AVIN Agent'], ['Top CGB Agent'], ['Top TBI Agent']] },
  {
    id: 'dreamers_challenge',
    quest: "Dreamer's Challenge Quest",
    resets: 1,
    sides: [
      ['Nightmare Knight', 'Nightmare Walker', 'Lord Protector'],
      ['Bone Brother', 'Skull and Bones', 'Dread Lord'],
    ],
  },
  // In Service of Yalahar has two separate choices: who you followed, and which addon you took.
  {
    id: 'yalahar_follower',
    quest: 'In Service of Yalahar Quest',
    resets: 2,
    sides: [['Follower of Azerus'], ['Follower of Palimuth'], ['Turncoat']],
  },
  { id: 'yalahar_addon', quest: 'In Service of Yalahar Quest', resets: 1, sides: [['Yalahari of Power'], ['Yalahari of Wisdom']] },
]

export type QuestChoice = {
  id: string
  quest: string
  resets: number
  /** Achievement keys per side (names the catalog doesn't know are left out). */
  sides: string[][]
  /** Achievement points per side. */
  points: number[]
}

const cache = new WeakMap<Catalog, QuestChoice[]>()

/** The choices, in the catalog's achievement keys. */
export function questChoices(catalog: Catalog): QuestChoice[] {
  let out = cache.get(catalog)
  if (out) return out
  out = []
  for (const spec of QUEST_CHOICE_SPECS) {
    const sides = spec.sides.map((names) =>
      names.map((n) => catalog.byName.achievement?.get(normalizeLookup(n))).filter((k): k is string => k != null),
    )
    if (sides.filter((s) => s.length).length < 2) continue
    const points = sides.map((s) => s.reduce((n, k) => n + (catalog.index.achievement.get(k)?.points ?? 0), 0))
    out.push({ id: spec.id, quest: spec.quest, resets: spec.resets, sides, points })
  }
  cache.set(catalog, out)
  return out
}

/** Points no character can have without a reset: every side but the best one, summed over choices. */
export function resetOnlyPoints(catalog: Catalog): number {
  let n = 0
  for (const ch of questChoices(catalog)) n += ch.points.reduce((a, b) => a + b, 0) - Math.max(...ch.points)
  return n
}

/**
 * Achievements no character can have without a reset: every side but the largest one, summed over
 * choices. `free`: only those a free account can get.
 */
export function resetOnlyCount(catalog: Catalog, free = false): number {
  const n = (keys: string[]) => (free ? keys.filter((k) => catalog.index.achievement.get(k)?.free).length : keys.length)
  let out = 0
  for (const ch of questChoices(catalog)) {
    const sizes = ch.sides.map(n)
    out += sizes.reduce((a, b) => a + b, 0) - Math.max(...sizes)
  }
  return out
}

/** Achievements a character holds beyond one side of each choice (they took sides after a reset). */
export function countBeyondOneSide(catalog: Catalog, owned: Iterable<string>, free = false): number {
  const have = owned instanceof Set ? (owned as Set<string>) : new Set(owned)
  let out = 0
  for (const ch of questChoices(catalog)) {
    const ok = (k: string) => have.has(k) && (!free || catalog.index.achievement.get(k)?.free)
    const held = ch.sides.flat().filter(ok).length
    const largest = Math.max(...ch.sides.map((s) => (free ? s.filter((k) => catalog.index.achievement.get(k)?.free).length : s.length)))
    out += Math.max(0, held - largest)
  }
  return out
}

export type ChoiceBlock = {
  quest: string
  resets: number
  /** Names of the achievements the character has from this choice (the side they took). */
  taken: string[]
}

/**
 * Achievements the character can only get with a quest reset: the other sides of every choice
 * they have already made. Choices they haven't made block nothing.
 */
export function blockedAchievements(catalog: Catalog, owned: Iterable<string>): Map<string, ChoiceBlock> {
  const have = owned instanceof Set ? (owned as Set<string>) : new Set(owned)
  const out = new Map<string, ChoiceBlock>()
  for (const ch of questChoices(catalog)) {
    const taken = ch.sides.map((s) => s.some((k) => have.has(k)))
    if (!taken.some(Boolean)) continue
    const names = ch.sides
      .flat()
      .filter((k) => have.has(k))
      .map((k) => catalog.index.achievement.get(k)?.name ?? k)
    ch.sides.forEach((s, i) => {
      if (taken[i]) return
      for (const k of s) out.set(k, { quest: ch.quest, resets: ch.resets, taken: names })
    })
  }
  return out
}

/** Choices where the character holds achievements from more than one side. */
export function choiceCollisions(catalog: Catalog, owned: Iterable<string>): QuestChoice[] {
  const have = owned instanceof Set ? (owned as Set<string>) : new Set(owned)
  return questChoices(catalog).filter((ch) => ch.sides.filter((s) => s.some((k) => have.has(k))).length > 1)
}

/**
 * Points the character already holds beyond one side per choice (they bought a reset, or the data
 * mixes sides). Added to the maximum so it never sits below what they have.
 */
export function pointsBeyondOneSide(catalog: Catalog, owned: Iterable<string>): number {
  const have = owned instanceof Set ? (owned as Set<string>) : new Set(owned)
  let n = 0
  for (const ch of questChoices(catalog)) {
    let held = 0
    for (const k of ch.sides.flat()) if (have.has(k)) held += catalog.index.achievement.get(k)?.points ?? 0
    n += Math.max(0, held - Math.max(...ch.points))
  }
  return n
}

/** For a choice not made yet: the other sides' names, keyed by achievement. */
export function openChoices(catalog: Catalog, owned: Iterable<string>): Map<string, { quest: string; others: string[] }> {
  const have = owned instanceof Set ? (owned as Set<string>) : new Set(owned)
  const out = new Map<string, { quest: string; others: string[] }>()
  for (const ch of questChoices(catalog)) {
    if (ch.sides.some((s) => s.some((k) => have.has(k)))) continue
    ch.sides.forEach((s, i) => {
      const others = ch.sides
        .filter((_, j) => j !== i)
        .map((o) => catalog.index.achievement.get(o[0]!)?.name ?? o[0]!)
      for (const k of s) out.set(k, { quest: ch.quest, others })
    })
  }
  return out
}

/** What one side of a choice dresses the character in: outfit key → addon bits. */
export type OutfitSide = { side: number; outfits: { key: string; addons: number }[] }

/** A choice where the character holds achievements from more than one side that each prove an
 * outfit (or an addon), but only the side done last is worn: a reset takes the old side's outfit
 * away (Dreamer's Challenge: Nightmare or Brotherhood) while its achievements stay. */
export type OutfitChoice = { id: string; quest: string; sides: OutfitSide[] }

/** Every choice whose sides prove different outfits or addons: each side's outfits, and the sides
 * the character holds a proving achievement of. */
export function outfitSides(
  catalog: Catalog,
  achievements: Iterable<string>,
  sex: 'male' | 'female',
): { id: string; quest: string; sides: OutfitSide[]; held: OutfitSide[] }[] {
  const have = achievements instanceof Set ? (achievements as Set<string>) : new Set(achievements)
  const out = []
  for (const ch of questChoices(catalog)) {
    const sides: OutfitSide[] = []
    const held: OutfitSide[] = []
    ch.sides.forEach((s, i) => {
      const keys = new Set(s)
      const all = new Map<string, number>()
      const mine = new Map<string, number>()
      for (const o of catalog.outfit)
        for (const u of o.unlocks ?? []) {
          if (!keys.has(u.ach) || (u.sex && u.sex !== sex)) continue
          all.set(o.key, (all.get(o.key) ?? 0) | u.addons)
          if (have.has(u.ach)) mine.set(o.key, (mine.get(o.key) ?? 0) | u.addons)
        }
      const list = (m: Map<string, number>) => [...m].map(([key, addons]) => ({ key, addons }))
      if (all.size) sides.push({ side: i, outfits: list(all) })
      if (mine.size) held.push({ side: i, outfits: list(mine) })
    })
    if (sides.length > 1) out.push({ id: ch.id, quest: ch.quest, sides, held })
  }
  return out
}

/** Choices where the character holds more than one side's outfit proof: which is worn needs a pick. */
export function outfitChoices(catalog: Catalog, achievements: Iterable<string>, sex: 'male' | 'female'): OutfitChoice[] {
  return outfitSides(catalog, achievements, sex)
    .filter((ch) => ch.held.length > 1)
    .map((ch) => ({ id: ch.id, quest: ch.quest, sides: ch.held }))
}

/** The side whose outfit the character already wears, when exactly one does. */
export function wornSide(choice: OutfitChoice, outfit: Record<string, number>): number | undefined {
  const worn = choice.sides.filter((s) =>
    s.outfits.every((o) => outfit[o.key] != null && (outfit[o.key]! & o.addons) === o.addons),
  )
  return worn.length === 1 ? worn[0]!.side : undefined
}

/** An outfit the character can't have: the quest side they took gives another outfit instead. */
export type OutfitBlock = { quest: string; taken: string[] }

export type OutfitExclusions = {
  /** Outfits on a side the character didn't take, by key: never theirs, quest reset or not. */
  blocked: Map<string, OutfitBlock>
  /** Before taking a side: each side's outfit, with the names of the outfits it rules out. */
  open: Map<string, string[]>
  /** How many outfits leave the maximum: every side's but the largest one, per choice (less any
   * the character already completed beyond one side, so the maximum never drops below them). */
  reduce: number
}

/**
 * Outfits that exclude each other. A quest reset gives a choice's other side's achievements, but
 * its outfit goes with the side: Dreamer's Challenge leaves you Nightmare or Brotherhood, never
 * both. Only outfits that belong to one side count; an outfit on every side (the Yalaharian, whose
 * addons differ) is the outfit's own `addonRule`. The side taken is the one whose outfit the
 * character has (any addons). `free`: only free-account outfits count towards `reduce`.
 */
export function outfitExclusions(
  catalog: Catalog,
  c: { outfit: Record<string, number>; sex: 'male' | 'female' },
  free = false,
): OutfitExclusions {
  const blocked = new Map<string, OutfitBlock>()
  const open = new Map<string, string[]>()
  let reduce = 0
  const name = (k: string) => catalog.index.outfit.get(k)?.name ?? k
  for (const ch of outfitSides(catalog, [], c.sex)) {
    const keysOf = ch.sides.map((s) => s.outfits.map((o) => o.key))
    const own = keysOf.map((keys, i) => keys.filter((k) => !keysOf.some((other, j) => j !== i && other.includes(k))))
    if (own.filter((keys) => keys.length).length < 2) continue
    const taken = own.map((keys) => keys.some((k) => c.outfit[k] != null))
    own.forEach((keys, i) => {
      for (const k of keys) {
        if (taken.some(Boolean)) {
          if (!taken[i] && c.outfit[k] == null)
            blocked.set(k, { quest: ch.quest, taken: own.flatMap((o, j) => (taken[j] ? o.map(name) : [])) })
        } else open.set(k, own.flatMap((o, j) => (j === i ? [] : o.map(name))))
      }
    })
    const counted = own.map((keys) => keys.filter((k) => !free || catalog.index.outfit.get(k)?.free))
    const sizes = counted.map((keys) => keys.length)
    const done = counted.flat().filter((k) => {
      const o = catalog.index.outfit.get(k)
      return o != null && outfitDone(o, c.outfit[k])
    }).length
    reduce += Math.max(0, sizes.reduce((a, b) => a + b, 0) - Math.max(Math.max(...sizes), done))
  }
  return { blocked, open, reduce }
}

/** Outfits that are one side of a choice (see `outfitExclusions`): the score handles them itself. */
export function sideOutfits(catalog: Catalog): Set<string> {
  const out = new Set<string>()
  for (const ch of outfitSides(catalog, [], 'male').concat(outfitSides(catalog, [], 'female'))) {
    const keysOf = ch.sides.map((s) => s.outfits.map((o) => o.key))
    keysOf.forEach((keys, i) => {
      for (const k of keys) if (!keysOf.some((other, j) => j !== i && other.includes(k))) out.add(k)
    })
  }
  return out
}
