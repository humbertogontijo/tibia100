/**
 * Messages between the tibia100 extension's background script and the pages that drive it
 * (the extension's own popup/page and, through a content script, the tibia100 site).
 *
 * The bearer token never leaves the background script: pages get state and data, not the token.
 */
import type {
  AccountData,
  AllNotifications,
  Area,
  BoostedCreatureResponse,
  CharacterData,
  DynamicClientSettings,
  ExploredAreaData,
  HouseData,
  MiniWorldChange,
  Skill,
  UserSettings,
  WorldData,
} from './types'
import type { DesktopCategory } from './notifications'
import type { SiteCharacter, WatchStatus } from './managed'

/** Tag on window.postMessage traffic between the site and the content script. */
export const BRIDGE_PAGE = 'ttf-observer-page'
export const BRIDGE_EXTENSION = 'ttf-observer-extension'
/** `<html data-ttf-extension="<version>">` is set by the content script on the site. */
export const BRIDGE_DATASET_KEY = 'ttfExtension'

/** GitHub repo whose `extension-v*` releases carry the extension builds. */
export const EXTENSION_REPO = 'humbertogontijo/tibia100'
export const EXTENSION_TAG_PREFIX = 'extension-v'
export const EXTENSION_RELEASES_URL = `https://github.com/${EXTENSION_REPO}/releases`
/** Assets of the newest release (only extension releases are published in this repo). */
export const EXTENSION_LATEST_ZIP = `${EXTENSION_RELEASES_URL}/latest/download/tibia100-extension.zip`
export const EXTENSION_LATEST_XPI = `${EXTENSION_RELEASES_URL}/latest/download/tibia100-extension.xpi`

/** A newer extension release than the one running. */
export type ExtensionUpdate = {
  version: string
  /** Release page (notes). */
  url: string
  zipUrl: string | null
  /** Firefox build signed by Mozilla, when the release has one. */
  xpiUrl: string | null
}

export type DesktopPrefs = {
  enabled: boolean
  /** Minutes between checks. */
  intervalMin: number
  categories: Record<DesktopCategory, boolean>
}

export type ObserverState = {
  version: string
  linked: boolean
  /** The session stopped working (Observer answered 401); link again. */
  expired: boolean
  linkedAt: string | null
  refreshedAt: string | null
  accounts: AccountData[]
  settings: UserSettings | null
  limits: DynamicClientSettings | null
  desktop: DesktopPrefs
  lastPoll: { at: string; error: string | null } | null
  /** Set when a newer release is out. */
  update: ExtensionUpdate | null
  /** Whether the extension may reach observer.tibia.com / www.tibia.com (Firefox asks separately). */
  hostAccess: { observer: boolean; tibia: boolean }
  /** Worlds Tibia100 watches and the rules it keeps for them. */
  watch: WatchStatus
  /** Show the full rule editor, alert filters and accounts. */
  advanced: boolean
}

/** Read-only Observer data a page may ask for. */
export type ObserverResource = {
  notifications: { params: undefined; data: AllNotifications }
  characters: { params: undefined; data: CharacterData[] }
  worlds: { params: undefined; data: WorldData[] }
  mwcCatalog: { params: undefined; data: MiniWorldChange[] }
  areas: { params: undefined; data: Area[] }
  exploredAreas: { params: undefined; data: ExploredAreaData[] }
  skills: { params: undefined; data: Skill[] }
  boosted: { params: undefined; data: BoostedCreatureResponse }
  invalidRuleGuids: { params: undefined; data: string[] }
  towns: { params: { world: string }; data: string[] }
  houses: { params: { world: string; towns: string[] }; data: HouseData[] }
}
export type ObserverResourceName = keyof ObserverResource

export type BridgeRequest =
  | { type: 'state' }
  | { type: 'link'; appToken: string; additionalTokens?: string[] }
  | { type: 'addAccount'; appToken: string }
  | { type: 'unlink' }
  | { type: 'refresh' }
  | { type: 'saveSettings'; settings: UserSettings }
  | { type: 'get'; resource: ObserverResourceName; params?: unknown }
  | { type: 'setDesktop'; prefs: DesktopPrefs }
  | { type: 'testNotification' }
  | { type: 'pollNow' }
  | { type: 'checkUpdate' }
  /** Restart the extension so it loads files replaced on disk (unpacked installs). */
  | { type: 'reloadExtension' }
  /** Fetch a character's "Edit Character" page with the visitor's own tibia.com login. */
  | { type: 'tibiaAchievementsPage'; name: string }
  /** The site's saved characters, most recently updated first; their worlds get managed rules. */
  | { type: 'syncSiteCharacters'; characters: SiteCharacter[] }
  /** Re-run the managed-rule sync now. */
  | { type: 'syncWatch' }
  | { type: 'setAdvanced'; advanced: boolean }
  /** What the background's last poll got from Observer (no Observer call unless it has nothing yet). */
  | { type: 'live' }

export type BridgeResponseData = {
  state: ObserverState
  link: ObserverState
  addAccount: ObserverState
  unlink: ObserverState
  refresh: ObserverState
  saveSettings: ObserverState
  get: unknown
  setDesktop: ObserverState
  testNotification: true
  pollNow: ObserverState
  checkUpdate: ObserverState
  reloadExtension: true
  tibiaAchievementsPage: { html: string; url: string }
  syncSiteCharacters: true
  syncWatch: ObserverState
  setAdvanced: ObserverState
  live: ObserverLiveData
}

/** The background's latest copy of Observer's active notifications; null when not linked. */
export type ObserverLiveData = { all: AllNotifications; at: string } | null

/** Extension storage keys whose changes the content script announces to the site as `changed`. */
export const BRIDGE_WATCHED_KEYS = ['live', 'watch', 'session', 'cache', 'advanced', 'desktop'] as const

export type BridgeErrorCode = 'notLinked' | 'expired' | 'loginFailed' | 'notLoggedIn' | 'noHostAccess' | 'http' | 'bad'

export type BridgeResponse<T = unknown> =
  | { ok: true; data: T }
  | { ok: false; error: string; code?: BridgeErrorCode }

export class BridgeError extends Error {
  constructor(
    message: string,
    readonly code?: BridgeErrorCode,
  ) {
    super(message)
  }
}

/** A function that delivers one request to the background script. */
export type BridgeSend = <R extends BridgeRequest>(req: R) => Promise<BridgeResponseData[R['type']]>

/** Unwrap an envelope, throwing {@link BridgeError} on failure. */
export function unwrap<T>(res: BridgeResponse<T> | undefined): T {
  if (!res) throw new BridgeError('The extension did not answer. Reload the page and try again.')
  if (!res.ok) throw new BridgeError(res.error, res.code)
  return res.data
}

/** Typed `get`. */
export function getResource<N extends ObserverResourceName>(
  send: BridgeSend,
  resource: N,
  ...params: ObserverResource[N]['params'] extends undefined ? [] : [ObserverResource[N]['params']]
): Promise<ObserverResource[N]['data']> {
  return send({ type: 'get', resource, params: params[0] }) as Promise<ObserverResource[N]['data']>
}
