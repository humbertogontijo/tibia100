/**
 * The orders the game client lists things in, so a checklist can read like the in-game window.
 * Taken from the CipSoft client (qtclient port):
 * - Achievements (Cyclopedia → Character → Achievements): by name, case-sensitive; or by grade,
 *   highest first, then name. Titles: by name, lower-cased.
 * - Quest log: by name; "finished on top/bottom" keep completed lines together, by name within.
 * - Bosstiary: bosses with kills first, then by name.
 * - Bestiary: by class (the class grid is alphabetical), then by creature (race) id within a class,
 *   which is roughly the order creatures came into the game.
 * - Outfits and mounts (Customise Character, Cyclopedia → Outfits/Mounts): the client keeps the
 *   server's order, which follows the look type id; the outfit's id is the character's sex's one.
 */
import type { AchievementEntry, AnyEntry, BestiaryEntry, Metric, MountEntry, OutfitEntry } from '../data/catalog'
import type { Sex } from '../data/characters'

/** Code-unit compare, like the client's case-sensitive `QString::compare`. */
export const ordinal = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

type Row = { entry: AnyEntry; owned: boolean }

const byName = (a: Row, b: Row) => ordinal(a.entry.name, b.entry.name)

function outfitLook(o: OutfitEntry, sex: Sex): number {
  return (sex === 'female' ? (o.female ?? o.male) : (o.male ?? o.female)) ?? Number.MAX_SAFE_INTEGER
}

function mountLook(m: MountEntry): number {
  const id = Number(m.ids[0] ?? m.key)
  return Number.isFinite(id) ? id : Number.MAX_SAFE_INTEGER
}

/** A creature's race id; unknown ones go last (by name). */
function raceOf(b: BestiaryEntry): number {
  return b.race ?? Number.MAX_SAFE_INTEGER
}

/** Compares two rows the way the game lists `metric`. */
export function gameOrder(metric: Metric, sex: Sex): (a: Row, b: Row) => number {
  switch (metric) {
    case 'bestiary':
      return (a, b) =>
        ordinal((a.entry as BestiaryEntry).class ?? '', (b.entry as BestiaryEntry).class ?? '') ||
        raceOf(a.entry as BestiaryEntry) - raceOf(b.entry as BestiaryEntry) ||
        byName(a, b)
    case 'bosstiary':
      return (a, b) => Number(b.owned) - Number(a.owned) || byName(a, b)
    case 'outfit':
      return (a, b) =>
        outfitLook(a.entry as OutfitEntry, sex) - outfitLook(b.entry as OutfitEntry, sex) || byName(a, b)
    case 'mount':
      return (a, b) => mountLook(a.entry as MountEntry) - mountLook(b.entry as MountEntry) || byName(a, b)
    default:
      return byName
  }
}

/** Achievements by grade, highest first, then by name (the game's "Grade" sort). */
export function byGrade(a: Row, b: Row): number {
  return ((b.entry as AchievementEntry).grade ?? 0) - ((a.entry as AchievementEntry).grade ?? 0) || byName(a, b)
}

/** Quest log "finished on top" (`first`) or "on bottom": completed lines together, by name within. */
export function byDone(first: boolean): (a: Row, b: Row) => number {
  return (a, b) => (a.owned !== b.owned ? (a.owned === first ? -1 : 1) : byName(a, b))
}

/** Titles as the game lists them: by name, lower-cased. */
export function titleOrder(a: { name: string }, b: { name: string }): number {
  return ordinal(a.name.toLowerCase(), b.name.toLowerCase())
}
