/**
 * Tibia Observer in the site itself, running in the page. Observer calls go through the Tibia100 Worker proxy (observer.tibia.com sends
 * no CORS headers). The session lives in this browser's localStorage and never reaches our servers
 * beyond passing through the proxy.
 *
 * One open tab polls (Web Locks elect it); every tab hears about changes through `storage` events.
 * Nothing polls while no Tibia100 tab is open.
 */
import {
  BridgeError,
  DESKTOP_CATEGORIES,
  ObserverHttpError,
  desktopItems,
  latestTrainingReports,
  loginStatusMessage,
  loginWithAppToken,
  normalizeAppToken,
  normalizeUserSettings,
  observerCall,
  parseAreaData,
  parseBoosted,
  parseExploredAreas,
  pickNew,
  reconcileManagedRules,
  ruleLimits,
  trainingCharacters,
  watchedWorlds,
  worldActivity,
  type AccountData,
  type AllNotifications,
  type WorldActivity,
  type BridgeRequest,
  type BridgeSend,
  type DesktopItem,
  type DesktopPrefs,
  type DynamicClientSettings,
  type LoginResult,
  type OfflineTrainingData,
  type ObserverEndpointKey,
  type ObserverLiveData,
  type ObserverResource,
  type ObserverState,
  type SiteCharacter,
  type UserSettings,
  type WatchStatus,
} from '@tibia100/tibia-observer'
import { WORKER_URL } from '../lib/worker'
import { t } from '../i18n'

const OBSERVER_PROXY = WORKER_URL

const UPSTREAM = 'https://observer.tibia.com'
const STORAGE_KEY = 'tibia100:observer'
const POLL_LOCK = 'tibia100:observer-poll'
/** Account/login hands out a fresh bearer; do it well before any plausible expiry. */
const REFRESH_EVERY_MS = 12 * 60 * 60_000
/** A site visit re-syncs when the last sync is older than this, even if its characters didn't change. */
const RESYNC_AFTER_MS = 30 * 60_000
/** At most this many notifications at once; the rest are summarised. */
const BURST = 4
const ICON = `${import.meta.env.BASE_URL}favicon.svg`

type Session = { bearerToken: string; linkedAt: string; refreshedAt: string; expired: boolean }
type Cache = { accounts: AccountData[]; settings: UserSettings | null; limits: DynamicClientSettings | null }
type Stored = {
  session?: Session
  cache?: Cache
  desktop?: DesktopPrefs
  /** Keys of notifications already seen; null/absent = next poll only records a baseline. */
  seen?: string[] | null
  lastPoll?: { at: string; error: string | null }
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

const DEFAULT_DESKTOP: DesktopPrefs = {
  // Off until the visitor turns it on: that's when the browser asks for permission.
  enabled: false,
  intervalMin: 1,
  categories: Object.fromEntries(DESKTOP_CATEGORIES.map((c) => [c, true])) as DesktopPrefs['categories'],
}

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

const desktopPrefs = (s: Stored): DesktopPrefs => ({
  ...DEFAULT_DESKTOP,
  ...s.desktop,
  categories: { ...DEFAULT_DESKTOP.categories, ...s.desktop?.categories },
})

// ---- Observer calls through the proxy --------------------------------------------------------

const viaProxy: typeof fetch = (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  return fetch(url.startsWith(UPSTREAM) ? OBSERVER_PROXY + url.slice(UPSTREAM.length) : url, init)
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
    desktop: desktopPrefs(s),
    lastPoll: s.lastPoll ?? null,
    watch: s.watch ?? EMPTY_WATCH,
    advanced: !!s.advanced,
    training: s.training ?? [],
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
      store.set({ session: { ...session, expired: true } })
      notify({ key: 'session-expired', category: 'news', title: t('eng.expiredTitle'), message: t('eng.expiredMsg') })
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

// ---- notifications ---------------------------------------------------------------------------

const canNotify = () => typeof Notification !== 'undefined' && Notification.permission === 'granted'

function notify(item: DesktopItem) {
  if (!canNotify()) return
  try {
    const n = new Notification(item.title, { body: item.message || undefined, icon: ICON, tag: item.key })
    n.onclick = () => {
      window.focus()
      if (item.url) window.open(item.url, '_blank', 'noopener')
      n.close()
    }
  } catch {
    /* some mobile browsers only allow notifications from a service worker */
  }
}

/** Ask for permission; must run before the first `await` of a click handler. */
function askPermission(): Promise<NotificationPermission> {
  if (typeof Notification === 'undefined') return Promise.resolve('denied')
  if (Notification.permission !== 'default') return Promise.resolve(Notification.permission)
  return Notification.requestPermission()
}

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

function poll(): Promise<void> {
  polling ??= (async () => {
    const s = store.get()
    if (!s.session || s.session.expired) return
    const prefs = desktopPrefs(s)
    try {
      const { all, raidTypes } = await withBearer(async (bearerToken) =>
        withRaidMessages(await call('accountAllNotifications', { bearerToken }), s.raidTypes ?? {}, bearerToken),
      )
      const { show, seen } = pickNew(desktopItems(all), s.seen ?? null, prefs.categories)
      const at = new Date().toISOString()
      // Only rewrite `live` when it changed: pages listen for that key to refresh.
      const live = JSON.stringify(all) === JSON.stringify(s.live?.all) ? {} : { live: { all, at } }
      const worlds = (s.watch?.worlds ?? []).map((w) => w.world)
      const activityLog = logActivity(s.activityLog ?? [], all, worlds, at)
      const reports = all.miscNotifications?.offlineTrainingData ?? []
      const training = reports.length ? { training: latestTrainingReports(s.training ?? [], reports) } : {}
      const types = raidTypes === s.raidTypes ? {} : { raidTypes }
      store.set({ seen, lastPoll: { at, error: null }, activityLog, ...live, ...training, ...types })
      if (!prefs.enabled) return
      for (const item of show.slice(0, BURST)) notify(item)
      if (show.length > BURST) {
        notify({ key: 'more', category: 'news', title: t('eng.more', { n: show.length - BURST }), message: t('eng.moreMsg') })
      }
    } catch (err) {
      store.set({ lastPoll: { at: new Date().toISOString(), error: errorText(err) } })
    }
  })().finally(() => {
    polling = null
  })
  return polling
}

// ---- the polling tab -------------------------------------------------------------------------

let timer: number | null = null

/** Runs in the one tab holding the poll lock: poll on the chosen interval, re-login twice a day. */
function tick() {
  const s = store.get()
  if (!s.session || s.session.expired) return
  const refreshed = Date.parse(s.session.refreshedAt)
  if (!refreshed || Date.now() - refreshed > REFRESH_EVERY_MS) void syncManaged().catch(() => {})
  const last = Date.parse(s.lastPoll?.at ?? '')
  const every = Math.max(1, desktopPrefs(s).intervalMin) * 60_000
  // Another tab may have polled moments ago (before it closed and handed us the lock).
  if (!last || Date.now() - last >= every - 5_000) void poll()
}

let started = false

/** Start polling from this tab when no other Tibia100 tab is (call once at startup). */
export function startObserver() {
  if (started || typeof window === 'undefined') return
  started = true
  const lead = () => {
    tick()
    timer = window.setInterval(tick, 30_000)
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
      store.set({ seen: null })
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
      store.remove(['session', 'cache', 'seen', 'lastPoll', 'managedRuleIds', 'watch', 'live', 'activityLog'])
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
      const stale = !s.watch?.syncedAt || Date.now() - Date.parse(s.watch.syncedAt) > RESYNC_AFTER_MS
      if (changed || stale) await syncManaged()
      return true
    }
    case 'syncWatch':
      await syncManaged()
      return state()
    case 'live': {
      const s = store.get()
      if (!s.session || s.session.expired) return null
      if (!s.live) await poll()
      return store.get().live ?? null
    }
    case 'setAdvanced':
      store.set({ advanced: !!req.advanced })
      return state()
    case 'get':
      return getResource(req.resource, req.params)
    case 'setDesktop': {
      const before = desktopPrefs(store.get())
      if (req.prefs.enabled && !before.enabled) {
        const permission = await askPermission()
        if (permission !== 'granted') {
          throw new BridgeError(t('eng.blockedRetry'), 'bad')
        }
        // Re-baseline when alerts come back on, so whatever piled up meanwhile doesn't burst out.
        store.set({ seen: null })
      }
      store.set({ desktop: req.prefs })
      return state()
    }
    case 'testNotification': {
      if ((await askPermission()) !== 'granted') {
        throw new BridgeError(t('eng.blocked'), 'bad')
      }
      notify({ key: `test-${Date.now()}`, category: 'news', title: t('eng.testTitle'), message: t('eng.testMsg') })
      return true
    }
    case 'pollNow':
      await poll()
      return state()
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
  desktop?: DesktopPrefs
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
    ...(s.desktop ? { desktop: s.desktop } : {}),
    ...(s.managedRuleIds ? { managedRuleIds: s.managedRuleIds } : {}),
    ...(s.advanced !== undefined ? { advanced: s.advanced } : {}),
    ...(s.activityLog ? { activityLog: s.activityLog } : {}),
  }
}

/** Restore an exported Observer session into this browser and trigger a fresh poll. */
export function importObserverData(data: ObserverExportData): void {
  if (!data?.session?.bearerToken) return
  store.remove(['cache', 'live', 'seen', 'lastPoll', 'watch'])
  store.set({
    session: data.session,
    ...(data.desktop ? { desktop: data.desktop } : {}),
    ...(data.managedRuleIds ? { managedRuleIds: data.managedRuleIds } : {}),
    ...(data.advanced !== undefined ? { advanced: data.advanced } : {}),
    ...(data.activityLog ? { activityLog: data.activityLog } : {}),
  })
  void poll()
}
