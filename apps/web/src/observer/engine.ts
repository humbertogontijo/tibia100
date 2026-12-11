/**
 * Tibia Observer in the site itself, running in the page. Observer calls go through a proxy
 * (observer.tibia.com sends no CORS headers): Tibia100's (apps/proxy), or the player's own copy of
 * it (./proxy). The session lives in this browser's localStorage and never reaches our servers
 * beyond passing through the proxy.
 *
 * One open tab polls (Web Locks elect it); every tab hears about changes through `storage` events.
 * Nothing polls while no Tibia100 tab is open.
 *
 * Linked, the poll is the account's `/Account/allNotifications`, merged with the world facts other
 * players' Observer shared today on Nostr (`nostr/`) about the site's worlds (their rules, their
 * explored regions); those items carry `shared: true`. And the player can share theirs (each kind
 * opt-in). Not linked, the poll is only those shared facts, in the same shape. Pages read either as
 * `live`.
 */
import {
  BridgeError,
  ObserverHttpError,
  latestTrainingReports,
  loginStatusMessage,
  loginWithAppToken,
  normalizeAppToken,
  normalizeUserSettings,
  observerCall,
  parseAreaData,
  parseBoosted,
  parseExploredAreas,
  reconcileManagedRules,
  ruleLimits,
  trainingCharacters,
  watchedWorlds,
  nextRaidStageMs,
  worldActivity,
  type AccountData,
  type AllNotifications,
  type EventNotification,
  type MiniWorldChangeNotification,
  type RaidAnnouncementNotification,
  type WorldActivity,
  type BridgeRequest,
  type BridgeSend,
  type DynamicClientSettings,
  type LoginResult,
  type OfflineTrainingData,
  type FetchLike,
  type ObserverEndpointKey,
  type ObserverLiveData,
  type ObserverResource,
  type ObserverState,
  type SiteCharacter,
  type UserSettings,
  type WatchStatus,
} from '@tibia100/tibia-observer'
import { publishFactsLater, sharedFacts } from '../nostr/hooks'
import { PROXY_URL } from '../lib/workers'
import { t } from '../i18n'
import { normalizeProxyUrl } from './proxy'

const UPSTREAM = 'https://observer.tibia.com'
const STORAGE_KEY = 'tibia100:observer'
const POLL_LOCK = 'tibia100:observer-poll'
/** Account/login hands out a fresh bearer; do it well before any plausible expiry. */
const REFRESH_EVERY_MS = 12 * 60 * 60_000
/** A site visit re-syncs when the last sync is older than this, even if its characters didn't change. */
const RESYNC_AFTER_MS = 30 * 60_000
/** How often the polling tab asks Observer what is active. */
const POLL_EVERY_MS = 60_000
/** After failures in a row, wait twice as long each time, up to this. */
const MAX_BACKOFF_MS = 15 * 60_000
/**
 * A known raid's next stage is due at a known second (see `nextRaidStageMs`): poll this long after
 * it as well, so it shows (and sounds) then rather than up to a minute later.
 */
const STAGE_GRACE_MS = 3_000

type Session = { bearerToken: string; linkedAt: string; refreshedAt: string; expired: boolean }
type Cache = { accounts: AccountData[]; settings: UserSettings | null; limits: DynamicClientSettings | null }
type Stored = {
  session?: Session
  cache?: Cache
  /** `failures`: failed polls in a row, for the backoff (see `nextPollMs`). */
  lastPoll?: { at: string; error: string | null; failures?: number }
  siteCharacters?: SiteCharacter[]
  /** Observer rule ids Tibia100 created (removed again when their world stops being watched). */
  managedRuleIds?: string[]
  watch?: WatchStatus
  advanced?: boolean
  /** The last `/Account/allNotifications` answer; pages read this instead of calling Observer. */
  live?: ObserverLiveData
  /** Raids and mini world changes seen on watched worlds, kept a few days (Observer has no history). */
  activityLog?: ActivityLogEntry[]
  /** The newest offline training report per vocation (Observer drops them after a while). */
  training?: OfflineTrainingData[]
  /** Each raid type's first broadcast, by `raidTypeId` (`/Raids/RaidTypeInformation`; they don't change). */
  raidTypes?: Record<string, string>
  /** The player's own proxy (an origin), used instead of Tibia100's. Unlinking keeps it. */
  proxyUrl?: string
}

/** A raid or mini world change on a watched world, as polls saw it come and go. */
export type ActivityLogEntry = WorldActivity & { world: string; firstSeen: string; lastSeen: string }

const LOG_KEEP_MS = 4 * 24 * 3600_000
const LOG_MAX = 400

/** Fold one poll's answer into the log: new items start, ones still active get a fresh `lastSeen`. */
function logActivity(log: ActivityLogEntry[], all: AllNotifications, worlds: string[], at: string): ActivityLogEntry[] {
  const byKey = new Map(log.map((e) => [`${e.world.toLowerCase()}|${e.key}`, e]))
  for (const world of worlds) {
    for (const a of worldActivity(all, world)) {
      if (a.kind === 'event') continue
      // A raid's key doesn't change from announced to started; keep its start time once known.
      const k = `${world.toLowerCase()}|${a.key}`
      const prev = byKey.get(k)
      byKey.set(k, prev ? { ...prev, ...a, startsAt: a.startsAt ?? prev.startsAt, lastSeen: at } : { ...a, world, firstSeen: at, lastSeen: at })
    }
  }
  const cutoff = Date.parse(at) - LOG_KEEP_MS
  return [...byKey.values()]
    .filter((e) => Date.parse(e.lastSeen) >= cutoff)
    .sort((a, b) => b.firstSeen.localeCompare(a.firstSeen))
    .slice(0, LOG_MAX)
}

/** What polls have seen on the watched worlds lately, newest first. */
export function readActivityLog(): ActivityLogEntry[] {
  return store.get().activityLog ?? []
}


const EMPTY_WATCH: WatchStatus = { worlds: [], mwc: [], raid: [], skipped: { mwc: [], raid: [] }, syncedAt: null, error: null }

// ---- storage and change events --------------------------------------------------------------

const changeListeners = new Set<(keys: string[]) => void>()

function emit(keys: string[]) {
  for (const fn of changeListeners) fn(keys)
}

const store = {
  get(): Stored {
    try {
      return (JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Stored) ?? {}
    } catch {
      return {}
    }
  },
  set(patch: Partial<Stored>) {
    const next = { ...store.get(), ...patch }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {
      /* storage full or blocked: this tab keeps working, it just won't remember */
    }
    emit(Object.keys(patch))
  },
  remove(keys: (keyof Stored)[]) {
    const next = store.get()
    for (const k of keys) delete next[k]
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {
      /* see set */
    }
    emit(keys)
  },
}

/** Run `fn` whenever Observer data changes, in this tab or another one. */
export function onObserverChange(fn: (keys: string[]) => void): () => void {
  changeListeners.add(fn)
  return () => changeListeners.delete(fn)
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY || e.key === null) emit(['*'])
  })
}

// ---- Observer calls through the proxy --------------------------------------------------------

/** The worlds shared facts are read for: the site's characters' and the watched ones. */
function logWorlds(s: Stored): string[] {
  const worlds = [...(s.siteCharacters ?? []).map((c) => c.world), ...(s.watch?.worlds ?? []).map((w) => w.world)]
  return [...new Set(worlds.map((w) => w.trim()).filter(Boolean))].sort().slice(0, 20)
}

/** The proxy in use: the player's own when one is set (and still a valid address), else Tibia100's. */
const ownProxy = (s: Stored) => (s.proxyUrl ? normalizeProxyUrl(s.proxyUrl) : null)

const viaProxy: FetchLike = (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  const proxy = ownProxy(store.get()) ?? PROXY_URL
  return fetch(url.startsWith(UPSTREAM) ? proxy + url.slice(UPSTREAM.length) : url, init)
}

const low = (v: string) => v.trim().toLowerCase()
const mwcKey = (m: MiniWorldChangeNotification) => `${low(m.world)}|${low(m.title)}`
const raidKey = (r: RaidAnnouncementNotification) => `${low(r.worldName)}|${r.raidId}|${r.category ?? ''}|${r.subareaName ?? ''}`
const eventKey = (e: EventNotification) => low(`${e.eventTitle ?? ''}|${e.eventSubtitle ?? ''}`)

/** `all` with the shared facts it doesn't have yet (the account's own win). */
function withShared(all: AllNotifications, shared: Awaited<ReturnType<typeof sharedFacts>>): AllNotifications {
  const mwcs = new Set((all.miniWorldChanges ?? []).map(mwcKey))
  const raids = new Set((all.raidAnnouncements ?? []).map(raidKey))
  const known = new Set((all.events ?? []).map(eventKey))
  const miniWorldChanges = shared.miniWorldChanges.filter((m) => !mwcs.has(mwcKey(m)))
  const raidAnnouncements = shared.raidAnnouncements.filter((r) => !raids.has(raidKey(r)))
  const events = shared.events.filter((e) => !known.has(eventKey(e)))
  if (!miniWorldChanges.length && !raidAnnouncements.length && !events.length) return all
  return {
    ...all,
    events: [...(all.events ?? []), ...events],
    miniWorldChanges: [...(all.miniWorldChanges ?? []), ...miniWorldChanges],
    raidAnnouncements: [...(all.raidAnnouncements ?? []), ...raidAnnouncements],
  }
}

/** Without an account: today's world facts other players shared, as Observer's answer. */
async function sharedNotifications(s: Stored): Promise<AllNotifications> {
  const part = await sharedFacts(logWorlds(s))
  // Started raids' first broadcasts this browser already knows (looking them up needs an account).
  const known = s.raidTypes ?? {}
  return {
    news: { newsNotifications: [], newsTickerNotifications: [] },
    forumActions: [],
    characterBazaarNotification: [],
    miscNotifications: { offlineTrainingData: [], houseAuctionData: [], houseOwnerChangedData: [] },
    communityManagementTrackerNotifications: [],
    events: part.events,
    raidAnnouncements: part.raidAnnouncements.map((r) => (r.raidTypeId && known[r.raidTypeId] ? { ...r, startMessage: known[r.raidTypeId] } : r)),
    miniWorldChanges: part.miniWorldChanges,
  }
}

type CallOpts<K extends ObserverEndpointKey> = Omit<NonNullable<Parameters<typeof observerCall<K>>[1]>, 'fetchImpl'>
const call = <K extends ObserverEndpointKey>(key: K, opts: CallOpts<K> = {} as CallOpts<K>) =>
  observerCall(key, { ...opts, fetchImpl: viaProxy })

function state(): ObserverState {
  const s = store.get()
  return {
    linked: !!s.session,
    expired: !!s.session?.expired,
    linkedAt: s.session?.linkedAt ?? null,
    refreshedAt: s.session?.refreshedAt ?? null,
    accounts: s.cache?.accounts ?? [],
    settings: s.cache?.settings ?? null,
    limits: s.cache?.limits ?? null,
    lastPoll: s.lastPoll ?? null,
    watch: s.watch ?? EMPTY_WATCH,
    advanced: !!s.advanced,
    training: s.training ?? [],
    proxy: { url: ownProxy(s) ?? PROXY_URL, own: !!ownProxy(s) },
  }
}

/** Run an authenticated call; 401/403 mark the session expired. */
async function withBearer<T>(fn: (bearerToken: string) => Promise<T>): Promise<T> {
  const { session } = store.get()
  if (!session) throw new BridgeError(t('eng.linkFirst'), 'notLinked')
  if (session.expired) throw new BridgeError(t('eng.expired'), 'expired')
  try {
    return await fn(session.bearerToken)
  } catch (err) {
    if (err instanceof ObserverHttpError && err.unauthorized) {
      // Only if it is still this token: a re-link meanwhile (this tab or another) stays linked.
      const now = store.get().session
      if (now?.bearerToken === session.bearerToken) store.set({ session: { ...now, expired: true } })
      throw new BridgeError(t('eng.expired'), 'expired')
    }
    throw err
  }
}

async function fetchLimits(): Promise<DynamicClientSettings | null> {
  try {
    return (await call('status')).dynamicClientSettings ?? null
  } catch {
    return null
  }
}

async function saveLogin(login: LoginResult, linkedAt?: string) {
  const now = new Date().toISOString()
  const limits = await fetchLimits()
  const prev = store.get()
  store.set({
    session: { bearerToken: login.bearerToken!, linkedAt: linkedAt ?? now, refreshedAt: now, expired: false },
    cache: {
      accounts: login.accounts ?? prev.cache?.accounts ?? [],
      settings: login.userSettings ?? prev.cache?.settings ?? null,
      limits: limits ?? prev.cache?.limits ?? null,
    },
  })
}

async function refresh() {
  const { session } = store.get()
  if (!session || session.expired) return
  const login = await withBearer((bearerToken) => call('accountLogin', { bearerToken }))
  if (login.status !== 'success' || !login.bearerToken) throw new BridgeError(loginStatusMessage(login.status), 'loginFailed')
  await saveLogin(login, session.linkedAt)
}

// ---- managed rules ---------------------------------------------------------------------------

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err))
let syncing: Promise<void> = Promise.resolve()

/**
 * Keep one mini world change rule and one raid rule per watched world (the worlds of the site's own
 * characters) and the event notifications on. With `base`, those are the settings the
 * user just edited: enforce on them and store them. Without, fetch the account's current settings
 * first and only write when something has to change. Runs one at a time.
 */
function syncManaged(base?: UserSettings): Promise<void> {
  const run = async () => {
    const start = store.get()
    if (!start.session || start.session.expired) return
    try {
      // Login hands back the account's current settings, including edits made in the Observer app.
      if (!base) await refresh()
      const s = store.get()
      await withBearer(async (bearerToken) => {
        const [account, catalog, explored] = await Promise.all([
          call('accountCharacters', { bearerToken }),
          call('miniWorldChangesGet', { bearerToken }),
          call('areaExploredAreas', { bearerToken }).then(parseExploredAreas),
        ])
        const mwcIds = (catalog ?? []).map((m) => m.id)
        if (!mwcIds.length || !explored.length) throw new Error('Observer did not send its mini world change or explored region lists.')
        const worlds = watchedWorlds(s.siteCharacters ?? [], account ?? [])
        const limits = s.cache?.limits ?? null
        const plan = reconcileManagedRules({
          settings: normalizeUserSettings(base ?? s.cache?.settings),
          worlds: worlds.map((w) => w.world),
          created: s.managedRuleIds ?? [],
          mwcIds,
          explored,
          limits: ruleLimits(limits),
          clientLimits: limits,
          trainingCharacters: trainingCharacters(s.siteCharacters ?? [], account ?? []),
        })
        let settings = plan.settings
        if (plan.changed || base) {
          settings = (await call('settingsStoreUserSettings', { bearerToken, body: { ...settings, appSetupCompleted: true } })) ?? settings
        }
        const latest = store.get()
        store.set({
          cache: { accounts: [], limits: null, ...latest.cache, settings },
          managedRuleIds: plan.created,
          watch: {
            worlds,
            mwc: plan.mwc,
            raid: plan.raid,
            skipped: plan.skipped,
            training: plan.training,
            trainingSkipped: plan.trainingSkipped,
            syncedAt: new Date().toISOString(),
            error: null,
          },
        })
        // New or widened rules can match things right away; don't wait for the next poll.
        if (plan.changed) void poll()
      })
    } catch (err) {
      const latest = store.get()
      store.set({ watch: { ...EMPTY_WATCH, ...latest.watch, error: errorText(err) } })
      if (base) throw err
    }
  }
  const next = syncing.catch(() => {}).then(run)
  syncing = next.catch(() => {})
  return next
}

const sameCharacters = (a: SiteCharacter[] | undefined, b: SiteCharacter[]) =>
  JSON.stringify((a ?? []).map((c) => [c.name, c.world])) === JSON.stringify(b.map((c) => [c.name, c.world]))

let polling: Promise<void> | null = null

/**
 * `all` with each started raid's first broadcast (`startMessage`), which says which raid it is.
 * Looks up the raid types it hasn't seen before; a failed lookup just leaves them out this time.
 */
async function withRaidMessages(all: AllNotifications, known: Record<string, string>, bearerToken: string) {
  const raids = all.raidAnnouncements ?? []
  const ids = [...new Set(raids.map((r) => Number(r.raidTypeId)).filter((id) => id > 0 && known[id] == null))]
  let raidTypes = known
  if (ids.length) {
    try {
      const info = (await call('raidsRaidTypeInformation', { bearerToken, body: { ids } })) ?? []
      const got = info.filter((i) => i.startMessage).map((i) => [String(i.raidTypeId), i.startMessage!] as const)
      if (got.length) raidTypes = { ...known, ...Object.fromEntries(got) }
    } catch {
      // Next poll tries again.
    }
  }
  const raidAnnouncements = raids.map((r) => {
    const msg = r.raidTypeId ? raidTypes[r.raidTypeId] : undefined
    return msg ? { ...r, startMessage: msg } : r
  })
  return { all: { ...all, raidAnnouncements }, raidTypes }
}

const linkedNow = <S extends Pick<Stored, 'session'>>(s: S): s is S & { session: Session } => !!s.session && !s.session.expired

/**
 * When the next poll is due: a minute after the last (linked or not), and after failures
 * twice as long each time up to MAX_BACKOFF_MS, so an outage (Observer's, the Worker's) costs a
 * request now and then rather than a burst.
 */
export function nextPollMs(s: Pick<Stored, 'lastPoll'>): number {
  const last = Date.parse(s.lastPoll?.at ?? '')
  if (!last) return 0
  const every = POLL_EVERY_MS
  const failures = s.lastPoll?.error ? Math.max(1, s.lastPoll.failures ?? 1) : 0
  return last + (failures ? Math.min(every * 2 ** (failures - 1), MAX_BACKOFF_MS) : every)
}

const failed = (s: Stored, err: unknown) => ({
  lastPoll: { at: new Date().toISOString(), error: errorText(err), failures: (s.lastPoll?.error ? (s.lastPoll.failures ?? 1) : 0) + 1 },
})

function poll(): Promise<void> {
  polling ??= (async () => {
    const s = store.get()
    if (!s.session || s.session.expired) {
      try {
        const all = await sharedNotifications(s)
        const at = new Date().toISOString()
        const live = JSON.stringify(all) === JSON.stringify(s.live?.all) ? {} : { live: { all, at } }
        store.set({ lastPoll: { at, error: null }, ...live })
      } catch (err) {
        store.set(failed(s, err))
      }
      return
    }
    try {
      const knownTypes = s.raidTypes ?? {}
      const { all: own, raidTypes } = await withBearer(async (bearerToken) =>
        withRaidMessages(await call('accountAllNotifications', { bearerToken }), knownTypes, bearerToken),
      )
      // Only the account's own facts are shared (each kind as the player chose), never what others shared.
      publishFactsLater(own, logWorlds(s))
      const all = withShared(own, await sharedFacts(logWorlds(s)).catch(() => ({ miniWorldChanges: [], raidAnnouncements: [], events: [] })))
      const at = new Date().toISOString()
      // Folded into what is stored now, not what was there before the call: a sync or another
      // tab may have written meanwhile.
      const cur = store.get()
      // Only rewrite `live` when it changed: pages listen for that key to refresh.
      const live = JSON.stringify(all) === JSON.stringify(cur.live?.all) ? {} : { live: { all, at } }
      const worlds = (cur.watch?.worlds ?? []).map((w) => w.world)
      const activityLog = logActivity(cur.activityLog ?? [], all, worlds, at)
      const reports = all.miscNotifications?.offlineTrainingData ?? []
      const training = reports.length ? { training: latestTrainingReports(cur.training ?? [], reports) } : {}
      // `withRaidMessages` hands `knownTypes` back when it learned nothing new.
      const types = raidTypes === knownTypes ? {} : { raidTypes: { ...cur.raidTypes, ...raidTypes } }
      store.set({ lastPoll: { at, error: null }, activityLog, ...live, ...training, ...types })
    } catch (err) {
      store.set(failed(s, err))
    }
  })().finally(() => {
    polling = null
    planStagePoll()
    if (pollAgain) {
      pollAgain = false
      void poll()
    }
  })
  return polling
}

let pollAgain = false

/** `all` without what other players shared (what a poll merged in), so it can be merged again. */
const ownOnly = (all: AllNotifications): AllNotifications => ({
  ...all,
  events: (all.events ?? []).filter((e) => !e.shared),
  miniWorldChanges: (all.miniWorldChanges ?? []).filter((m) => !m.shared),
  raidAnnouncements: (all.raidAnnouncements ?? []).filter((r) => !r.shared),
})

/**
 * A post from another player just arrived (`nostr/hooks.ts`, live): merge what's shared again into
 * the last poll's answer, without asking Observer. Not linked, the poll asks nothing but the relays'
 * cache, so it simply runs.
 */
async function remergeShared(): Promise<void> {
  if (polling) await polling
  const s = store.get()
  if (!linkedNow(s) || !s.live) return pollAfterChange()
  const shared = await sharedFacts(logWorlds(s)).catch(() => null)
  if (!shared) return
  const cur = store.get()
  if (!cur.live) return
  const all = withShared(ownOnly(cur.live.all), shared)
  if (JSON.stringify(all) === JSON.stringify(cur.live.all)) return
  const at = new Date().toISOString()
  const worlds = (cur.watch?.worlds ?? []).map((w) => w.world)
  store.set({ live: { all, at }, activityLog: logActivity(cur.activityLog ?? [], all, worlds, at) })
}

/** Poll with what's stored now: after the one in flight (which asked with what was stored then). */
function pollAfterChange() {
  if (polling) pollAgain = true
  else void poll()
}

// ---- the polling tab -------------------------------------------------------------------------

let timer: number | null = null
let stageTimer: number | null = null

/**
 * In the polling tab: poll just after the next raid stage Observer will report. Re-planned after
 * each poll. Timers in a background tab may run late, but the raid alarm keeps the tab playing
 * audio, which browsers don't throttle.
 */
function planStagePoll() {
  if (timer == null) return
  if (stageTimer != null) window.clearTimeout(stageTimer)
  stageTimer = null
  // While polls fail, the backoff decides when to try again.
  if (store.get().lastPoll?.error) return
  const due = nextRaidStageMs(store.get().live?.all)
  if (due == null) return
  stageTimer = window.setTimeout(() => {
    stageTimer = null
    void poll()
  }, Math.max(0, due - Date.now()) + STAGE_GRACE_MS)
}

/** Runs in the one tab holding the poll lock: poll every minute, re-login twice a day. */
function tick() {
  const s = store.get()
  // Another tab may have polled moments ago (before it closed and handed us the lock).
  const due = Date.now() >= nextPollMs(s) - 5_000
  // Not linked: the shared answer (it can sound raids too, so in the background as well).
  if (!linkedNow(s)) {
    if (due) void poll()
    return
  }
  const refreshed = Date.parse(s.session.refreshedAt)
  if (!refreshed || Date.now() - refreshed > REFRESH_EVERY_MS) void syncManaged().catch(() => {})
  if (due) void poll()
}

let started = false

/** Start polling from this tab when no other Tibia100 tab is (call once at startup). */
export function startObserver() {
  if (started || typeof window === 'undefined') return
  started = true
  const lead = () => {
    timer = window.setInterval(tick, 30_000)
    tick()
    planStagePoll()
  }
  if (navigator.locks?.request) {
    // Held until this tab closes; then the next waiting tab takes over.
    void navigator.locks.request(POLL_LOCK, () => {
      lead()
      return new Promise<void>(() => {})
    })
  } else {
    lead()
  }
  // Coming back to a sleeping tab: catch up right away.
  document.addEventListener('visibilitychange', () => {
    if (timer != null && document.visibilityState === 'visible') tick()
  })
}

// ---- requests ---------------------------------------------------------------------------------

async function getResource(resource: keyof ObserverResource, params: unknown): Promise<unknown> {
  return withBearer(async (bearerToken) => {
    switch (resource) {
      case 'notifications':
        return call('accountAllNotifications', { bearerToken })
      case 'characters':
        return call('accountCharacters', { bearerToken })
      case 'worlds':
        return call('worlds', { bearerToken })
      case 'mwcCatalog':
        return call('miniWorldChangesGet', { bearerToken })
      case 'areas':
        return parseAreaData(await call('areaGetAreaData', { bearerToken }))
      case 'exploredAreas':
        return parseExploredAreas(await call('areaExploredAreas', { bearerToken }))
      case 'skills':
        return (await call('skill', { bearerToken }))?.skills ?? []
      case 'boosted':
        return parseBoosted(await call('dashboardBoostedCreature', { bearerToken }))
      case 'invalidRuleGuids':
        return call('accountInvalidRuleGuids', { bearerToken })
      case 'towns': {
        const p = params as ObserverResource['towns']['params']
        return call('houseTownsOfWorld', { bearerToken, pathParams: { world: String(p?.world ?? '') } })
      }
      case 'houses': {
        const p = params as ObserverResource['houses']['params']
        return call('houseHousesOfTowns', {
          bearerToken,
          pathParams: { world: String(p?.world ?? '') },
          query: { towns: (p?.towns ?? []).map(String) },
        })
      }
      default:
        throw new BridgeError(`Unknown resource ${String(resource)}`, 'bad')
    }
  })
}

async function handle(req: BridgeRequest): Promise<unknown> {
  switch (req.type) {
    case 'state':
      return state()
    case 'link': {
      const login = await loginWithAppToken(req.appToken, { additionalTokens: req.additionalTokens, fetchImpl: viaProxy })
      if (login.status !== 'success' || !login.bearerToken) throw new BridgeError(loginStatusMessage(login.status), 'loginFailed')
      await saveLogin(login)
      await syncManaged()
      void poll()
      return state()
    }
    case 'addAccount': {
      const value = normalizeAppToken(req.appToken)
      const res = await withBearer((bearerToken) => call('accountAddAccountLink', { bearerToken, body: { value } }))
      if (res?.status !== 'success') throw new BridgeError(loginStatusMessage(res?.status ?? 'unknown'), 'loginFailed')
      await refresh()
      await syncManaged()
      return state()
    }
    case 'unlink':
      store.remove(['session', 'cache', 'lastPoll', 'managedRuleIds', 'watch', 'live', 'activityLog'])
      return state()
    case 'refresh':
      await refresh()
      return state()
    case 'saveSettings':
      // Saved through the managed-rule pass, so an edit can't switch off what Tibia100 watches.
      await syncManaged(req.settings)
      return state()
    case 'syncSiteCharacters': {
      const characters = (Array.isArray(req.characters) ? req.characters : [])
        .filter((c) => typeof c?.name === 'string' && typeof c?.world === 'string' && c.world.trim())
        .slice(0, 200)
        .map((c) => ({ name: c.name.slice(0, 40), world: c.world.trim().slice(0, 40) }))
      const s = store.get()
      const changed = !sameCharacters(s.siteCharacters, characters)
      if (changed) store.set({ siteCharacters: characters })
      // New worlds change what the poll asks for (the shared raids and changes for them): ask
      // now, not at the next minute. The first poll at startup usually runs before this arrives.
      const worldsChanged = changed && logWorlds(s).join() !== logWorlds(store.get()).join()
      if (worldsChanged && !linkedNow(s)) pollAfterChange()
      const stale = !s.watch?.syncedAt || Date.now() - Date.parse(s.watch.syncedAt) > RESYNC_AFTER_MS
      if (changed || stale) await syncManaged()
      // Linked, syncManaged polls when it changed a rule; the shared facts' worlds changed either way.
      if (worldsChanged && linkedNow(store.get())) pollAfterChange()
      return true
    }
    case 'syncWatch':
      await syncManaged()
      return state()
    case 'live': {
      const s = store.get()
      // Not linked, `live` is the shared answer (see `poll`). Only when a poll is due: a failed one
      // changes `lastPoll`, which has every page ask again, and they mustn't each poll.
      if (!s.live && Date.now() >= nextPollMs(s)) await poll()
      return store.get().live ?? null
    }
    case 'setAdvanced':
      store.set({ advanced: !!req.advanced })
      return state()
    case 'setProxy': {
      if (req.url == null) store.remove(['proxyUrl'])
      else {
        const url = normalizeProxyUrl(req.url)
        if (!url) throw new BridgeError(t('obs.proxyBadUrl'), 'bad')
        store.set({ proxyUrl: url })
      }
      // A failed poll through the old proxy shouldn't hold the new one back.
      if (linkedNow(store.get())) void poll()
      return state()
    }
    case 'get':
      return getResource(req.resource, req.params)
    case 'pollNow':
      await poll()
      return state()
    case 'sharedChanged':
      await remergeShared()
      return true
    default:
      throw new BridgeError('Unknown request', 'bad')
  }
}

/** Resolves with the data, throws {@link BridgeError}. */
export const observerSend: BridgeSend = async (req) => {
  try {
    return (await handle(req)) as never
  } catch (err) {
    if (err instanceof BridgeError) throw err
    if (err instanceof ObserverHttpError) throw new BridgeError(err.message, 'http')
    if (err instanceof TypeError) throw new BridgeError(t('eng.unreachable'), 'http')
    throw err
  }
}

/** Portable subset of Observer storage for encrypted browser-to-browser transfer. */
export type ObserverExportData = {
  session: Session
  managedRuleIds?: string[]
  advanced?: boolean
  activityLog?: ActivityLogEntry[]
}

/** Export the linked Observer session and preferences, or null if not linked. */
export function exportObserverData(): ObserverExportData | null {
  const s = store.get()
  if (!s.session) return null
  return {
    session: s.session,
    ...(s.managedRuleIds ? { managedRuleIds: s.managedRuleIds } : {}),
    ...(s.advanced !== undefined ? { advanced: s.advanced } : {}),
    ...(s.activityLog ? { activityLog: s.activityLog } : {}),
  }
}

/** Restore an exported Observer session into this browser and trigger a fresh poll. */
export function importObserverData(data: ObserverExportData): void {
  if (!data?.session?.bearerToken) return
  store.remove(['cache', 'live', 'lastPoll', 'watch'])
  store.set({
    session: data.session,
    ...(data.managedRuleIds ? { managedRuleIds: data.managedRuleIds } : {}),
    ...(data.advanced !== undefined ? { advanced: data.advanced } : {}),
    ...(data.activityLog ? { activityLog: data.activityLog } : {}),
  })
  void poll()
}
