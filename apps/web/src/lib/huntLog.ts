/**
 * The game's Hunting Session Analyser, pasted as text ("Copy to Clipboard"): its kill list read
 * into bestiary and bosstiary progress.
 *
 *   Session data: From 2026-12-08, 14:02:11 to 2026-12-08, 15:10:44
 *   Session: 01:08h
 *   …
 *   Killed Monsters:
 *     123x dragon
 *     1x the old whopper
 *   Looted Items:
 *     …
 *
 * Kills only add: a session's kills go on top of the saved count, and a step never goes down. When a
 * creature is started but its count is unknown, the session can only prove a lower bound, so the
 * step may rise but no count is saved.
 */
import { normalizeLookup, STEP_MAX, type Catalog, type CreatureMetric } from '../data/catalog'
import { setStep, stepOf, type Character } from '../data/characters'
import { bestiaryStepFromKills, bossStepFromKills, killThresholds, minKillsAt } from '../data/characterFile'

export type HuntSession = {
  /** As the game wrote them ("2026-12-08, 14:02:11"); together they identify the session. */
  from: string
  to: string
  kills: { name: string; count: number }[]
}

export type HuntParse = { ok: true; session: HuntSession } | { ok: false; error: 'noSession' | 'noKills' }

const SESSION = /from\s+(\d{4}-\d{2}-\d{2},\s*\d{2}:\d{2}(?::\d{2})?)\s+to\s+(\d{4}-\d{2}-\d{2},\s*\d{2}:\d{2}(?::\d{2})?)/i
const KILL = /^\s*(\d[\d,.]*)x\s+(.+?)\s*$/i

export function parseHuntLog(text: string): HuntParse {
  const lines = text.split(/\r?\n/)
  const at = lines.findIndex((l) => SESSION.test(l))
  if (at < 0) return { ok: false, error: 'noSession' }
  const [, from, to] = lines[at]!.match(SESSION)!
  const kills = new Map<string, number>()
  let inKills = false
  for (const raw of lines.slice(at + 1)) {
    const line = raw.trim()
    if (!line) continue
    if (/^(killed monsters|kills):$/i.test(line)) {
      inKills = true
      continue
    }
    if (/:$/.test(line)) {
      inKills = false
      continue
    }
    if (!inKills) continue
    const m = line.match(KILL)
    if (!m) continue
    const count = Number(m[1]!.replace(/[,.]/g, ''))
    if (count > 0) kills.set(m[2]!, (kills.get(m[2]!) ?? 0) + count)
  }
  if (!kills.size) return { ok: false, error: 'noKills' }
  return { ok: true, session: { from: from!.replace(/\s+/g, ' '), to: to!.replace(/\s+/g, ' '), kills: [...kills].map(([name, count]) => ({ name, count })) } }
}

/** One creature of a session against the character: where it is and where the session takes it. */
export type HuntGain = {
  metric: CreatureMetric
  key: string
  count: number
  before: { step: number | null; kills: number | null }
  /** `kills` null: the saved count was unknown, so only `killsAtLeast` is known. */
  after: { step: number; kills: number | null; killsAtLeast: number }
  /** The step goes up (finishing an entry, or starting one). */
  stepUp: boolean
}

export type HuntPlan = { gains: HuntGain[]; unknown: { name: string; count: number }[] }

/** What the session adds to the character, creature by creature (bestiary first, then bosses). */
export function planHunt(catalog: Catalog, c: Character, s: HuntSession): HuntPlan {
  const gains: HuntGain[] = []
  const unknown: HuntPlan['unknown'] = []
  for (const { name, count } of s.kills) {
    const norm = normalizeLookup(name)
    const metric: CreatureMetric | null = catalog.byName.bestiary.has(norm) ? 'bestiary' : catalog.byName.bosstiary.has(norm) ? 'bosstiary' : null
    const key = metric && catalog.byName[metric].get(norm)
    if (!metric || !key) {
      unknown.push({ name, count })
      continue
    }
    const listed = c[metric].includes(key)
    const step = listed ? (stepOf(c, metric, key) ?? 0) : null
    const saved = c.kills?.[metric]?.[key] ?? null
    // Not started: nothing killed yet, so the count is known (0).
    const base = saved ?? (listed ? null : 0)
    const floor = base ?? (step == null ? 0 : (minKillsAt(catalog, metric, key, step) ?? 0))
    const total = floor + count
    const th = killThresholds(catalog, metric, key)
    const fromKills = th ? (metric === 'bestiary' ? bestiaryStepFromKills(total, th) : bossStepFromKills(total, th)) : metric === 'bestiary' ? 1 : 0
    const next = Math.min(STEP_MAX[metric], Math.max(step ?? -1, fromKills))
    gains.push({
      metric,
      key,
      count,
      before: { step, kills: saved },
      after: { step: next, kills: base == null ? null : total, killsAtLeast: total },
      stepUp: step == null || next > step,
    })
  }
  gains.sort((a, b) => (a.metric === b.metric ? Number(b.stepUp) - Number(a.stepUp) || b.count - a.count : a.metric === 'bestiary' ? -1 : 1))
  return { gains, unknown }
}

/** The character with the picked gains applied. */
export function applyHunt(c: Character, gains: HuntGain[]): Character {
  let next = c
  for (const g of gains) {
    if (g.after.step !== g.before.step) next = setStep(next, g.metric, g.key, g.after.step)
    if (g.after.kills != null)
      next = { ...next, kills: { ...next.kills, [g.metric]: { ...next.kills?.[g.metric], [g.key]: g.after.kills } } }
  }
  return next
}

// ---- sessions already imported (this browser only: a warning, not a lock) ----------------------

const SEEN_KEY = 'ttf.huntSessions.v1'

function readSeen(): Record<string, string[]> {
  try {
    return JSON.parse(localStorage.getItem(SEEN_KEY) ?? '{}') as Record<string, string[]>
  } catch {
    return {}
  }
}

const sessionId = (s: HuntSession) => `${s.from}|${s.to}`

export function wasImported(characterId: string, s: HuntSession): boolean {
  return readSeen()[characterId]?.includes(sessionId(s)) ?? false
}

export function markImported(characterId: string, s: HuntSession): void {
  try {
    const seen = readSeen()
    seen[characterId] = [...(seen[characterId] ?? []).filter((x) => x !== sessionId(s)), sessionId(s)].slice(-200)
    localStorage.setItem(SEEN_KEY, JSON.stringify(seen))
  } catch {
    /* storage unavailable */
  }
}
