/**
 * Titles: their names for a character, and the ones the character's own data already proves.
 */
import { STEP_MAX, type BestiaryEntry, type BosstiaryEntry, type Catalog, type TitleEntry } from '../data/catalog'
import type { Character } from '../data/characters'
import { bestiaryDone, bossPointsOf, bossStep, charmPointsOf, outfitWorth } from './progress'

export function titleName(t: TitleEntry, c: Pick<Character, 'sex'>): string {
  return c.sex === 'female' && t.female ? t.female : t.name
}

const ALL_BESTIARY_CLASS = /^Unlocked all (.+?) Bestiary entries/i
const ALL_BESTIARY = /^Unlocked all Bestiary entries/i
const N_MOUNTS = /^Unlocked (\d+) or more Mounts/i
const N_OUTFITS = /^Unlocked (\d+) or more Outfits/i
/** Bosstiary titles count a boss only at Mastery (step 3). */
const N_BOSSES = /^Unlocked (\d+) or more (Bane|Archfoe|Nemesis) bosses/i
const ALL_BOSS_CLASS = /^Unlocked all (Bane|Archfoe|Nemesis) bosses/i
const ALL_BOSSES = /^Unlocked all bosses/i
const CHARM = /^Reached (\d+) charm points/i
const LEVEL = /^Reached level (\d+)/i
const ALL_ANIMUS = /Animus Mastery of all Bestiary creatures/i

/**
 * Titles for defeating a particular boss (bosstiary key, and the step that proves it). Titles that
 * need a harder fight than a kill (difficulty 20+, special attire) are left out: a kill doesn't prove them.
 */
const BOSS_TITLES: Record<string, [boss: string, step: number]> = {
  lampbreaker: ['mimarhaffar', 0],
  lightreaver: ['phosphorusfinal', 0],
  pitfighter: ['maiordomus', 0],
  kingofdemon: ['morshabaal', 3], // 5 kills: Mastery for a Nemesis
  doomsdaynemesis: ['gazharagoth', 0],
  cleansingconqueror: ['bakragore', 0],
  heroofbounac: ['drume', 0],
  timetraveller: ['lordretro', 0],
}
/**
 * Permanent titles only: outfits and achievements stay after a map/boss update, but temporary
 * titles (Globetrotter, Boss Slayer, …) can be lost — those must be re-checked from live progress.
 */
const OUTFIT_FULL_TITLES: Record<string, string> = {
  bigspender: 'golden',
  admirerofthecrown: 'royal_costume',
}
const OUTFIT_OWNED_TITLES: Record<string, string> = {
  royalbounaceanadvisor: 'royal_bounacean_advisor',
  timetraveller: 'formal_dress', // 25 Years of Tibia base Formal Dress
}
/** Titles for a finished quest line (catalog key). */
const QUEST_TITLES: Record<string, string> = {
  pensivewanderer: 'the_way_of_the_monk',
  heroofbounac: 'the_order_of_the_lion',
  timetraveller: '25_years_of_tibia',
  chompmeister: 'hot_cuisine',
}
/** Titles for an achievement (client id). Used when the quest line isn't in the bazaar catalog. */
const ACHIEVEMENT_TITLES: Record<string, string> = {
  pensivewanderer: '559', // Hope of the Merudri
  heroofbounac: '512', // Lionheart
  timetraveller: '531', // First Achievement
  royalbounaceanadvisor: '526', // King's Council
}
const TRULY_BOSS_POINTS = 15_000

function outfitFull(catalog: Catalog, c: Character, key: string): boolean {
  const o = catalog.index.outfit.get(key)
  return o != null && c.outfit[key] != null && outfitWorth(o, c.outfit[key]) === outfitWorth(o, 3)
}

/**
 * Titles the character's own data proves (all Demon bestiary entries complete, 30 mounts, level
 * 300, …). The game grants these by itself once the condition holds, so they count without a tick;
 * worked out each time, so a temporary title (Globetrotter after a map expansion, Boss Slayer when
 * a new Bane appears, …) drops as soon as the data stops proving it. Permanent unlocks (outfits,
 * achievements) are never used to prove a temporary title.
 */
export function provenTitles(catalog: Catalog, c: Character, charm = charmPointsOf(catalog, c)): string[] {
  const doneBestiary = (filter: (e: BestiaryEntry) => boolean) => {
    const list = catalog.bestiary.filter(filter)
    return list.length > 0 && list.every((e) => bestiaryDone(c, e.key))
  }
  const bossesOf = (cls: string | null) => catalog.bosstiary.filter((e: BosstiaryEntry) => cls == null || e.class === cls)
  const bossMastered = (key: string) => bossStep(c, key) === STEP_MAX.bosstiary
  const unlockedBosses = (cls: string | null) => {
    const list = bossesOf(cls)
    return list.length > 0 && list.every((e) => bossMastered(e.key))
  }
  const mounts = c.mount.filter((k) => catalog.index.mount.has(k)).length
  const outfits = Object.keys(c.outfit).filter((k) => catalog.index.outfit.has(k)).length
  const charmPoints = charm
  const bossPoints = bossPointsOf(catalog, c)
  const animus = new Set(c.animus ?? [])
  const achievements = new Set(c.achievement)
  const quests = new Set(c.quest)
  // Measuring Tibia titles need a synced area total; Discoverer / Widely Travelled stay after a
  // map expansion, so they must not prove Globetrotter or Dedicated Entrepreneur.
  const mapTotal = c.mapAreaTotal != null && c.mapAreaTotal > 0 ? c.mapAreaTotal : null
  const mapExplored = c.mapAreas ?? 0
  const out: string[] = []
  for (const t of catalog.title) {
    const d = t.description ?? ''
    let m: RegExpMatchArray | null
    let ok = false
    const boss = BOSS_TITLES[t.key]
    if (boss) ok = (bossStep(c, boss[0]) ?? -1) >= boss[1]
    const outfitFullKey = OUTFIT_FULL_TITLES[t.key]
    if (outfitFullKey) ok = ok || outfitFull(catalog, c, outfitFullKey)
    const outfitOwnedKey = OUTFIT_OWNED_TITLES[t.key]
    if (outfitOwnedKey) ok = ok || c.outfit[outfitOwnedKey] != null
    const quest = QUEST_TITLES[t.key]
    if (quest) ok = ok || quests.has(quest)
    const ach = ACHIEVEMENT_TITLES[t.key]
    if (ach) ok = ok || achievements.has(ach)
    if (mapTotal != null) {
      if (t.key === 'dedicatedentrepreneur') ok = ok || mapExplored * 2 >= mapTotal
      if (t.key === 'globetrotter') ok = ok || mapExplored >= mapTotal
    }
    if (t.key === 'trulyboss') ok = ok || bossPoints >= TRULY_BOSS_POINTS
    if (ALL_ANIMUS.test(d)) ok = ok || catalog.bestiary.every((e) => animus.has(e.key))
    else if (ALL_BESTIARY.test(d)) ok = ok || doneBestiary(() => true)
    else if ((m = d.match(ALL_BESTIARY_CLASS))) {
      const cls = m[1]!.toLowerCase()
      ok = ok || doneBestiary((e) => e.class?.toLowerCase() === cls)
    } else if ((m = d.match(N_MOUNTS))) ok = ok || mounts >= Number(m[1])
    else if ((m = d.match(N_OUTFITS))) ok = ok || outfits >= Number(m[1])
    else if ((m = d.match(N_BOSSES))) ok = ok || bossesOf(m[2]!).filter((e) => bossMastered(e.key)).length >= Number(m[1])
    else if ((m = d.match(ALL_BOSS_CLASS))) ok = ok || unlockedBosses(m[1]!)
    else if (ALL_BOSSES.test(d)) ok = ok || unlockedBosses(null)
    else if ((m = d.match(CHARM))) ok = ok || charmPoints >= Number(m[1])
    else if ((m = d.match(LEVEL))) ok = ok || (c.level ?? 0) >= Number(m[1])
    if (ok) out.push(t.key)
  }
  return out
}

/**
 * The titles the character has: the ones ticked, plus the ones its data proves unless the player
 * took them off (`titleOff`: our data can be wrong, e.g. a creature the catalog lacks).
 */
export function ownedTitles(catalog: Catalog, c: Character, charm = charmPointsOf(catalog, c)): Set<string> {
  const off = new Set(c.titleOff ?? [])
  const out = new Set((c.title ?? []).filter((k) => catalog.titleIndex.has(k)))
  for (const k of provenTitles(catalog, c, charm)) if (!off.has(k)) out.add(k)
  return out
}
