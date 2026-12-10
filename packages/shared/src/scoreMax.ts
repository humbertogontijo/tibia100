/**
 * What there is to have in each score category (`maxParts`), and the quest choices that keep some
 * of it out of reach without a quest reset. Shared so the site data build scores bazaar characters
 * (the average, the percentile table) exactly as the site scores a player's.
 *
 * Quests that make the player pick a side: each side gives its own achievements, and taking one
 * closes the others. Since the Newhaven update the NPC Oblivis can reset these quests (100kk the
 * first time, 10kk less per reset down to 50kk), so the other sides are reachable, just costly. By
 * default the score counts one side per choice; players who plan to buy resets count every side.
 */
import { creatureEchoPoints, type CompletionParts } from './completion'
import type { SiteCatalog } from './siteData'

/** The catalog lists the maxima are counted over. */
export type MaxCatalog = Pick<SiteCatalog, 'achievement' | 'bestiary' | 'bosstiary' | 'outfit' | 'mount' | 'quest' | 'title'>

/** A name as lookups compare it: lower case, letters and digits only. */
export function normalizeLookup(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '')
}

/** Wiki title when the catalog `name` is the in-game label without "(…)". */
export function entryWikiName(entry: { name: string; wiki?: string }): string {
  return entry.wiki ?? entry.name
}

/** Normalized name → key: the wiki title always, the bare name when no other entry shares it. */
export function nameIndex(entries: readonly { key: string; name: string; wiki?: string }[]): Map<string, string> {
  const out = new Map<string, string>()
  const bareCount = new Map<string, number>()
  for (const e of entries) {
    out.set(normalizeLookup(entryWikiName(e)), e.key)
    const bare = normalizeLookup(e.name)
    bareCount.set(bare, (bareCount.get(bare) ?? 0) + 1)
  }
  for (const e of entries) {
    const bare = normalizeLookup(e.name)
    if (bareCount.get(bare) === 1) out.set(bare, e.key)
  }
  return out
}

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

const choiceCache = new WeakMap<object, QuestChoice[]>()

/** The choices, in the catalog's achievement keys. */
export function questChoices(catalog: Pick<SiteCatalog, 'achievement'>): QuestChoice[] {
  let out = choiceCache.get(catalog)
  if (out) return out
  const byName = nameIndex(catalog.achievement)
  const points = new Map(catalog.achievement.map((a) => [a.key, a.points ?? 0]))
  out = []
  for (const spec of QUEST_CHOICE_SPECS) {
    const sides = spec.sides.map((names) =>
      names.map((n) => byName.get(normalizeLookup(n))).filter((k): k is string => k != null),
    )
    if (sides.filter((s) => s.length).length < 2) continue
    out.push({
      id: spec.id,
      quest: spec.quest,
      resets: spec.resets,
      sides,
      points: sides.map((s) => s.reduce((n, k) => n + (points.get(k) ?? 0), 0)),
    })
  }
  choiceCache.set(catalog, out)
  return out
}

/**
 * Achievements no character can have without a reset: every side but the largest one, summed over
 * choices. `free`: only those a free account can get.
 */
export function resetOnlyCount(catalog: Pick<SiteCatalog, 'achievement'>, free = false): number {
  const isFree = free ? new Set(catalog.achievement.filter((a) => a.free).map((a) => a.key)) : null
  const n = (keys: string[]) => (isFree ? keys.filter((k) => isFree.has(k)).length : keys.length)
  let out = 0
  for (const ch of questChoices(catalog)) {
    const sizes = ch.sides.map(n)
    out += sizes.reduce((a, b) => a + b, 0) - Math.max(...sizes)
  }
  return out
}

const maxCache = new Map<string, WeakMap<object, CompletionParts>>()

/**
 * Everything there is in each category, counted as the score counts it. Quests where the player
 * picks a side count one side unless `resets`: the others need a paid quest reset. `free`: only what
 * a free account can get; titles have no such flag, so none counts.
 */
export function maxParts(catalog: MaxCatalog, resets = false, free = false): CompletionParts {
  const id = `${resets}:${free}`
  let byCatalog = maxCache.get(id)
  if (!byCatalog) maxCache.set(id, (byCatalog = new WeakMap()))
  let max = byCatalog.get(catalog)
  if (max) return max
  const n = <T extends { free?: true }>(list: readonly T[], ok: (e: T) => boolean = () => true) =>
    list.filter((e) => ok(e) && (!free || e.free)).length
  max = {
    achievements: n(catalog.achievement) - (resets ? 0 : resetOnlyCount(catalog, free)),
    charm: n(catalog.bestiary),
    boss: n(catalog.bosstiary),
    animus: n(catalog.bestiary),
    echo: n(catalog.bestiary, (e) => creatureEchoPoints(e) > 0),
    outfits: n(catalog.outfit),
    mounts: n(catalog.mount),
    quests: n(catalog.quest),
    titles: free ? 0 : catalog.title.length,
  }
  byCatalog.set(catalog, max)
  return max
}
