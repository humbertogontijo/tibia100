/**
 * The character's road to 100%: the completion score (rules in `@tibia100/shared/completion`)
 * worked out from what the character has, plus the planner that ranks what to do next.
 *
 * Every category is counted in its own unit (charm points, titles, mounts…); the score averages
 * the categories' percentages per area, then the areas (see `@tibia100/shared/completion`).
 * Maxima are summed over the catalog, so they follow game updates. Players can leave categories
 * (and Echo Wardens) out (`ScorePart`); the score and the bazaar percentile then cover only the
 * rest.
 */
import {
  AXES,
  AXIS_PARTS,
  BESTIARY_KILLS,
  BOSS_KILLS,
  BOSS_STEP_POINTS,
  COMPLETION_PARTS,
  GUILDSTATS_PARTS,
  VERY_RARE_KILLS,
  asBossClass,
  asDifficulty,
  bossMaxPoints,
  bossPointsAt,
  charmPointsFor,
  completionRatio,
  echoPointsFor,
  guildstatsRatio,
  outfitItems,
  partRatio,
  SCORE_PARTS,
  type Axis,
  type BestiaryDifficulty,
  type BossClass,
  type CompletionParts,
  type PartKey,
  type ScorePart,
} from '@tibia100/shared/completion'
import {
  STEP_MAX,
  animusPct,
  holderPct,
  titlePct,
  type BestiaryEntry,
  type BosstiaryEntry,
  type Catalog,
  type OutfitEntry,
  type TitleEntry,
} from '../data/catalog'
import type { Character } from '../data/characters'
import { fmt, labels, t as msg } from '../i18n'
import { outfitPct } from './insights'
import { blockedAchievements, openChoices, pointsBeyondOneSide, resetOnlyPoints } from './questChoices'

export type { Axis, CompletionParts, PartKey, ScorePart }
export { AXES, AXIS_PARTS, COMPLETION_PARTS, GUILDSTATS_PARTS, SCORE_PARTS }

export const PART_LABEL: Record<PartKey, string> = labels({
  charm: 'part.charm',
  boss: 'part.boss',
  achievements: 'part.achievements',
  titles: 'part.titles',
  quests: 'part.quests',
  outfits: 'part.outfits',
  mounts: 'part.mounts',
  animus: 'part.animus',
})

/** The unit each category is counted in. */
export const PART_UNIT: Record<PartKey, string> = labels({
  charm: 'partUnit.charm',
  boss: 'partUnit.boss',
  achievements: 'partUnit.achievements',
  titles: 'partUnit.titles',
  quests: 'partUnit.quests',
  outfits: 'partUnit.outfits',
  mounts: 'partUnit.mounts',
  animus: 'partUnit.animus',
})

/** How each category is counted, for explanations. */
export const PART_RULE: Record<PartKey, string> = labels({
  charm: 'partRule.charm',
  boss: 'partRule.boss',
  achievements: 'partRule.achievements',
  titles: 'partRule.titles',
  quests: 'partRule.quests',
  outfits: 'partRule.outfits',
  mounts: 'partRule.mounts',
  animus: 'partRule.animus',
})

/** Display order: by area, so Animus Masteries sit next to the charm points they share it with. */
export const PARTS: PartKey[] = AXES.flatMap((a) => AXIS_PARTS[a])

/**
 * The score card's tiles and the category tabs. Animus Masteries live in the bestiary one, next to
 * Echo Wardens: one tile for the whole bestiary area, with its parts ticked on or off inside it.
 */
export const TABS: PartKey[] = PARTS.filter((k) => k !== 'animus')

/** The score area a category belongs to. */
export function axisOf(k: PartKey): Axis {
  return AXES.find((a) => AXIS_PARTS[a].includes(k))!
}

/** The score's areas are the radar's (and the brand mark's) four axes. */
export const AXIS_LABEL: Record<Axis, string> = labels({
  bestiary: 'axis.bestiary',
  bosses: 'axis.bosses',
  feats: 'axis.feats',
  collection: 'axis.collection',
})

/** Outfit items (outfit + addons) held; starting outfits only count their addons. */
export function outfitWorth(o: OutfitEntry, addons: number | null | undefined): number {
  return outfitItems(addons, o.addonRule, o.default === true)
}

const maxCache = { one: new WeakMap<Catalog, CompletionParts>(), all: new WeakMap<Catalog, CompletionParts>() }
const echoCache = new WeakMap<Catalog, number>()

/** Every Echo Warden bonus there is (the part of `maxParts().charm` that Echo Wardens make up). */
export function maxEchoPoints(catalog: Catalog): number {
  let n = echoCache.get(catalog)
  if (n == null) {
    n = catalog.bestiary.reduce((s, b) => s + echoPointsFor(b.difficulty), 0)
    echoCache.set(catalog, n)
  }
  return n
}

/**
 * Everything there is in each category, as the catalog knows it (charm points with every Echo
 * Warden bonus). Quests where the player picks a
 * side (see `questChoices`) count one side unless `resets`: the others need a paid quest reset.
 */
export function maxParts(catalog: Catalog, resets = false): CompletionParts {
  const cache = resets ? maxCache.all : maxCache.one
  let max = cache.get(catalog)
  if (max) return max
  max = {
    charm: 0,
    boss: 0,
    achievements: 0,
    titles: catalog.title.length,
    quests: catalog.quest.length,
    outfits: 0,
    mounts: catalog.mount.length,
    animus: catalog.bestiary.length,
  }
  for (const b of catalog.bestiary) max.charm += charmPointsFor(b.difficulty, b.rare) + echoPointsFor(b.difficulty)
  for (const b of catalog.bosstiary) max.boss += bossMaxPoints(b.class)
  for (const a of catalog.achievement) max.achievements += a.points ?? 0
  if (!resets) max.achievements -= resetOnlyPoints(catalog)
  for (const o of catalog.outfit) max.outfits += outfitWorth(o, 3)
  cache.set(catalog, max)
  return max
}

export type Completion = {
  have: CompletionParts
  max: CompletionParts
  /** Categories the player counts (`charm` when bestiary entries or Echo Wardens count). */
  parts: PartKey[]
  /** What the player chose to count: `parts` plus whether Echo Wardens count. */
  scoreParts: ScorePart[]
  /** Whether achievements behind a quest reset count (see `maxParts`). */
  resets: boolean
  /** 0..1: the score over the `parts` categories (averaged per area, then over areas). */
  ratio: number
  /** 0..1: GuildStats' "Tibia Completed" formula, for reference (whatever `parts` is). */
  guildstats: number
  counts: {
    bestiary: number
    bestiaryTotal: number
    echo: number
    /** Creatures that have an Echo Warden. */
    echoTotal: number
    bosses: number
    bossesMastered: number
    bossTotal: number
    achievementPoints: number
    achievementPointsTotal: number
    titles: number
    titlesTotal: number
    /** Titles known by name (ticked or proven by the data, see `ownedTitles`), as opposed to
     * `titles` (how many count, which can come from the tibia.com total). */
    titlesOwned: number
    /** Of `titlesOwned`, the ones the data proves without a tick. */
    titlesFromData: number
    quests: number
    questsTotal: number
    outfits: number
    outfitsComplete: number
    outfitsTotal: number
    mounts: number
    mountsTotal: number
    animus: number
  }
  /** Which totals came from the tibia.com profile rather than the lists. */
  fromProfile: { achievements: boolean; titles: boolean }
  /** Echo Warden bonus the character has (inside `have.charm` when Echo Wardens count). */
  echoPoints: number
  /** Every Echo Warden bonus there is. */
  echoPointsMax: number
  /** Charm points from completed bestiary entries (inside `have.charm` when entries count). */
  entryPoints: number
  /** Every charm point bestiary entries give, Echo Wardens left out. */
  entryPointsMax: number
  /** Every charm point earned, Echo Wardens included, whatever counts (titles go by this). */
  charmPoints: number
  /** Share of bazaar characters (0..100) with a lower score over the same categories, Echo Wardens
   * left out on both sides (auctions don't show them). Null without data. */
  percentile: number | null
}

export function bestiaryDone(c: Character, key: string): boolean {
  return c.steps?.bestiary?.[key] === STEP_MAX.bestiary && c.bestiary.includes(key)
}

/** Bosstiary step, or null when the boss isn't in the character's list. Listed without a step: 0. */
export function bossStep(c: Character, key: string): number | null {
  if (!c.bosstiary.includes(key)) return null
  return c.steps?.bosstiary?.[key] ?? 0
}

/** A tibia.com profile this recent is trusted over the summed list (it refreshes every 6 h). */
export const PROFILE_TRUST_MS = 24 * 3600_000

export function completionOf(
  catalog: Catalog,
  c: Character,
  parts: ScorePart[] = SCORE_PARTS,
  resets = false,
  now = Date.now(),
): Completion {
  const chosen = parts.length ? parts : SCORE_PARTS
  const entriesOn = chosen.includes('charm')
  const echoOn = chosen.includes('echo')
  // The charm category pools bestiary entries and Echo Wardens; with both left out it still shows
  // the full pool, just not counted.
  const poolEntries = entriesOn || !echoOn
  const poolEcho = echoOn || !entriesOn
  const counted = COMPLETION_PARTS.filter((k) => (k === 'charm' ? entriesOn || echoOn : chosen.includes(k)))
  const base = maxParts(catalog, resets)
  const maxEcho = maxEchoPoints(catalog)
  const maxEntries = base.charm - maxEcho
  // A character holding more than one side of a choice raises their own maximum.
  const beyond = resets ? 0 : pointsBeyondOneSide(catalog, c.achievement)
  const max = {
    ...base,
    achievements: base.achievements + beyond,
    charm: (poolEntries ? maxEntries : 0) + (poolEcho ? maxEcho : 0),
  }
  let charm = 0
  let bestiary = 0
  for (const key of new Set(c.bestiary)) {
    const e = catalog.index.bestiary.get(key)
    if (!e || !bestiaryDone(c, key)) continue
    charm += charmPointsFor(e.difficulty, e.rare)
    bestiary++
  }
  let echoPoints = 0
  let echo = 0
  for (const key of new Set(c.echo ?? [])) {
    const e = catalog.index.bestiary.get(key)
    if (!e) continue
    echoPoints += echoPointsFor(e.difficulty)
    echo++
  }
  let animus = 0
  for (const key of new Set(c.animus ?? [])) if (catalog.index.bestiary.has(key)) animus++
  let boss = 0
  let bosses = 0
  let bossesMastered = 0
  for (const key of new Set(c.bosstiary)) {
    const e = catalog.index.bosstiary.get(key)
    if (!e) continue
    const step = bossStep(c, key) ?? 0
    boss += bossPointsAt(e.class, step)
    bosses++
    if (step === STEP_MAX.bosstiary) bossesMastered++
  }
  let listedPoints = 0
  for (const key of new Set(c.achievement)) listedPoints += catalog.index.achievement.get(key)?.points ?? 0
  const titlesOwned = ownedTitles(catalog, c, charm + echoPoints)
  const titlesFromData = [...titlesOwned].filter((k) => !(c.title ?? []).includes(k)).length
  // Tibia.com's total is this character's own number. The list can run past it: tibia.com's
  // achievements page covers the whole account, and points can stop counting (after a quest reset)
  // while the achievement stays listed. So a recent profile wins outright; only an old one (a shared
  // character, a failed refresh) loses to a list that has grown since.
  const profilePoints = c.profile?.achievementPoints ?? null
  const profileTitles = c.profile?.titles ?? null
  const profileFresh = c.profile != null && now - (Date.parse(c.profile.checkedAt) || 0) <= PROFILE_TRUST_MS
  const useProfilePoints = profilePoints != null && profilePoints > 0 && (profileFresh || profilePoints >= listedPoints)
  const achievementPoints = useProfilePoints ? profilePoints : listedPoints
  const titles = Math.min(catalog.title.length, Math.max(titlesOwned.size, profileTitles ?? 0))
  const quests = new Set(c.quest.filter((k) => catalog.index.quest.has(k))).size
  const mounts = new Set(c.mount.filter((k) => catalog.index.mount.has(k))).size
  let outfitPts = 0
  let outfits = 0
  let outfitsComplete = 0
  for (const [key, addons] of Object.entries(c.outfit)) {
    const o = catalog.index.outfit.get(key)
    if (!o) continue
    const pts = outfitWorth(o, addons)
    outfitPts += pts
    outfits++
    if (pts === outfitWorth(o, 3)) outfitsComplete++
  }

  const have: CompletionParts = {
    charm: (poolEntries ? charm : 0) + (poolEcho ? echoPoints : 0),
    boss,
    achievements: achievementPoints,
    titles,
    quests,
    outfits: outfitPts,
    mounts,
    animus,
  }
  return {
    have,
    max,
    parts: counted,
    scoreParts: SCORE_PARTS.filter((k) => chosen.includes(k)),
    resets,
    ratio: completionRatio(have, max, counted),
    // GuildStats counts every charm point, Echo Wardens included, whatever the player counts.
    guildstats: guildstatsRatio({ ...have, charm: charm + echoPoints }, maxParts(catalog, true)),
    counts: {
      bestiary,
      bestiaryTotal: catalog.bestiary.length,
      echo,
      echoTotal: catalog.bestiary.filter((b) => echoPointsFor(b.difficulty) > 0).length,
      bosses,
      bossesMastered,
      bossTotal: catalog.bosstiary.length,
      achievementPoints,
      achievementPointsTotal: max.achievements,
      titles,
      titlesTotal: catalog.title.length,
      titlesOwned: titlesOwned.size,
      titlesFromData,
      quests,
      questsTotal: catalog.quest.length,
      outfits,
      outfitsComplete,
      outfitsTotal: catalog.outfit.length,
      mounts,
      mountsTotal: catalog.mount.length,
      animus,
    },
    fromProfile: {
      achievements: useProfilePoints,
      titles: profileTitles != null && profileTitles >= titlesOwned.size && profileTitles > 0,
    },
    echoPoints,
    echoPointsMax: maxEcho,
    entryPoints: charm,
    entryPointsMax: maxEntries,
    charmPoints: charm + echoPoints,
    percentile: scorePercentile(
      catalog,
      { ...have, charm },
      counted.filter((k) => k !== 'charm' || entriesOn),
      resets,
    ),
  }
}

/**
 * Where the character's score falls among bazaar characters' over `parts`. Echo Wardens are left
 * out on both sides (auctions don't show them), so charm counts bestiary entries only.
 */
function scorePercentile(catalog: Catalog, have: CompletionParts, parts: PartKey[], resets: boolean): number | null {
  const sample = catalog.scoreSample
  if (!sample?.length || !parts.length) return null
  const all = maxParts(catalog, resets)
  const max = { ...all, charm: all.charm - maxEchoPoints(catalog) }
  const score = completionRatio(have, max, parts)
  if (score <= 0) return null
  let below = 0
  for (const row of sample) {
    const p = Object.fromEntries(COMPLETION_PARTS.map((k, i) => [k, row[i] ?? 0])) as CompletionParts
    if (completionRatio(p, max, parts) < score) below++
  }
  return Math.round((100 * below) / sample.length)
}

/** How complete one category is (0..1). */
export function partShare(c: Completion, k: PartKey): number {
  return partRatio(c.have, c.max, k)
}

/** A score area (radar axis): the average of its categories the player counts; null when none do. */
export function axisShare(c: Completion, a: Axis): number | null {
  const ks = AXIS_PARTS[a].filter((k) => c.parts.includes(k))
  return ks.length ? completionRatio(c.have, c.max, ks) : null
}

/**
 * A tile's share (0..1): the category's, or for the bestiary tile the bestiary area's (charm points
 * and Animus Masteries averaged over what counts, both when neither does).
 */
export function tileShare(c: Completion, k: PartKey): number {
  if (k !== 'charm') return partShare(c, k)
  return axisShare(c, 'bestiary') ?? (partShare(c, 'charm') + partShare(c, 'animus')) / 2
}

/** Whether a tile counts towards the score (the bestiary one: any of its parts). */
export function tileCounted(c: Completion, k: PartKey): boolean {
  return k === 'charm' ? AXIS_PARTS.bestiary.some((p) => c.parts.includes(p)) : c.parts.includes(k)
}

/** "47.3%": one decimal, never rounding up to 100 before it's done. */
export function formatCompletion(ratio: number): string {
  const pct = Math.floor(ratio * 1000) / 10
  return `${fmt(pct, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`
}

// ---- planner ------------------------------------------------------------------------------

/**
 * Rough seconds per kill when hunting a creature of each difficulty, only used to rank the
 * planner (never shown as a promise). Very rare creatures add a flat search time instead.
 */
const SECONDS_PER_KILL: Record<BestiaryDifficulty, number> = {
  Harmless: 3,
  Trivial: 4,
  Easy: 6,
  Medium: 8,
  Hard: 12,
  Challenging: 20,
}
const VERY_RARE_SEARCH_HOURS = 3
/** Getting to a creature's spawn and back, once per creature (or once per hunting area). */
const TRAVEL_HOURS = 0.25
/** Rough hours per boss kill (getting there, the fight), by class. */
const HOURS_PER_BOSS_KILL: Record<BossClass, number> = { Bane: 0.15, Archfoe: 0.5, Nemesis: 1.5 }

export type PlanKind = 'bestiary' | 'bosstiary' | 'achievement' | 'title' | 'echo' | 'quest' | 'outfit' | 'mount' | 'animus'

export type PlanItem = {
  kind: PlanKind
  key: string
  name: string
  /** What it adds to its category, in that category's unit (charm points, titles, outfit items…). */
  gain: number
  /** Rough hours, for ranking; null when there's no way to tell. */
  hours: number | null
  /** What it takes, in player words ("≈ 420 kills", "5 kills · 20 h cooldown"). */
  effort: string
  /** Bazaar characters that have it, in percent (null when unknown). */
  pct: number | null
  /** Current step and the one this item reaches (bestiary / bosstiary). */
  from?: number | null
  to?: number
  loc?: string[]
  img?: string
  note?: string
  /** Bestiary: a very rare creature (no trip can be planned around it). */
  veryRare?: boolean
  /** Animus / Echo: the bestiary entry is complete, so it can drop / spawns more often now. */
  ready?: boolean
}

/** Kills a bestiary step implies (lower bound): stage thresholds; step 0 only means "started". */
function bestiaryKillsAt(kills: [number, number, number], step: number | null): number {
  if (step == null) return 0
  return [1, kills[0], kills[1], kills[1], kills[2]][step] ?? 0
}

export function bestiaryPlan(catalog: Catalog, c: Character): PlanItem[] {
  const out: PlanItem[] = []
  for (const e of catalog.bestiary) {
    if (bestiaryDone(c, e.key)) continue
    const d = asDifficulty(e.difficulty)
    if (!d) continue
    const gain = charmPointsFor(d, e.rare)
    const kills = e.rare ? VERY_RARE_KILLS : BESTIARY_KILLS[d]
    const step = c.bestiary.includes(e.key) ? (c.steps?.bestiary?.[e.key] ?? 0) : null
    const left = Math.max(1, kills[2] - bestiaryKillsAt(kills, step))
    const hours = e.rare ? VERY_RARE_SEARCH_HOURS : TRAVEL_HOURS + (left * SECONDS_PER_KILL[d]) / 3600
    out.push({
      kind: 'bestiary',
      key: e.key,
      name: e.name,
      gain,
      hours,
      effort: e.rare ? msg('plan.killsVeryRare', { n: left }) : `${step != null ? '≈ ' : ''}${msg('plan.kills', { n: left })}`,
      pct: holderPct(catalog, 'bestiary', e),
      from: step,
      to: STEP_MAX.bestiary,
      loc: e.loc,
      img: e.img,
      note: `${d}${e.rare ? msg('plan.veryRareSuffix') : ''}`,
      veryRare: e.rare === true,
    })
  }
  return out
}

/** One item per boss: its next step (the whole road to Mastery is several sessions). */
export function bossPlan(catalog: Catalog, c: Character): PlanItem[] {
  const out: PlanItem[] = []
  for (const e of catalog.bosstiary) {
    const cls = asBossClass(e.class)
    if (!cls) continue
    const step = bossStep(c, e.key)
    const at = step ?? -1
    if (at >= STEP_MAX.bosstiary) continue
    const next = at + 1 === 0 ? 1 : at + 1 // the first points come at Prowess
    const kills = BOSS_KILLS[cls]
    const done = at <= 0 ? Math.max(0, at + 1) : kills[at - 1]!
    const left = Math.max(1, kills[next - 1]! - done)
    const gain = BOSS_STEP_POINTS[cls][next]! - bossPointsAt(cls, Math.max(0, at))
    out.push({
      kind: 'bosstiary',
      key: e.key,
      name: e.name,
      gain,
      hours: left * HOURS_PER_BOSS_KILL[cls],
      effort: `${msg('plan.kills', { n: left })}${cls === 'Bane' ? '' : cls === 'Archfoe' ? ` · ${msg('plan.dailyCooldown')}` : ` · ${msg('plan.longCooldown')}`}`,
      pct: holderPct(catalog, 'bosstiary', e),
      from: step,
      to: next,
      loc: e.loc,
      img: e.img,
      note: cls,
    })
  }
  return out
}

/**
 * Achievements most characters have are the likely quick ones: ranked by points × how common.
 * The other sides of a quest choice the character already made need a quest reset: left out unless
 * `resets`, and then tagged.
 */
export function achievementPlan(catalog: Catalog, c: Character, resets = false): PlanItem[] {
  const have = new Set(c.achievement)
  const blocked = blockedAchievements(catalog, have)
  const open = openChoices(catalog, have)
  const out: PlanItem[] = []
  for (const a of catalog.achievement) {
    if (have.has(a.key) || !a.points) continue
    const block = blocked.get(a.key)
    if (block && !resets) continue
    const choice = open.get(a.key)
    const pct = holderPct(catalog, 'achievement', a)
    out.push({
      kind: 'achievement',
      key: a.key,
      name: a.name,
      gain: a.points,
      hours: null,
      effort: [
        pct != null
          ? msg('plan.pctHaveIt', { pct: pct < 1 ? fmt(pct, { maximumFractionDigits: 1 }) : fmt(Math.round(pct)) })
          : msg('plan.noBazaarData'),
        block ? msg('plan.needsReset', { taken: block.taken.join(msg('common.and')) }) : null,
        choice ? msg('plan.pickOne', { others: choice.others.join(', ') }) : null,
      ]
        .filter(Boolean)
        .join(' · '),
      pct,
      note: block ? msg('plan.questReset') : a.secret ? msg('plan.secret') : undefined,
    })
  }
  return out
}

/** Titles the character doesn't have (ticked or proven by its data). */
export function titlePlan(catalog: Catalog, c: Character, completion: Completion): PlanItem[] {
  const have = ownedTitles(catalog, c, completion.charmPoints)
  return catalog.title
    .filter((t) => !have.has(t.key))
    .map((t) => ({
      kind: 'title' as const,
      key: t.key,
      name: titleName(t, c),
      gain: 1,
      hours: null,
      effort: t.description ?? t.notes ?? '',
      pct: titlePct(catalog, t),
      note: t.permanent ? undefined : msg('plan.canBeLost'),
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** Echo Wardens not yet defeated, biggest bonus first (completed entries spawn them more often). */
export function echoPlan(catalog: Catalog, c: Character): PlanItem[] {
  const have = new Set(c.echo ?? [])
  return catalog.bestiary
    .filter((e) => !have.has(e.key) && echoPointsFor(e.difficulty) > 0)
    .map((e) => ({
      kind: 'echo' as const,
      key: e.key,
      name: e.name,
      gain: echoPointsFor(e.difficulty),
      hours: null,
      effort: bestiaryDone(c, e.key) ? msg('plan.echoReady') : msg('plan.echoNotReady'),
      ready: bestiaryDone(c, e.key),
      pct: null,
      loc: e.loc,
      img: e.img,
      note: e.difficulty ?? undefined,
    }))
}

/** Quest lines not marked as done, most common first (common usually means easy). */
export function questPlan(catalog: Catalog, c: Character): PlanItem[] {
  const have = new Set(c.quest)
  return catalog.quest
    .filter((q) => !have.has(q.key))
    .map((q) => ({
      kind: 'quest' as const,
      key: q.key,
      name: q.name,
      gain: 1,
      hours: null,
      effort:
        [q.level ? msg('plan.level', { level: q.level }) : null, q.premium ? msg('plan.premium') : null].filter(Boolean).join(' · ') ||
        msg('plan.questLine'),
      pct: holderPct(catalog, 'quest', q),
    }))
}

/** What's missing per outfit: the outfit itself and/or its addons, as one item. */
export function outfitPlan(catalog: Catalog, c: Character): PlanItem[] {
  const out: PlanItem[] = []
  for (const o of catalog.outfit) {
    const addons = c.outfit[o.key] ?? (o.default ? 0 : undefined)
    const full = outfitWorth(o, 3)
    const now = outfitWorth(o, addons)
    if (full - now <= 0) continue
    const missing =
      addons == null
        ? o.addonRule === 'none'
          ? msg('plan.outfit')
          : msg('plan.outfitAndAddons')
        : o.addonRule === 'one'
          ? msg('plan.oneAddon')
          : addons === 0
            ? msg('plan.bothAddons')
            : addons === 1
              ? msg('plan.secondAddon')
              : msg('plan.firstAddon')
    out.push({
      kind: 'outfit',
      key: o.key,
      name: o.name,
      gain: full - now,
      hours: null,
      effort: missing,
      pct: outfitPct(catalog, o, undefined),
      from: addons ?? null,
    })
  }
  return out
}

export function mountPlan(catalog: Catalog, c: Character): PlanItem[] {
  const have = new Set(c.mount)
  return catalog.mount
    .filter((m) => !have.has(m.key))
    .map((m) => ({
      kind: 'mount' as const,
      key: m.key,
      name: m.name,
      gain: 1,
      hours: null,
      effort: '',
      pct: holderPct(catalog, 'mount', m),
    }))
}

/**
 * Animus Masteries still to unlock. They drop from creatures whose bestiary entry is complete, so
 * finished entries come first.
 */
export function animusPlan(catalog: Catalog, c: Character): PlanItem[] {
  const have = new Set(c.animus ?? [])
  return catalog.bestiary
    .filter((e) => !have.has(e.key))
    .map((e) => ({
      kind: 'animus' as const,
      key: e.key,
      name: e.name,
      gain: 1,
      hours: null,
      effort: bestiaryDone(c, e.key) ? msg('plan.animusReady') : msg('plan.animusNotReady'),
      ready: bestiaryDone(c, e.key),
      pct: animusPct(catalog, e),
      loc: e.loc,
      img: e.img,
      note: e.difficulty ?? undefined,
    }))
    .sort((a, b) => Number(b.ready) - Number(a.ready) || (b.pct ?? -1) - (a.pct ?? -1))
}

export function titleName(t: TitleEntry, c: Pick<Character, 'sex'>): string {
  return c.sex === 'female' && t.female ? t.female : t.name
}

/** Points per hour, for "best value" ordering (items without an estimate go last). */
export function byValue(a: PlanItem, b: PlanItem): number {
  const va = a.hours ? a.gain / a.hours : -1
  const vb = b.hours ? b.gain / b.hours : -1
  return vb - va || b.gain - a.gain
}

export type HuntingArea = { place: string; items: PlanItem[]; gain: number; hours: number }

/** A place and the listed creatures that live there, with what's left to gain on one trip. */
export type AreaGroup<R> = {
  place: string
  rows: R[]
  /** What's left to gain there (0 when nothing is). */
  gain: number
  /** Rough hours for one trip finishing what's left; null when nothing is. */
  hours: number | null
}

/**
 * Rows grouped by every place TibiaWiki lists for them (a creature can show up under several),
 * keeping their order; places with fewer than `min` rows are left out. Gain and hours count what's
 * left there as one trip; very rare creatures don't count, you can't plan a trip around them.
 */
export function groupByArea<R>(
  rows: R[],
  locOf: (r: R) => string[] | undefined,
  planOf: (r: R) => PlanItem | undefined,
  min = 2,
): AreaGroup<R>[] {
  const by = new Map<string, R[]>()
  for (const r of rows)
    for (const place of locOf(r) ?? []) {
      const list = by.get(place) ?? []
      list.push(r)
      by.set(place, list)
    }
  return [...by]
    .filter(([, list]) => list.length >= min)
    .map(([place, list]) => {
      const left = list.map(planOf).filter((i): i is PlanItem => i != null && !i.veryRare)
      return {
        place,
        rows: list,
        gain: left.reduce((n, i) => n + i.gain, 0),
        hours: left.length
          ? TRAVEL_HOURS + left.reduce((n, i) => n + Math.max(0, (i.hours ?? 0) - TRAVEL_HOURS), 0)
          : null,
      }
    })
}

/**
 * "If I go to X, what can I finish there?": unfinished creatures grouped by every place TibiaWiki
 * lists for them (a creature can show up under several places), one trip per place, best points per
 * hour first. Very rare creatures are left out: you can't plan a trip around them.
 */
export function huntingAreas(items: PlanItem[], min = 2): HuntingArea[] {
  const by = new Map<string, PlanItem[]>()
  for (const it of items) {
    if (it.kind !== 'bestiary' || !it.loc?.length || it.veryRare) continue
    for (const place of it.loc) {
      const list = by.get(place) ?? []
      list.push(it)
      by.set(place, list)
    }
  }
  return [...by]
    .filter(([, list]) => list.length >= min)
    .map(([place, list]) => ({
      place,
      items: list.sort(byValue),
      gain: list.reduce((n, i) => n + i.gain, 0),
      // One trip for the whole area.
      hours: TRAVEL_HOURS + list.reduce((n, i) => n + Math.max(0, (i.hours ?? 0) - TRAVEL_HOURS), 0),
    }))
    .sort((a, b) => b.gain / b.hours - a.gain / a.hours)
}

// ---- titles the data already proves -------------------------------------------------------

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

/** Charm points from finished bestiary entries and Echo Wardens. */
export function charmPointsOf(catalog: Catalog, c: Character): number {
  let n = 0
  for (const key of new Set(c.bestiary)) {
    const e = catalog.index.bestiary.get(key)
    if (e && bestiaryDone(c, key)) n += charmPointsFor(e.difficulty, e.rare)
  }
  for (const key of new Set(c.echo ?? [])) {
    const e = catalog.index.bestiary.get(key)
    if (e) n += echoPointsFor(e.difficulty)
  }
  return n
}

function outfitFull(catalog: Catalog, c: Character, key: string): boolean {
  const o = catalog.index.outfit.get(key)
  return o != null && c.outfit[key] != null && outfitWorth(o, c.outfit[key]) === outfitWorth(o, 3)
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
