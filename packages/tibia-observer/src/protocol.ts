/**
 * Requests the site's Observer UI sends to the in-page engine (apps/web/src/observer/engine.ts),
 * and what each one answers.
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
  OfflineTrainingData,
  Skill,
  UserSettings,
  WorldData,
} from './types'
import type { SiteCharacter, WatchStatus } from './managed'

export type ObserverState = {
  linked: boolean
  /** The session stopped working (Observer answered 401/403); link again. */
  expired: boolean
  linkedAt: string | null
  refreshedAt: string | null
  accounts: AccountData[]
  settings: UserSettings | null
  limits: DynamicClientSettings | null
  lastPoll: { at: string; error: string | null } | null
  /** Worlds Tibia100 watches and the rules it keeps for them. */
  watch: WatchStatus
  /** Show the full rule editor and accounts. */
  advanced: boolean
  /** The newest offline training report per vocation (see `training.ts`). */
  training: OfflineTrainingData[]
  /** The proxy Observer calls go through; `own` when the player entered theirs. */
  proxy: { url: string; own: boolean }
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
  | { type: 'pollNow' }
  /** What other players share changed (a live post): merge it again, without asking Observer. */
  | { type: 'sharedChanged' }
  /** The site's saved characters, most recently updated first; their worlds get managed rules. */
  | { type: 'syncSiteCharacters'; characters: SiteCharacter[] }
  /** Re-run the managed-rule sync now. */
  | { type: 'syncWatch' }
  | { type: 'setAdvanced'; advanced: boolean }
  /** Send Observer calls through this proxy (an origin); null goes back to Tibia100's. */
  | { type: 'setProxy'; url: string | null }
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
  pollNow: ObserverState
  sharedChanged: true
  syncSiteCharacters: true
  syncWatch: ObserverState
  setAdvanced: ObserverState
  setProxy: ObserverState
  live: ObserverLiveData
}

/** The background's latest copy of Observer's active notifications; null when not linked. */
export type ObserverLiveData = { all: AllNotifications; at: string } | null

export type BridgeErrorCode = 'notLinked' | 'expired' | 'loginFailed' | 'http' | 'bad'

export class BridgeError extends Error {
  constructor(
    message: string,
    readonly code?: BridgeErrorCode,
  ) {
    super(message)
  }
}

/** A function that delivers one request to the engine. */
export type BridgeSend = <R extends BridgeRequest>(req: R) => Promise<BridgeResponseData[R['type']]>

/** Typed `get`. */
export function getResource<N extends ObserverResourceName>(
  send: BridgeSend,
  resource: N,
  ...params: ObserverResource[N]['params'] extends undefined ? [] : [ObserverResource[N]['params']]
): Promise<ObserverResource[N]['data']> {
  return send({ type: 'get', resource, params: params[0] }) as Promise<ObserverResource[N]['data']>
}
