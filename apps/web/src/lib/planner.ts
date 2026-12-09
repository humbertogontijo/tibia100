/**
 * The planner: what to do next, ranked by what it adds to the score for the time it takes, and
 * hunting areas that bundle creatures worth doing together.
 */
import {
  BESTIARY_KILLS,
  BOSS_KILLS,
  BOSS_STEP_POINTS,
  VERY_RARE_KILLS,
  asBossClass,
  asDifficulty,
  bossPointsAt,
  creatureCharmPoints,
  creatureEchoPoints,
  type BestiaryDifficulty,
  type BossClass,
} from '@tibia100/shared/completion'
import { STEP_MAX, animusPct, holderPct, titlePct, type Catalog } from '../data/catalog'
import type { Character } from '../data/characters'
import { fmt, t as msg } from '../i18n'
import { outfitPct } from './insights'
import { blockedAchievements, openChoices, outfitExclusions } from './questChoices'
import type { Completion } from './completion'
import { bestiaryDone, bossStep, outfitWorth } from './progress'
import { ownedTitles, titleName } from './titles'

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
export const TRAVEL_HOURS = 0.25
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
    const gain = creatureCharmPoints(e)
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
    .filter((e) => !have.has(e.key) && creatureEchoPoints(e) > 0)
    .map((e) => ({
      kind: 'echo' as const,
      key: e.key,
      name: e.name,
      gain: creatureEchoPoints(e),
      hours: null,
      effort: bestiaryDone(c, e.key) ? msg('plan.echoReady') : msg('plan.echoNotReady'),
      ready: bestiaryDone(c, e.key),
      pct: null,
      loc: e.loc,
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
  const unreachable = new Set(c.unobtainable ?? [])
  // The other side of a quest choice: never this character's (see `outfitExclusions`).
  const { blocked, open } = outfitExclusions(catalog, c)
  for (const o of catalog.outfit) {
    if (unreachable.has(o.key) || blocked.has(o.key)) continue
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
      effort: open.has(o.key) ? `${missing} · ${msg('plan.pickOne', { others: open.get(o.key)!.join(', ') })}` : missing,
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
      note: e.difficulty ?? undefined,
    }))
    .sort((a, b) => Number(b.ready) - Number(a.ready) || (b.pct ?? -1) - (a.pct ?? -1))
}

/** A rough duration: minutes under an hour, else hours. */
export function formatHours(h: number): string {
  if (h < 1) return `${Math.max(5, Math.round((h * 60) / 5) * 5)} min`
  if (h < 10) return `${fmt(h, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} h`
  return `${Math.round(h)} h`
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
