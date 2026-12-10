/**
 * Where a character stands on one catalog entry, as the category lists' rows and the details
 * dialog both show and edit it (`EntryControls`).
 */
import { holderPct, isMonsterMetric, STEP_MAX, type AnyEntry, type BestiaryEntry, type Catalog, type Metric, type OutfitEntry } from '../data/catalog'
import type { Character } from '../data/characters'
import { killThresholds } from '../data/characterFile'
import { monsterEchoPoints } from '@tibia100/shared/completion'
import { outfitComplete, outfitFullPct } from './insights'
import { outfitExclusions, type OutfitBlock } from './questChoices'

/** `pct`: the entry's rarity (outfits: complete, i.e. with their addons). `complete`: owned and, for
 * outfits, with every addon it can have. */
export type Row = {
  entry: AnyEntry
  pct: number | null
  owned: boolean
  complete: boolean
  addons?: number
  /** Bestiary / bosstiary: the character's step (undefined: unknown or not owned). */
  step?: number
  /** Bestiary, with a character: its Echo Warden defeated, its Animus Mastery unlocked. */
  echo?: boolean
  animus?: boolean
  /** Quests, with a character: started but not finished. */
  active?: boolean
  /** Bestiary / bosstiary, with a character: kills recorded, and kills still needed to complete
   * (undefined when the catalog doesn't know the thresholds). */
  kills?: number
  left?: number
  /** Outfits, with a character: the other side of a quest choice they took (the outfits they have
   * from it instead). Never theirs, quest reset or not. */
  otherSide?: string[]
  /** Quests, with a character: shown (the note editor is offered), with the note if any. */
  questLog?: boolean
  note?: string
}

/** A character's hold on an entry, without the entry and its rarity: what the edit controls read. */
export type EntryProgress = Omit<Row, 'entry' | 'pct'>

/** What a character holds in one category, gathered once for building its rows. */
export type RowContext = {
  metric: Metric
  character?: Character
  owned: Map<string, number>
  extras: { echo: Set<string>; animus: Set<string> } | null
  active: Set<string> | null
  /** Outfits on the other side of a quest choice the character took. */
  otherSide: Map<string, OutfitBlock> | null
}

export function rowContext(metric: Metric, character?: Character): RowContext {
  let owned = new Map<string, number>()
  if (character) {
    if (metric === 'outfit') owned = new Map(Object.entries(character.outfit))
    else if (isMonsterMetric(metric)) {
      const steps = character.steps?.[metric] ?? {}
      owned = new Map(character[metric].map((k) => [k, steps[k] ?? -1]))
    } else owned = new Map(character[metric].map((k) => [k, 0]))
  }
  return {
    metric,
    character,
    owned,
    extras:
      character && metric === 'bestiary'
        ? { echo: new Set(character.echo ?? []), animus: new Set(character.animus ?? []) }
        : null,
    active: character && metric === 'quest' ? new Set(character.questActive ?? []) : null,
    otherSide: null,
  }
}

/** One entry's row: its rarity and, with a character, where they stand on it. */
export function buildRow(catalog: Catalog, metric: Metric, entry: AnyEntry, ctx: RowContext): Row {
  const { character, owned, extras, active, otherSide } = ctx
  const has = owned.has(entry.key)
  const addons = owned.get(entry.key)
  const outfit = metric === 'outfit' ? (entry as OutfitEntry) : null
  const pct = outfit ? outfitFullPct(catalog, outfit) : holderPct(catalog, metric, entry)
  if (isMonsterMetric(metric)) {
    const step = has && addons! >= 0 ? addons : undefined
    const row: Row = {
      entry,
      pct,
      owned: has,
      complete: step === STEP_MAX[metric],
      step,
    }
    if (character) {
      const kills = character.kills?.[metric]?.[entry.key]
      if (kills != null) row.kills = kills
      const th = killThresholds(catalog, metric, entry.key)
      if (th && !row.complete) row.left = Math.max(0, th[2] - (kills ?? 0))
    }
    if (extras) {
      // Monsters without a known difficulty have no Echo Warden bonus to show.
      if (monsterEchoPoints(entry as BestiaryEntry) > 0) row.echo = extras.echo.has(entry.key)
      row.animus = extras.animus.has(entry.key)
    }
    return row
  }
  const complete = has && (!outfit || outfitComplete(outfit, addons))
  const row: Row = { entry, pct, owned: has, complete, addons }
  if (active && !has) row.active = active.has(entry.key)
  const side = otherSide?.get(entry.key)
  if (side) row.otherSide = side.taken
  if (character && metric === 'quest') {
    row.questLog = true
    const note = character.notes?.[`quest:${entry.key}`]
    if (note) row.note = note
  }
  return row
}

/** One entry's row for a character, with everything the lists gather for it (an outfit's quest
 * choice too). For a single entry; the lists build their context once for all rows. */
export function entryRow(catalog: Catalog, metric: Metric, entry: AnyEntry, character: Character): Row {
  const ctx = rowContext(metric, character)
  if (metric === 'outfit') ctx.otherSide = outfitExclusions(catalog, character).blocked
  return buildRow(catalog, metric, entry, ctx)
}
