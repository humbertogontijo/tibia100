/**
 * Rules Tibia100 keeps on the user's Observer account without asking: one mini world change rule
 * and one raid rule per world the user's own Tibia100 characters play on, plus the event notifications.
 *
 * The user may still edit those rules (in the Observer app or the advanced editor) as long as the
 * edit doesn't take away what Tibia100 relies on: every reconcile re-enables the rule, re-adds every
 * mini world change / raid region and lifts "Off" to "In app". Names and app-vs-push are theirs.
 */
import { EVENT_FIELDS, RAID_FIELDS, ruleNameProblem, type RuleLimits } from './rules'
import type {
  CharacterData,
  DynamicClientSettings,
  MiniWorldChangeNotificationRule,
  NotificationSettings,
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
  syncedAt: string | null
  error: string | null
}

export const MANAGED_RULE_PREFIX = 'Tibia100'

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
  /** Every raid region id (`/Area/GetAreaData`). */
  areaIds: number[]
  limits: RuleLimits
  clientLimits?: DynamicClientSettings | null
  newId?: () => string
}

export type ReconcileResult = {
  settings: UserSettings
  created: string[]
  mwc: string[]
  raid: string[]
  skipped: { mwc: string[]; raid: string[] }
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
  const { settings, worlds, mwcIds, areaIds, limits } = input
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
    (r) => ({ ...r, regionIds: union(r.regionIds, areaIds), ...raidFloor(r) }),
    (world) => ({ ruleId: newId(), ruleName: name(world), world, regionIds: [] }),
  )

  const events = { ...settings.eventNotificationRule }
  for (const [k] of EVENT_FIELDS) events[k] = floor(events[k])

  const next: UserSettings = {
    ...settings,
    miniWorldChangeNotificationRules: mwc.rules,
    raidNotificationRules: raid.rules,
    eventNotificationRule: events,
  }
  const stillThere = new Set(
    [...mwc.rules, ...raid.rules].map((r) => r.ruleId).filter((id): id is string => !!id),
  )
  return {
    settings: next,
    created: [...new Set([...input.created.filter((id) => stillThere.has(id)), ...mwc.made, ...raid.made])],
    mwc: mwc.watching,
    raid: raid.watching,
    skipped: { mwc: mwc.skipped, raid: raid.skipped },
    changed: JSON.stringify(next) !== JSON.stringify(settings),
  }
}

/** Whether a rule for `world` is one Tibia100 keeps (its watched fields are locked in the editor). */
export function isManagedWorld(watch: WatchStatus | null | undefined, kind: 'mwc' | 'raid', world: string | undefined): boolean {
  return !!watch?.[kind].some((w) => key(w) === key(world))
}
