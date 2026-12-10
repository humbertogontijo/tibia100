/**
 * One entry's edits on a character, as pure functions: the character page's list rows and the
 * details dialog's update both go through these, so ticking something means the same everywhere.
 */
import { isMonsterKind, isMonsterMetric, STEP_MAX, type Catalog, type EntryKind, type MonsterMetric } from '../data/catalog'
import { setStep, toggleKey, type Character, type ListMetric } from '../data/characters'
import { bestiaryStepFromKills, bossStepFromKills, killThresholds, minKillsForStep } from '../data/characterFile'
import { provenTitles } from './titles'

/** Has it or not. A monster ticked on is completed (its step pips lower it); an outfit ticked on is
 * the base outfit. */
export function setHas(c: Character, metric: ListMetric, key: string, on: boolean): Character {
  if (isMonsterMetric(metric)) return setStep(c, metric, key, on ? STEP_MAX[metric] : null)
  return { ...c, [metric]: toggleKey(c[metric], key, on) }
}

/** An outfit's addons (bits 1 and 2); null takes the outfit off. */
export function setOutfit(c: Character, key: string, addons: number | null): Character {
  const outfit = { ...c.outfit }
  if (addons == null) delete outfit[key]
  else outfit[key] = addons
  return { ...c, outfit }
}

/** A kill count sets the step it implies (and the monster as started once killed); null clears it. */
export function setKills(catalog: Catalog, c: Character, metric: MonsterMetric, key: string, kills: number | null): Character {
  const all = { ...c.kills, [metric]: { ...c.kills?.[metric] } }
  if (kills == null) delete all[metric]![key]
  else all[metric]![key] = kills
  let next: Character = { ...c, kills: all }
  const th = killThresholds(catalog, metric, key)
  if (kills != null && th && (metric === 'bosstiary' || kills > 0)) {
    const step = metric === 'bestiary' ? bestiaryStepFromKills(kills, th) : bossStepFromKills(kills, th)
    next = setStep(next, metric, key, step)
  }
  return next
}

/** A key list kept beside the catalog lists: a monster's Echo Warden or Animus Mastery, a quest in
 * progress. */
export function setFlag(c: Character, field: 'echo' | 'animus' | 'questActive', key: string, on: boolean): Character {
  return { ...c, [field]: toggleKey(c[field] ?? [], key, on) }
}

/** A title. One the character's data proves (see `provenTitles`) is taken off with `titleOff`; the
 * rest are ticks. */
export function setTitle(catalog: Catalog, c: Character, key: string, on: boolean): Character {
  const proven = provenTitles(catalog, c).includes(key)
  const title = toggleKey(c.title ?? [], key, on && !proven)
  const titleOff = toggleKey(c.titleOff ?? [], key, !on && proven)
  const next: Character = { ...c, title }
  if (titleOff.length) next.titleOff = titleOff
  else delete next.titleOff
  return next
}

/** A quest's note; empty removes it. */
export function setQuestNote(c: Character, key: string, note: string): Character {
  const notes = { ...c.notes }
  if (note) notes[`quest:${key}`] = note
  else delete notes[`quest:${key}`]
  return { ...c, notes }
}

/** What the edit controls (`EntryControls`) ask for, on any kind of entry. */
export type EntryEdit =
  /** The check: has it or not (monsters: ticking completes it, unticking takes it off). */
  | { kind: 'has'; on: boolean }
  /** Outfits: the addons (bits 1 and 2). */
  | { kind: 'addons'; addons: number }
  /** Monsters: the step (null: off the list) and the kill count (null clears it). */
  | { kind: 'step'; step: number | null }
  | { kind: 'kills'; kills: number | null }
  /** A monster's Animus Mastery / Echo Warden, a quest in progress. */
  | { kind: 'flag'; field: 'echo' | 'animus' | 'questActive'; on: boolean }
  /** Quests: the note. */
  | { kind: 'note'; note: string }

/** The character after one edit on an entry (`entry` is a catalog list's or `'title'`). */
export function applyEdit(catalog: Catalog, c: Character, entry: EntryKind, key: string, e: EntryEdit): Character {
  switch (e.kind) {
    case 'has':
      if (entry === 'title') return setTitle(catalog, c, key, e.on)
      if (entry === 'outfit') return setOutfit(c, key, e.on ? 0 : null)
      // A monster ticked on is completed: its kills too.
      if (isMonsterKind(entry) && e.on) return fitKills(catalog, setHas(c, entry, key, true), entry, key, STEP_MAX[entry])
      return setHas(c, entry, key, e.on)
    case 'addons':
      return setOutfit(c, key, e.addons)
    case 'step': {
      if (!isMonsterKind(entry)) return c
      const next = setStep(c, entry, key, e.step)
      return e.step == null ? next : fitKills(catalog, next, entry, key, e.step)
    }
    case 'kills':
      return isMonsterKind(entry) ? setKills(catalog, c, entry, key, e.kills) : c
    case 'flag':
      return setFlag(c, e.field, key, e.on)
    case 'note':
      return setQuestNote(c, key, e.note)
  }
}

/**
 * Kills that agree with a step just picked: kept when they're within the step (at least its minimum,
 * short of the next one's), else set to its minimum. Missing kills are filled in; a bestiary entry
 * at step 0 (tracked, no kills) loses them. Unknown thresholds leave what can't be checked alone.
 */
function fitKills(catalog: Catalog, c: Character, metric: MonsterMetric, key: string, step: number): Character {
  const kills = c.kills?.[metric]?.[key]
  // Bestiary step 0 is no kills at all.
  const min = metric === 'bestiary' && step === 0 ? 0 : minKillsForStep(catalog, metric, key, step)
  if (min == null) return c
  const next = step < STEP_MAX[metric] ? minKillsForStep(catalog, metric, key, step + 1) : null
  if (kills != null && kills >= min && (next == null || kills < next)) return c
  if (min === 0) return kills == null ? c : setKills(catalog, c, metric, key, null)
  return setKills(catalog, c, metric, key, min)
}
