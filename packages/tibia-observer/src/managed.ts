/**
 * Rules Tibia100 keeps on the user's Observer account without asking: one mini world change rule
 * and one raid rule per world the user's own Tibia100 characters play on, the event notifications,
 * and an offline training rule for each of those characters that is on the linked account (for
 * the training estimate; see `training.ts`).
 *
 * The user may still edit those rules (in the Observer app or the advanced editor) as long as the
 * edit doesn't take away what Tibia100 relies on: every reconcile re-enables the rule, re-adds every
 * mini world change and sets the raid rule to the world's explored regions and lifts "Off" to "In app". Names and app-vs-push are theirs.
 */
import { EVENT_FIELDS, RAID_FIELDS, ruleNameProblem, TRAINING_FIELDS, type RuleLimits, type TrainingField } from './rules'
import type {
  CharacterData,
  DynamicClientSettings,
  ExploredAreaData,
  MiniWorldChangeNotificationRule,
  NotificationSettings,
  OfflineTrainingNotificationRule,
  RaidNotificationRule,
  UserSettings,
} from './types'

/** A character saved on the Tibia100 site (the site sends these to the engine). */
export type SiteCharacter = { name: string; world: string }

export type WatchSource = 'site' | 'account'

export type WatchedWorld = {
  world: string
  sources: WatchSource[]
  characters: string[]
}

/** What the engine last did about managed rules; shown in the UI. */
export type WatchStatus = {
  worlds: WatchedWorld[]
  /** Worlds that have a managed rule of each kind. */
  mwc: string[]
  raid: string[]
  /** Worlds left out because the account has no free rule slot of that kind. */
  skipped: { mwc: string[]; raid: string[] }
  /** Characters with a managed offline training rule, and ones left out for want of a slot. */
  training?: string[]
  trainingSkipped?: string[]
  syncedAt: string | null
  error: string | null
}

export const MANAGED_RULE_PREFIX = 'Tibia100'
const EMPTY_GUID = '00000000-0000-0000-0000-000000000000'

const ON: NotificationSettings = 'appNotifications'
const key = (world: string | undefined) => (world ?? '').trim().toLowerCase()
const floor = (v: NotificationSettings | undefined): NotificationSettings => (!v || v === 'none' ? ON : v)
const RANK: Record<NotificationSettings, number> = { none: 0, appNotifications: 1, appAndPushNotifications: 2 }
const strongest = (a: NotificationSettings | undefined, b: NotificationSettings | undefined) =>
  RANK[a ?? 'none'] >= RANK[b ?? 'none'] ? (a ?? 'none') : (b ?? 'none')
const union = (a: number[] | undefined, b: number[]) => [...new Set([...(a ?? []), ...b])].sort((x, y) => x - y)

/**
 * Worlds to watch, most important first: the worlds of the user's own Tibia100 characters, in the
 * order given (the site sends the most recently updated first). Characters only on the linked
 * account don't add worlds; they only lend Observer's spelling and mark the world as on the account.
 */
export function watchedWorlds(site: SiteCharacter[], account: CharacterData[]): WatchedWorld[] {
  const out = new Map<string, WatchedWorld>()
  for (const c of site) {
    const k = key(c.world)
    if (!k) continue
    const w = out.get(k) ?? { world: c.world.trim(), sources: ['site'], characters: [] }
    if (!w.characters.includes(c.name)) w.characters.push(c.name)
    out.set(k, w)
  }
  for (const c of account) {
    const w = out.get(key(c.world))
    if (!w) continue
    // Observer spells world names canonically; prefer its spelling.
    w.world = c.world.trim()
    if (!w.sources.includes('account')) w.sources.push('account')
  }
  return [...out.values()]
}

export function managedRuleName(world: string, limits: DynamicClientSettings | null): string {
  const name = `${MANAGED_RULE_PREFIX} ${world}`
  return ruleNameProblem(name, limits) ? MANAGED_RULE_PREFIX : name
}

export type ReconcileInput = {
  settings: UserSettings
  /** Worlds to watch, most important first. */
  worlds: string[]
  /** Rule ids Tibia100 created earlier; only these are removed when their world stops being watched. */
  created: string[]
  /** Every mini world change id (`/MiniWorldChanges/GetMiniWorldChanges`). */
  mwcIds: number[]
  /**
   * Each world's explored raid regions (`/Area/ExploredAreas`). Observer marks a raid rule invalid
   * (`/Account/invalidRuleGuids`) and never fires it when it lists a region the world hasn't explored.
   */
  explored: ExploredAreaData[]
  limits: RuleLimits
  clientLimits?: DynamicClientSettings | null
  newId?: () => string
  /** The site's own characters that are on the linked account, most important first. */
  trainingCharacters?: TrainingCharacter[]
}

/** A site character found on the linked account. */
export type TrainingCharacter = { characterId: number; name: string }

/**
 * The training thresholds a managed rule keeps on: enough reports to estimate the pool between
 * them (6 h and full on the way up; 6 h, 1 h and empty on the way down) without a notification
 * every half hour.
 */
export const MANAGED_TRAINING_FIELDS: TrainingField[] = ['sixHoursAscending', 'poolFull', 'sixHoursDescending', 'oneHourDescending', 'poolEmpty']

/** How a managed training rule is remembered in `created` (training rules have no rule id). */
export const trainingRuleMark = (characterId: number | string | undefined) => `training:${characterId}`

/** The site characters (by name, in site order) found among the account's characters. */
export function trainingCharacters(site: SiteCharacter[], account: CharacterData[]): TrainingCharacter[] {
  const out: TrainingCharacter[] = []
  for (const c of site) {
    const a = account.find((x) => x.name.trim().toLowerCase() === c.name.trim().toLowerCase())
    if (a && !out.some((o) => o.characterId === a.characterId)) out.push({ characterId: a.characterId, name: a.name })
  }
  return out
}

export type ReconcileResult = {
  settings: UserSettings
  created: string[]
  mwc: string[]
  raid: string[]
  skipped: { mwc: string[]; raid: string[] }
  training: string[]
  trainingSkipped: string[]
  changed: boolean
}

type Rule = { ruleId?: string; world?: string }

/**
 * Shared shape of the per-world pass: drop rules we created for worlds no longer watched, fold
 * duplicates of a watched world into its first rule, enforce, and create what's missing while
 * there is room.
 */
function reconcileList<R extends Rule>(
  rules: R[],
  worlds: string[],
  created: Set<string>,
  limit: number,
  merge: (keep: R, extra: R) => R,
  enforce: (rule: R) => R,
  make: (world: string) => R,
): { rules: R[]; watching: string[]; skipped: string[]; made: string[] } {
  const wanted = new Set(worlds.map(key))
  let list = rules.filter((r) => !(r.ruleId && created.has(r.ruleId) && !wanted.has(key(r.world))))

  const first = new Map<string, number>()
  const folded: R[] = []
  for (const r of list) {
    const k = key(r.world)
    if (!wanted.has(k)) {
      folded.push(r)
      continue
    }
    const at = first.get(k)
    if (at == null) {
      first.set(k, folded.length)
      folded.push(r)
    } else {
      folded[at] = merge(folded[at]!, r)
    }
  }
  list = folded

  const watching: string[] = []
  const skipped: string[] = []
  const made: string[] = []
  for (const world of worlds) {
    const at = list.findIndex((r) => key(r.world) === key(world))
    if (at >= 0) {
      list[at] = enforce(list[at]!)
      watching.push(world)
    } else if (list.length < limit) {
      const r = enforce(make(world))
      list.push(r)
      if (r.ruleId) made.push(r.ruleId)
      watching.push(world)
    } else {
      skipped.push(world)
    }
  }
  return { rules: list, watching, skipped, made }
}

export function reconcileManagedRules(input: ReconcileInput): ReconcileResult {
  const { settings, worlds, mwcIds, limits } = input
  const regionsOf = (world: string | undefined) =>
    [...new Set(input.explored.find((e) => key(e.world) === key(world))?.exploredAreas.map((a) => a.areaId) ?? [])].sort((a, b) => a - b)
  const newId = input.newId ?? (() => crypto.randomUUID())
  const created = new Set(input.created)
  const name = (world: string) => managedRuleName(world, input.clientLimits ?? null)

  const mwc = reconcileList<MiniWorldChangeNotificationRule>(
    settings.miniWorldChangeNotificationRules ?? [],
    worlds,
    created,
    limits.mwc,
    (keep, extra) => ({
      ...keep,
      miniworldChanges: union(keep.miniworldChanges, extra.miniworldChanges ?? []),
      notifications: strongest(keep.notifications, extra.notifications),
    }),
    (r) => ({ ...r, isEnabled: true, miniworldChanges: union(r.miniworldChanges, mwcIds), notifications: floor(r.notifications) }),
    (world) => ({ ruleId: newId(), ruleName: name(world), isEnabled: true, world, miniworldChanges: [], notifications: ON }),
  )

  const raidFloor = (r: RaidNotificationRule) =>
    Object.fromEntries(RAID_FIELDS.map(([k]) => [k, floor(r[k])])) as Pick<RaidNotificationRule, (typeof RAID_FIELDS)[number][0]>
  const raid = reconcileList<RaidNotificationRule>(
    settings.raidNotificationRules ?? [],
    worlds,
    created,
    limits.raid,
    (keep, extra) => ({
      ...keep,
      regionIds: union(keep.regionIds, extra.regionIds ?? []),
      ...Object.fromEntries(RAID_FIELDS.map(([k]) => [k, strongest(keep[k], extra[k])])),
    }),
    // Exactly the explored regions: every one Observer accepts, and none it would reject.
    (r) => ({ ...r, isEnabled: true, regionIds: regionsOf(r.world), ...raidFloor(r) }),
    (world) => ({ ruleId: newId(), ruleName: name(world), isEnabled: true, world, regionIds: [] }),
  )

  const training = reconcileTraining(settings.offlineTrainingNotificationRules ?? [], input.trainingCharacters ?? [], created, limits.training, name, newId)

  const events = { ...settings.eventNotificationRule }
  for (const [k] of EVENT_FIELDS) events[k] = floor(events[k])

  const next: UserSettings = {
    ...settings,
    miniWorldChangeNotificationRules: mwc.rules,
    raidNotificationRules: raid.rules,
    offlineTrainingNotificationRules: training.rules,
    eventNotificationRule: events,
  }
  const stillThere = new Set([
    ...[...mwc.rules, ...raid.rules].map((r) => r.ruleId).filter((id): id is string => !!id),
    ...training.rules.map((r) => trainingRuleMark(r.characterId)),
  ])
  return {
    settings: next,
    created: [...new Set([...input.created.filter((id) => stillThere.has(id)), ...mwc.made, ...raid.made, ...training.made])],
    mwc: mwc.watching,
    raid: raid.watching,
    skipped: { mwc: mwc.skipped, raid: raid.skipped },
    training: training.watching,
    trainingSkipped: training.skipped,
    changed: JSON.stringify(next) !== JSON.stringify(settings),
  }
}

/**
 * One offline training rule per character: drop the ones we created for characters no longer
 * wanted, fold duplicates, keep the estimate's thresholds on, and add rules while there is room.
 */
function reconcileTraining(
  rules: OfflineTrainingNotificationRule[],
  chars: TrainingCharacter[],
  created: Set<string>,
  limit: number,
  name: (character: string) => string,
  newId: () => string,
): { rules: OfflineTrainingNotificationRule[]; watching: string[]; skipped: string[]; made: string[] } {
  const id = (r: { characterId?: number | string }) => String(r.characterId ?? '')
  const wanted = new Set(chars.map((c) => String(c.characterId)))
  const list: OfflineTrainingNotificationRule[] = []
  for (const r of rules) {
    if (created.has(trainingRuleMark(r.characterId)) && !wanted.has(id(r))) continue
    const at = wanted.has(id(r)) ? list.findIndex((x) => id(x) === id(r)) : -1
    if (at < 0) list.push(r)
    else {
      const keep = list[at]!
      list[at] = { ...keep, ...Object.fromEntries(MANAGED_TRAINING_FIELDS.map((k) => [k, strongest(keep[k], r[k])])) }
    }
  }
  // Observer refuses a training rule without a name, and stores one without an id or
  // `isEnabled` as disabled under the empty GUID.
  const enforce = (r: OfflineTrainingNotificationRule): OfflineTrainingNotificationRule => ({
    ...r,
    ruleId: r.ruleId && r.ruleId !== EMPTY_GUID ? r.ruleId : newId(),
    ruleName: r.ruleName?.trim() ? r.ruleName : name(r.characterName ?? ''),
    isEnabled: true,
    ...Object.fromEntries(MANAGED_TRAINING_FIELDS.map((k) => [k, floor(r[k])])),
  })
  const watching: string[] = []
  const skipped: string[] = []
  const made: string[] = []
  for (const c of chars) {
    const at = list.findIndex((r) => id(r) === String(c.characterId))
    if (at >= 0) {
      list[at] = enforce(list[at]!)
      watching.push(c.name)
    } else if (list.length < limit) {
      const off = Object.fromEntries(TRAINING_FIELDS.map(([k]) => [k, 'none' as NotificationSettings]))
      list.push(enforce({ ...off, characterId: c.characterId, characterName: c.name }))
      made.push(trainingRuleMark(c.characterId))
      watching.push(c.name)
    } else {
      skipped.push(c.name)
    }
  }
  return { rules: list, watching, skipped, made }
}

/** Whether a rule for `world` is one Tibia100 keeps (its watched fields are locked in the editor). */
export function isManagedWorld(watch: WatchStatus | null | undefined, kind: 'mwc' | 'raid', world: string | undefined): boolean {
  return !!watch?.[kind].some((w) => key(w) === key(world))
}
