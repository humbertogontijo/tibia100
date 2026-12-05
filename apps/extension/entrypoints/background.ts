/**
 * Background script: owns the Observer session (bearer token), answers bridge requests from the
 * extension's pages and the tibia100 site's content script, and polls Observer for desktop
 * notifications.
 */
import { browser } from 'wxt/browser'
import { defineBackground } from 'wxt/utils/define-background'
import {
  BridgeError,
  DESKTOP_CATEGORIES,
  EXTENSION_REPO,
  compareVersions,
  newerRelease,
  ObserverHttpError,
  desktopItems,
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
  watchedWorlds,
  type AccountData,
  type BridgeRequest,
  type BridgeResponse,
  type DesktopItem,
  type DesktopPrefs,
  type ObserverLiveData,
  type DynamicClientSettings,
  type ExtensionUpdate,
  type LoginResult,
  type ObserverResource,
  type ObserverState,
  type SiteCharacter,
  type UserSettings,
  type WatchStatus,
} from '@tibia100/tibia-observer'

const OBSERVER_ORIGIN = 'https://observer.tibia.com/*'
const TIBIA_ORIGIN = 'https://www.tibia.com/*'
const POLL_ALARM = 'observer-poll'
const REFRESH_ALARM = 'observer-refresh'
const UPDATE_ALARM = 'extension-update'
const UPDATE_EVERY_MIN = 6 * 60
const RELEASES_API = `https://api.github.com/repos/${EXTENSION_REPO}/releases?per_page=30`
/** Account/login hands out a fresh bearer; do it well before any plausible expiry. */
const REFRESH_EVERY_MIN = 12 * 60
/** At most this many notifications at once; the rest are summarised. */
const BURST = 4

type Session = { bearerToken: string; linkedAt: string; refreshedAt: string; expired: boolean }
type Cache = { accounts: AccountData[]; settings: UserSettings | null; limits: DynamicClientSettings | null }
type Stored = {
  session?: Session
  cache?: Cache
  desktop?: DesktopPrefs
  /** Keys of notifications already seen; null/absent = next poll only records a baseline. */
  seen?: string[] | null
  lastPoll?: { at: string; error: string | null }
  update?: ExtensionUpdate | null
  /** Version we already showed an "update available" notification for. */
  updateNotified?: string
  /** Characters saved on the tibia100 site, most recently updated first. */
  siteCharacters?: SiteCharacter[]
  /** Observer rule ids the extension created (removed again when their world stops being watched). */
  managedRuleIds?: string[]
  watch?: WatchStatus
  advanced?: boolean
  /** The last `/Account/allNotifications` answer; pages read this instead of calling Observer. */
  live?: ObserverLiveData
}

const STORED_KEYS: (keyof Stored)[] = [
  'session',
  'cache',
  'desktop',
  'seen',
  'lastPoll',
  'update',
  'updateNotified',
  'siteCharacters',
  'managedRuleIds',
  'watch',
  'advanced',
  'live',
]

const EMPTY_WATCH: WatchStatus = { worlds: [], mwc: [], raid: [], skipped: { mwc: [], raid: [] }, syncedAt: null, error: null }
/** A site visit re-syncs when the last sync is older than this, even if its characters didn't change. */
const RESYNC_AFTER_MS = 30 * 60_000

const DEFAULT_DESKTOP: DesktopPrefs = {
  enabled: true,
  intervalMin: 1,
  categories: Object.fromEntries(DESKTOP_CATEGORIES.map((c) => [c, true])) as DesktopPrefs['categories'],
}

const store = {
  async get(): Promise<Stored> {
    return (await browser.storage.local.get(STORED_KEYS)) as Stored
  },
  set: (patch: Partial<Stored>) => browser.storage.local.set(patch),
  remove: (keys: (keyof Stored)[]) => browser.storage.local.remove(keys),
}

const desktopPrefs = (s: Stored): DesktopPrefs => ({
  ...DEFAULT_DESKTOP,
  ...s.desktop,
  categories: { ...DEFAULT_DESKTOP.categories, ...s.desktop?.categories },
})

async function hostAccess() {
  const [observer, tibia] = await Promise.all([
    browser.permissions.contains({ origins: [OBSERVER_ORIGIN] }),
    browser.permissions.contains({ origins: [TIBIA_ORIGIN] }),
  ])
  return { observer, tibia }
}

const currentVersion = () => browser.runtime.getManifest().version

async function state(): Promise<ObserverState> {
  const s = await store.get()
  return {
    // A stored update is stale once this version caught up (right after updating).
    update: s.update && isNewer(s.update.version) ? s.update : null,
    version: browser.runtime.getManifest().version,
    linked: !!s.session,
    expired: !!s.session?.expired,
    linkedAt: s.session?.linkedAt ?? null,
    refreshedAt: s.session?.refreshedAt ?? null,
    accounts: s.cache?.accounts ?? [],
    settings: s.cache?.settings ?? null,
    limits: s.cache?.limits ?? null,
    desktop: desktopPrefs(s),
    lastPoll: s.lastPoll ?? null,
    hostAccess: await hostAccess(),
    watch: s.watch ?? EMPTY_WATCH,
    advanced: !!s.advanced,
  }
}

async function requireObserverAccess() {
  if (!(await browser.permissions.contains({ origins: [OBSERVER_ORIGIN] }))) {
    throw new BridgeError('Allow the extension to reach observer.tibia.com first (open the extension popup).', 'noHostAccess')
  }
}

/** Run an authenticated call; a 401 marks the session expired. */
async function withBearer<T>(fn: (bearerToken: string) => Promise<T>): Promise<T> {
  await requireObserverAccess()
  const { session } = await store.get()
  if (!session) throw new BridgeError('Link your Tibia account first.', 'notLinked')
  if (session.expired) throw new BridgeError('Your Observer session expired. Link your account again.', 'expired')
  try {
    return await fn(session.bearerToken)
  } catch (err) {
    if (err instanceof ObserverHttpError && err.unauthorized) {
      await store.set({ session: { ...session, expired: true } })
      notify({
        key: 'session-expired',
        category: 'news',
        title: 'Observer session expired',
        message: 'Open the tibia100 extension and link your account again.',
      })
      throw new BridgeError('Your Observer session expired. Link your account again.', 'expired')
    }
    throw err
  }
}

async function fetchLimits(): Promise<DynamicClientSettings | null> {
  try {
    return (await observerCall('status')).dynamicClientSettings ?? null
  } catch {
    return null
  }
}

async function saveLogin(login: LoginResult, linkedAt?: string) {
  const now = new Date().toISOString()
  const prev = await store.get()
  await store.set({
    session: { bearerToken: login.bearerToken!, linkedAt: linkedAt ?? now, refreshedAt: now, expired: false },
    cache: {
      accounts: login.accounts ?? prev.cache?.accounts ?? [],
      settings: login.userSettings ?? prev.cache?.settings ?? null,
      limits: (await fetchLimits()) ?? prev.cache?.limits ?? null,
    },
  })
}

async function refresh() {
  const { session } = await store.get()
  if (!session || session.expired) return
  const login = await withBearer((bearerToken) => observerCall('accountLogin', { bearerToken }))
  if (login.status !== 'success' || !login.bearerToken) throw new BridgeError(loginStatusMessage(login.status), 'loginFailed')
  await saveLogin(login, session.linkedAt)
}

async function syncAlarms() {
  const s = await store.get()
  const prefs = desktopPrefs(s)
  const live = !!s.session && !s.session.expired
  await browser.alarms.clear(POLL_ALARM)
  await browser.alarms.clear(REFRESH_ALARM)
  if (!live) return
  browser.alarms.create(REFRESH_ALARM, { periodInMinutes: REFRESH_EVERY_MIN })
  // Always poll while linked: the site shows what's active even with desktop alerts off.
  browser.alarms.create(POLL_ALARM, { periodInMinutes: Math.max(1, prefs.intervalMin), delayInMinutes: 0.1 })
}

// ---- managed rules -------------------------------------------------------------------------

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err))
let syncing: Promise<void> = Promise.resolve()

/**
 * Keep one mini world change rule and one raid rule per watched world (site characters + linked
 * account characters) and the event notifications on. With `base`, those are the settings the
 * user just edited: enforce on them and store them. Without, fetch the account's current
 * settings first and only write when something has to change. Runs one at a time.
 */
function syncManaged(base?: UserSettings): Promise<void> {
  const run = async () => {
    const start = await store.get()
    if (!start.session || start.session.expired) return
    try {
      // Login hands back the account's current settings, including edits made in the Observer app.
      if (!base) await refresh()
      const s = await store.get()
      await withBearer(async (bearerToken) => {
        const [account, catalog, areas] = await Promise.all([
          observerCall('accountCharacters', { bearerToken }),
          observerCall('miniWorldChangesGet', { bearerToken }),
          observerCall('areaGetAreaData', { bearerToken }).then(parseAreaData),
        ])
        const mwcIds = (catalog ?? []).map((m) => m.id)
        const areaIds = areas.map((a) => a.areaId)
        if (!mwcIds.length || !areaIds.length) throw new Error('Observer did not send its mini world change or raid region lists.')
        const worlds = watchedWorlds(s.siteCharacters ?? [], account ?? [])
        const limits = s.cache?.limits ?? null
        const plan = reconcileManagedRules({
          settings: normalizeUserSettings(base ?? s.cache?.settings),
          worlds: worlds.map((w) => w.world),
          created: s.managedRuleIds ?? [],
          mwcIds,
          areaIds,
          limits: ruleLimits(limits),
          clientLimits: limits,
        })
        let settings = plan.settings
        if (plan.changed || base) {
          settings =
            (await observerCall('settingsStoreUserSettings', { bearerToken, body: { ...settings, appSetupCompleted: true } })) ?? settings
        }
        const latest = await store.get()
        await store.set({
          cache: { accounts: [], limits: null, ...latest.cache, settings },
          managedRuleIds: plan.created,
          watch: { worlds, mwc: plan.mwc, raid: plan.raid, skipped: plan.skipped, syncedAt: new Date().toISOString(), error: null },
        })
        // New or widened rules can match things right away; don't wait for the next poll.
        if (plan.changed) void poll()
      })
    } catch (err) {
      const latest = await store.get()
      await store.set({ watch: { ...EMPTY_WATCH, ...latest.watch, error: errorText(err) } })
      if (base) throw err
    }
  }
  const next = syncing.catch(() => {}).then(run)
  syncing = next.catch(() => {})
  return next
}

const sameCharacters = (a: SiteCharacter[] | undefined, b: SiteCharacter[]) =>
  JSON.stringify((a ?? []).map((c) => [c.name, c.world])) === JSON.stringify(b.map((c) => [c.name, c.world]))

// ---- desktop notifications -----------------------------------------------------------------

const icon = () => browser.runtime.getURL('/icons/icon-128.png')
const SEP = '\u0001'

function notify(item: DesktopItem) {
  // The click target travels in the id; ids must be unique per notification.
  const id = ['ttf', item.url ?? '', crypto.randomUUID()].join(SEP)
  browser.notifications.create(id, {
    type: 'basic',
    iconUrl: icon(),
    title: item.title,
    message: item.message || ' ',
    contextMessage: 'Tibia Observer',
  })
}

async function poll() {
  const s = await store.get()
  if (!s.session || s.session.expired) return
  const prefs = desktopPrefs(s)
  try {
    const all = await withBearer((bearerToken) => observerCall('accountAllNotifications', { bearerToken }))
    const { show, seen } = pickNew(desktopItems(all), s.seen ?? null, prefs.categories)
    const at = new Date().toISOString()
    // Only rewrite `live` when it changed: pages listen for that key to refresh.
    const live = JSON.stringify(all) === JSON.stringify(s.live?.all) ? {} : { live: { all, at } }
    await store.set({ seen, lastPoll: { at, error: null }, ...live })
    if (!prefs.enabled) return
    for (const item of show.slice(0, BURST)) notify(item)
    if (show.length > BURST) {
      notify({ key: 'more', category: 'news', title: `${show.length - BURST} more Observer notifications`, message: 'Open tibia100 to see them all.' })
    }
  } catch (err) {
    await store.set({ lastPoll: { at: new Date().toISOString(), error: err instanceof Error ? err.message : String(err) } })
  }
}


function boot() {
  void syncAlarms()
  // Also sets up managed rules for accounts linked before they existed (right after an update).
  void syncManaged().catch(() => {})
  browser.alarms.create(UPDATE_ALARM, { periodInMinutes: UPDATE_EVERY_MIN })
  void checkUpdate()
}

// ---- updates ------------------------------------------------------------------------------

const isNewer = (version: string) => compareVersions(version, currentVersion()) > 0

/** Look for a newer `extension-v*` release on GitHub; badge + one notification per new version. */
async function checkUpdate() {
  try {
    const res = await fetch(RELEASES_API, { headers: { accept: 'application/vnd.github+json' } })
    if (!res.ok) return
    const update = newerRelease(await res.json(), currentVersion())
    const s = await store.get()
    await store.set({ update })
    await browser.action.setBadgeText({ text: update ? '↑' : '' })
    if (update) {
      await browser.action.setBadgeBackgroundColor({ color: '#e5b55a' })
      if (s.updateNotified !== update.version) {
        await store.set({ updateNotified: update.version })
        notify({
          key: 'update',
          category: 'news',
          title: `tibia100 extension ${update.version} is out`,
          message: 'Open the extension to update.',
          url: browser.runtime.getURL('/observer.html'),
        })
      }
    }
  } catch {
    /* offline or rate-limited: try again next time */
  }
}

// ---- tibia.com bridge ----------------------------------------------------------------------

function tibiaEditUrl(name: string): string {
  const q = encodeURIComponent(name.trim()).replace(/%20/g, '+')
  return `https://www.tibia.com/account/?subtopic=accountmanagement&page=changecharacterinformation&name=${q}`
}

async function tibiaAchievementsPage(name: string) {
  if (!/^[A-Za-z' -]{2,30}$/.test(name.trim())) throw new BridgeError('That is not a Tibia character name.', 'bad')
  if (!(await browser.permissions.contains({ origins: [TIBIA_ORIGIN] }))) {
    throw new BridgeError('Allow the extension to reach www.tibia.com first (open the extension popup).', 'noHostAccess')
  }
  const url = tibiaEditUrl(name)
  const res = await fetch(url, { credentials: 'include', redirect: 'follow' })
  const html = await res.text()
  if (!res.ok) throw new BridgeError(`tibia.com answered HTTP ${res.status}.`, 'http')
  if (!/Display Character Achievements|achievementlist/i.test(html)) {
    if (/name="loginemail"|name="loginpassword"|Account Login/i.test(html)) {
      throw new BridgeError('Log in to your account on tibia.com in this browser, then try again.', 'notLoggedIn')
    }
    throw new BridgeError(`tibia.com did not show the achievements of ${name}. Is it a character on the account you are logged in to?`, 'notLoggedIn')
  }
  return { html, url }
}

// ---- bridge --------------------------------------------------------------------------------

async function getResource(resource: keyof ObserverResource, params: unknown): Promise<unknown> {
  return withBearer(async (bearerToken) => {
    switch (resource) {
      case 'notifications':
        return observerCall('accountAllNotifications', { bearerToken })
      case 'characters':
        return observerCall('accountCharacters', { bearerToken })
      case 'worlds':
        return observerCall('worlds', { bearerToken })
      case 'mwcCatalog':
        return observerCall('miniWorldChangesGet', { bearerToken })
      case 'areas':
        return parseAreaData(await observerCall('areaGetAreaData', { bearerToken }))
      case 'exploredAreas':
        return parseExploredAreas(await observerCall('areaExploredAreas', { bearerToken }))
      case 'skills':
        return (await observerCall('skill', { bearerToken }))?.skills ?? []
      case 'boosted':
        return parseBoosted(await observerCall('dashboardBoostedCreature', { bearerToken }))
      case 'invalidRuleGuids':
        return observerCall('accountInvalidRuleGuids', { bearerToken })
      case 'towns': {
        const p = params as ObserverResource['towns']['params']
        return observerCall('houseTownsOfWorld', { bearerToken, pathParams: { world: String(p?.world ?? '') } })
      }
      case 'houses': {
        const p = params as ObserverResource['houses']['params']
        return observerCall('houseHousesOfTowns', {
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
      await requireObserverAccess()
      const login = await loginWithAppToken(req.appToken, { additionalTokens: req.additionalTokens })
      if (login.status !== 'success' || !login.bearerToken) throw new BridgeError(loginStatusMessage(login.status), 'loginFailed')
      await saveLogin(login)
      await store.set({ seen: null })
      await syncAlarms()
      await syncManaged()
      return state()
    }
    case 'addAccount': {
      const value = normalizeAppToken(req.appToken)
      const res = await withBearer((bearerToken) => observerCall('accountAddAccountLink', { bearerToken, body: { value } }))
      if (res?.status !== 'success') throw new BridgeError(loginStatusMessage(res?.status ?? 'unknown'), 'loginFailed')
      await refresh()
      await syncManaged()
      return state()
    }
    case 'unlink':
      await store.remove(['session', 'cache', 'seen', 'lastPoll', 'managedRuleIds', 'watch', 'live'])
      await syncAlarms()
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
      const s = await store.get()
      const changed = !sameCharacters(s.siteCharacters, characters)
      if (changed) await store.set({ siteCharacters: characters })
      const stale = !s.watch?.syncedAt || Date.now() - Date.parse(s.watch.syncedAt) > RESYNC_AFTER_MS
      if (changed || stale) await syncManaged()
      return true
    }
    case 'syncWatch':
      await syncManaged()
      return state()
    case 'live': {
      const s = await store.get()
      if (!s.session || s.session.expired) return null
      if (!s.live) await poll()
      return (await store.get()).live ?? null
    }
    case 'setAdvanced':
      await store.set({ advanced: !!req.advanced })
      return state()
    case 'get':
      return getResource(req.resource, req.params)
    case 'setDesktop': {
      const before = desktopPrefs(await store.get())
      await store.set({ desktop: req.prefs })
      // Re-baseline when alerts come back on, so whatever piled up meanwhile doesn't burst out.
      if (req.prefs.enabled && !before.enabled) await store.set({ seen: null })
      await syncAlarms()
      return state()
    }
    case 'testNotification':
      notify({ key: 'test', category: 'news', title: 'tibia100 notifications work', message: 'Observer alerts will look like this.' })
      return true
    case 'pollNow':
      await poll()
      return state()
    case 'checkUpdate':
      await checkUpdate()
      return state()
    case 'reloadExtension':
      // Answer first; the reload tears this worker down.
      setTimeout(() => browser.runtime.reload(), 100)
      return true
    case 'tibiaAchievementsPage':
      return tibiaAchievementsPage(req.name)
    default:
      throw new BridgeError('Unknown request', 'bad')
  }
}

export default defineBackground({
  type: 'module',
  main() {
    browser.notifications.onClicked.addListener((id) => {
      const [, url] = id.split(SEP)
      browser.tabs.create({ url: url || browser.runtime.getURL('/observer.html') })
      browser.notifications.clear(id)
    })
    browser.alarms.onAlarm.addListener((alarm) => {
      if (alarm.name === POLL_ALARM) void poll()
      if (alarm.name === REFRESH_ALARM) void syncManaged().catch(() => {})
      if (alarm.name === UPDATE_ALARM) void checkUpdate()
    })
    browser.runtime.onInstalled.addListener(boot)
    browser.runtime.onStartup.addListener(boot)
    browser.runtime.onMessage.addListener((msg: BridgeRequest, sender, sendResponse) => {
      // Only this extension's own pages and its content script (which runs on the tibia100 site only).
      if (sender.id !== browser.runtime.id) return false
      handle(msg).then(
        (data): void => sendResponse({ ok: true, data } satisfies BridgeResponse),
        (err: unknown): void => {
          const code = err instanceof BridgeError ? err.code : err instanceof ObserverHttpError ? 'http' : undefined
          sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err), code } satisfies BridgeResponse)
        },
      )
      return true
    })
  },
})
