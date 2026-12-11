/**
 * Wire models for `observer.tibia.com/api/v1.0` from the official Flutter client
 * (`tibia_data_api_client`, app 1.1.5) plus live response samples.
 *
 * Date fields are ISO-8601 strings on the wire (Dart `DateTime` via built_value).
 *
 * There is no endpoint that returns push delivery / "tried to send" history.
 * `PushNotificationSendResult` is only the immediate result of a test-push call
 * (success / error), with no timestamp. Event times that do exist are per-payload
 * fields such as `OfflineTrainingData.date`, `ForumActionNotification.dateUtc`,
 * `RaidAnnouncementNotification.announcementDate` / `startDate`, and
 * `NewsTickerNotification.issueDate`.
 */

/** ISO-8601 timestamp from Observer (e.g. `2006-08-05T15:25:01+00:00`). */
export type ObserverDateTime = string

export type NotificationSettings =
  | 'none'
  | 'appNotifications'
  | 'appAndPushNotifications'

export type LoginResultStatus =
  | 'success'
  | 'invalidAccessToken'
  | 'additionalAccessTokensRequired'
  | 'tokenExpired'

export type AddAccountAppLinkResultStatus =
  | 'success'
  | 'invalidAccessToken'
  | 'accountAlreadyLinked'
  | 'tooManyAccountsLinked'
  | 'accountAlreadyLinkedToOtherApp'

export type WorldTypeId =
  | 'openPvP'
  | 'optionalPvP'
  | 'hardcorePvP'
  | 'retroOpenPvP'
  | 'retroHardcorePvP'

export type BattleEyeStatus =
  | 'initiallyProtected'
  | 'protected'
  | 'notProtected'

export type Vocation =
  | 'none'
  | 'knight'
  | 'paladin'
  | 'sorcerer'
  | 'druid'
  | 'monk'
  | 'any'

export type EventCategory =
  | 'doubleXpAndSkill'
  | 'doubleLoot'
  | 'rapidRespawn'
  | 'worldQuest'
  | 'exaltationOverload'
  | 'doubleXp'
  | 'doubleSkill'

export type ForumActionType = 'newMessage'

export type RaidAnnouncementCategory =
  | 'areaRevealed'
  | 'subareaRevealed'
  | 'raidStarted'

export type RuleNameValidationParameters = {
  maxLength: number
  validationRegex: string
}

export type DynamicClientSettings = {
  clientConnectionTimeoutMilliSec: number
  tapCooldownDurationMilliSec: number
  pullToRefreshCooldownDurationMilliSec: number
  maximumRaidNotificationRules: number
  maximumOfflineTrainingNotificationRules: number
  maximumHouseNotificationRules: number
  maximumCharBazaarNotificationRules: number
  maximumMiniWorldChangeNotificationRules: number
  tibiaWebsiteBaseUrl: string
  ruleNameValidationParameters: RuleNameValidationParameters
  showProcessingMessageDelayMilliSec: number
  showProcessingMessageDurationMilliSec: number
}

export type TibiaDataApiAvailability = {
  isAvailable: boolean
  minimalClientVersion: string
  dynamicClientSettings: DynamicClientSettings
}

export type AccessTokenData = {
  value: string
}

export type LoginAccessTokenData = {
  clientVersion: string
  /** 5-char website App Token (official app lowercases before send). */
  accessToken: string
  /** Android `AndroidDeviceInfo.model`, e.g. `"M2007J20CG"`. */
  deviceIdentification: string
  additionalAccessTokens: string[]
}

export type AccountData = {
  loginDisplayValue: string
  accountTitle: string
  numCharacters: number
  creationDate: ObserverDateTime
}

export type CharacterData = {
  characterId: number
  world: string
  vocation: Vocation | (string & {})
  name: string
  title: string | null
  level: number
  isOnline: boolean
  isOnlineTrainingActive: boolean
  isStaminaFull: boolean
  isDailyRewardCollected: boolean
}

export type DeviceInfoData = Record<string, unknown>

export type DeviceTokenData = {
  deviceInfo: DeviceInfoData
  deviceModel: string
}

export type AddAccountResult = {
  status: AddAccountAppLinkResultStatus
}

export type NewsNotificationRule = {
  cipsoftNews: NotificationSettings
  communityNews: NotificationSettings
  developmentNews: NotificationSettings
  supportNews: NotificationSettings
  technicalNews: NotificationSettings
  cipsoftTicker: NotificationSettings
  communityTicker: NotificationSettings
  developmentTicker: NotificationSettings
  supportTicker: NotificationSettings
  technicalTicker: NotificationSettings
}

export type ForumNotificationRule = {
  communityBoards: NotificationSettings
  supportBoards: NotificationSettings
  tradeBoards: NotificationSettings
  worldBoards: NotificationSettings
  forumTracker: NotificationSettings
}

export type EventNotificationRule = {
  globalEventAnnouncements: NotificationSettings
  globalEventStart: NotificationSettings
  globalEventEndReminder: NotificationSettings
  worldEventStart: NotificationSettings
  worldEventEnd: NotificationSettings
}

export type RaidNotificationRule = {
  ruleId?: string
  ruleName?: string
  isEnabled?: boolean
  world?: string
  /** Cyclopedia area ids from `/Area/GetAreaData` (fully discovered regions). */
  regionIds?: number[]
  areaRevealed?: NotificationSettings
  subareaRevealed?: NotificationSettings
  raidStarted?: NotificationSettings
}

export type OfflineTrainingNotificationRule = {
  ruleId?: string
  /** Required by `/Settings/StoreUserSettings` (HTTP 400 without it). */
  ruleName?: string
  isEnabled?: boolean
  characterId?: number | string
  characterName?: string
  sixHoursAscending?: NotificationSettings
  oneHourAscending?: NotificationSettings
  thirtyMinutesAscending?: NotificationSettings
  poolFull?: NotificationSettings
  sixHoursDescending?: NotificationSettings
  oneHourDescending?: NotificationSettings
  thirtyMinutesDescending?: NotificationSettings
  poolEmpty?: NotificationSettings
}

export type HouseNotificationRule = {
  isGuildHall?: boolean
  houseIds?: unknown
  houseOwnerChanged?: NotificationSettings
  houseAuctioned?: NotificationSettings
  ruleId?: string
  ruleName?: string
  world?: string
  notifications?: NotificationSettings
}

export type CharacterBazaarNotificationRule = {
  worlds?: string[]
  worldTypes?: WorldTypeId[]
  battlEyeProtected?: boolean
  battlEyeInitiallyActive?: boolean
  notProtected?: boolean
  vocations?: Vocation[]
  maxLevel?: number
  minSkillLevel?: number
  maxSkillLevel?: number
  characterAuctionStarted?: NotificationSettings
  ruleId?: string
  ruleName?: string
}

/**
 * MWC rule. `miniworldChanges` is a list of catalog ids (not objects).
 * Max rules: `DynamicClientSettings.maximumMiniWorldChangeNotificationRules` (5).
 */
export type MiniWorldChangeNotificationRule = {
  ruleId: string
  ruleName: string
  isEnabled: boolean
  world: string
  /** Catalog ids from `/MiniWorldChanges/GetMiniWorldChanges`, e.g. `[8, 9, 10]`. */
  miniworldChanges: number[]
  notifications: NotificationSettings
}

export type UserSettings = {
  appSetupCompleted: boolean
  favouriteCharacters: unknown[]
  newsNotificationRule: NewsNotificationRule
  raidNotificationRules: RaidNotificationRule[]
  offlineTrainingNotificationRules: OfflineTrainingNotificationRule[]
  houseNotificationRules: HouseNotificationRule[]
  characterBazaarNotificationRules: CharacterBazaarNotificationRule[]
  forumNotificationRule: ForumNotificationRule
  miniWorldChangeNotificationRules: MiniWorldChangeNotificationRule[]
  eventNotificationRule: EventNotificationRule
  enablePushNotificationsOverride: boolean
}

export type LoginResult = {
  status: LoginResultStatus | (string & {})
  userdataForAdditionalAccessTokens: string[] | null
  statusForAdditionalAccessTokens: LoginResultStatus[] | null
  bearerToken: string | null
  userSettings: UserSettings | null
  accounts: AccountData[] | null
}

/** Catalog entry from `/MiniWorldChanges/GetMiniWorldChanges`. */
export type MiniWorldChange = {
  id: number
  name: string
}

/**
 * Active MWC notification from `/MiniWorldChanges` / `AllNotifications.miniWorldChanges`.
 * Confirmed live sample (2026-07-30): **no date / sentAt field**.
 */
export type MiniWorldChangeNotification = {
  notificationId: number
  world: string
  title: string
  body: string
  ruleIds: string[]
  /** Not Observer's: another player's Observer saw it and shared it on Nostr (Tibia100's `nostr/`). */
  shared?: true
  /** Who shared it, when `shared`. */
  sharedBy?: SharedStamp
}

export type NewsNotification = {
  newsId: number | string
}

export type TextLinkData = {
  length?: number
}

export type NewsTickerNotification = {
  newsTickerItemId: number | string
  issueDate: ObserverDateTime
  content: string
  links: TextLinkData[] | unknown
}

export type NewsNotificationData = {
  newsNotifications: NewsNotification[]
  newsTickerNotifications: NewsTickerNotification[]
}

export type ForumActionNotification = {
  dateUtc: ObserverDateTime
  forumActionType: ForumActionType | (string & {})
  forumTitle: string
  threadTitle: string
  linkUrl: string
  posterCharacterName: string
}

export type EventNotification = {
  eventCategory: EventCategory | (string & {})
  eventTitle: string
  eventSubtitle: string
  /** Not Observer's: another player's Observer saw it and shared it on Nostr (Tibia100's `nostr/`). */
  shared?: true
  /** Who shared it, when `shared`. */
  sharedBy?: SharedStamp
}

export type CharacterBazaarNotification = {
  characterVocation: Vocation | (string & {})
  promotion?: string | boolean | null
  characterLevel: number
  skillName?: string | null
  skillLevel?: number | null
  auctionId: number
  minimumBid: number
  auctionEnd: ObserverDateTime
}

/**
 * One stage of a raid. Observer sends a notification per stage (`areaRevealed`, `subareaRevealed`,
 * `raidStarted`), all with the same `raidId`, and keeps them for the rest of the day.
 */
export type RaidAnnouncementNotification = {
  raidId: string | number
  /** Which raid it is (`/Raids/RaidTypeInformation`); 0 until it starts. */
  raidTypeId?: number
  category?: 'areaRevealed' | 'subareaRevealed' | 'raidStarted' | (string & {})
  announcementDate: ObserverDateTime
  startDate: ObserverDateTime
  worldName: string
  areaName: string
  subareaName: string | null
  ruleIds: string[]
  /** Not Observer's: the raid's first broadcast, which Tibia100's engine looks up by `raidTypeId`. */
  startMessage?: string
  /** Not Observer's: another player's Observer saw it and shared it on Nostr (Tibia100's `nostr/`). */
  shared?: true
  /** Who shared it, when `shared`. */
  sharedBy?: SharedStamp
}

export type OfflineTrainingData = {
  notificationId: number | string
  /** Event / notification time (closest equivalent to "when this fired"). */
  date: ObserverDateTime
  vocation: Vocation | (string & {})
  timeLeftSeconds: number
  poolIsGrowing: boolean
}

export type HouseOwnerChangedData = {
  houseId: number | string
  town: string
  houseName: string
  newOwnerCharacterName: string
  isGuildhall: boolean
}

/** Fields beyond `object` are shared keys; shape confirmed partially via live misc. */
export type HouseAuctionData = {
  houseId?: number | string
  town?: string
  houseName?: string
  notificationId?: number | string
  date?: ObserverDateTime
}

export type MiscNotificationData = {
  offlineTrainingData: OfflineTrainingData[]
  houseAuctionData: HouseAuctionData[]
  houseOwnerChangedData: HouseOwnerChangedData[]
}

export type CommunityManagementTrackerNotification = {
  communityManagementTrackerItemId: string | number
}

export type AllNotifications = {
  news: NewsNotificationData
  forumActions: ForumActionNotification[]
  events: EventNotification[]
  characterBazaarNotification: CharacterBazaarNotification[]
  raidAnnouncements: RaidAnnouncementNotification[]
  miscNotifications: MiscNotificationData
  miniWorldChanges: MiniWorldChangeNotification[]
  communityManagementTrackerNotifications: CommunityManagementTrackerNotification[]
}

export type BoostedCreature = {
  name: string
  fileName: string
}

export type BoostedCreatureResponse = {
  boostedCreature: BoostedCreature | null
  boostedBoss: BoostedCreature | null
}

export type Area = {
  areaId: number
  name: string
}

export type AreaData = {
  areas: Area[]
}

export type ExploredAreaData = {
  world: string
  exploredAreas: Area[]
}

export type HouseData = {
  rentGold?: number | null
  houseSize?: number | null
  houseId?: number | string
  name?: string
  town?: string
}

export type WorldData = {
  name: string
  worldType: WorldTypeId | (string & {})
  battleEyeStatus: BattleEyeStatus | (string & {})
}

export type Skill = {
  skillId: number
  name: string
}

export type SkillData = {
  skills: Skill[]
}

/** Numbers: Observer answers 400 to `ids: ["104"]`. */
export type RaidTypeIds = {
  ids: number[]
}

export type RaidTypeInformation = {
  raidTypeId: number
  startMessage: string | null
}

/**
 * Immediate result of a **test** push send — not a delivery log and no timestamp.
 * There is no Observer API for "when a notification was sent / attempted".
 */
export type PushNotificationSendResult = {
  userDeviceId: string
  userDeviceInfo: DeviceInfoData
  success: boolean
  errorCode: string | null
  errorMessage: string | null
}

export type TestPushNotification = {
  deviceToken: string
}

// ---------------------------------------------------------------------------
// Per-endpoint request / response contracts
// ---------------------------------------------------------------------------

export type ObserverVoid = void

export type StatusRequest = null
export type StatusResponse = TibiaDataApiAvailability

export type AccountLoginWithAccessTokenRequest = LoginAccessTokenData
export type AccountLoginWithAccessTokenResponse = LoginResult

export type AccountLoginRequest = null
export type AccountLoginResponse = LoginResult

export type AccountAddAccountLinkRequest = AccessTokenData
export type AccountAddAccountLinkResponse = AddAccountResult

export type AccountUpdateDeviceTokenRequest = DeviceTokenData
export type AccountUpdateDeviceTokenResponse = ObserverVoid

export type AccountAccountsRequest = null
export type AccountAccountsResponse = AccountData[]

export type AccountCharactersRequest = null
export type AccountCharactersResponse = CharacterData[]

export type AccountAllNotificationsRequest = null
export type AccountAllNotificationsResponse = AllNotifications

export type AccountInvalidRuleGuidsRequest = null
export type AccountInvalidRuleGuidsResponse = string[]

export type AreaExploredAreasRequest = null
export type AreaExploredAreasResponse = ExploredAreaData[]

export type AreaGetAreaDataRequest = null
export type AreaGetAreaDataResponse = AreaData

export type CharacterBazaarRequest = null
export type CharacterBazaarResponse = CharacterBazaarNotification[]

export type DashboardBoostedCreatureRequest = null
export type DashboardBoostedCreatureResponse = BoostedCreatureResponse

export type EventRequest = null
export type EventResponse = EventNotification[]

export type ForumRequest = null
export type ForumResponse = ForumActionNotification[]

export type ForumCommunityManagementTrackerNotificationsRequest = null
export type ForumCommunityManagementTrackerNotificationsResponse =
  CommunityManagementTrackerNotification[]

export type HouseHousesOfTownsPathParams = { world: string }
export type HouseHousesOfTownsQuery = { towns: string[] }
export type HouseHousesOfTownsRequest = null
export type HouseHousesOfTownsResponse = HouseData[]

export type HouseTownsOfWorldPathParams = { world: string }
export type HouseTownsOfWorldRequest = null
export type HouseTownsOfWorldResponse = string[]

export type MiniWorldChangesRequest = null
export type MiniWorldChangesResponse = MiniWorldChangeNotification[]

export type MiniWorldChangesGetRequest = null
export type MiniWorldChangesGetResponse = MiniWorldChange[]

export type MiscNotificationsRequest = null
export type MiscNotificationsResponse = MiscNotificationData

export type NewsRequest = null
export type NewsResponse = NewsNotificationData

export type RaidsRequest = null
export type RaidsResponse = RaidAnnouncementNotification[]

export type RaidsRaidTypeInformationRequest = RaidTypeIds
export type RaidsRaidTypeInformationResponse = RaidTypeInformation[]

export type SettingsStoreUserSettingsRequest = UserSettings
export type SettingsStoreUserSettingsResponse = UserSettings

export type SkillRequest = null
export type SkillResponse = SkillData

export type WorldsRequest = null
export type WorldsResponse = WorldData[]

/**
 * Typed request/response (and path/query where applicable) for every known
 * Observer endpoint key in {@link OBSERVER_ENDPOINTS}.
 */
export type ObserverEndpointContracts = {
  status: {
    request: StatusRequest
    response: StatusResponse
  }
  accountLoginWithAccessToken: {
    request: AccountLoginWithAccessTokenRequest
    response: AccountLoginWithAccessTokenResponse
  }
  accountLogin: {
    request: AccountLoginRequest
    response: AccountLoginResponse
  }
  accountAddAccountLink: {
    request: AccountAddAccountLinkRequest
    response: AccountAddAccountLinkResponse
  }
  accountUpdateDeviceToken: {
    request: AccountUpdateDeviceTokenRequest
    response: AccountUpdateDeviceTokenResponse
  }
  accountAccounts: {
    request: AccountAccountsRequest
    response: AccountAccountsResponse
  }
  accountCharacters: {
    request: AccountCharactersRequest
    response: AccountCharactersResponse
  }
  accountAllNotifications: {
    request: AccountAllNotificationsRequest
    response: AccountAllNotificationsResponse
  }
  accountInvalidRuleGuids: {
    request: AccountInvalidRuleGuidsRequest
    response: AccountInvalidRuleGuidsResponse
  }
  areaExploredAreas: {
    request: AreaExploredAreasRequest
    response: AreaExploredAreasResponse
  }
  areaGetAreaData: {
    request: AreaGetAreaDataRequest
    response: AreaGetAreaDataResponse
  }
  characterBazaar: {
    request: CharacterBazaarRequest
    response: CharacterBazaarResponse
  }
  dashboardBoostedCreature: {
    request: DashboardBoostedCreatureRequest
    response: DashboardBoostedCreatureResponse
  }
  event: {
    request: EventRequest
    response: EventResponse
  }
  forum: {
    request: ForumRequest
    response: ForumResponse
  }
  forumCommunityManagementTrackerNotifications: {
    request: ForumCommunityManagementTrackerNotificationsRequest
    response: ForumCommunityManagementTrackerNotificationsResponse
  }
  houseHousesOfTowns: {
    pathParams: HouseHousesOfTownsPathParams
    query: HouseHousesOfTownsQuery
    request: HouseHousesOfTownsRequest
    response: HouseHousesOfTownsResponse
  }
  houseTownsOfWorld: {
    pathParams: HouseTownsOfWorldPathParams
    request: HouseTownsOfWorldRequest
    response: HouseTownsOfWorldResponse
  }
  miniWorldChanges: {
    request: MiniWorldChangesRequest
    response: MiniWorldChangesResponse
  }
  miniWorldChangesGet: {
    request: MiniWorldChangesGetRequest
    response: MiniWorldChangesGetResponse
  }
  miscNotifications: {
    request: MiscNotificationsRequest
    response: MiscNotificationsResponse
  }
  news: {
    request: NewsRequest
    response: NewsResponse
  }
  raids: {
    request: RaidsRequest
    response: RaidsResponse
  }
  raidsRaidTypeInformation: {
    request: RaidsRaidTypeInformationRequest
    response: RaidsRaidTypeInformationResponse
  }
  settingsStoreUserSettings: {
    request: SettingsStoreUserSettingsRequest
    response: SettingsStoreUserSettingsResponse
  }
  skill: {
    request: SkillRequest
    response: SkillResponse
  }
  worlds: {
    request: WorldsRequest
    response: WorldsResponse
  }
}

export type ObserverEndpointRequest<K extends keyof ObserverEndpointContracts> =
  ObserverEndpointContracts[K] extends { request: infer R } ? R : never

export type ObserverEndpointResponse<K extends keyof ObserverEndpointContracts> =
  ObserverEndpointContracts[K] extends { response: infer R } ? R : never

/**
 * Who shared something with this player (Tibia100's `nostr/` and share links): their key, when
 * signed, and their verified character's name; `via` says whether it came from the network or a link.
 */
export type SharedStamp = {
  via: 'nostr' | 'link'
  pubkey: string | null
  name: string | null
  /** From the network: the sharer's post of that world's day, to vote on (right or wrong, for the whole day). */
  ref?: SharedRef
}

/** A player's post of a world's day on the network (Tibia100's `nostr/`), to vote on: its id, author, kind and `d`. */
export type SharedRef = { id: string; pubkey: string; kind: number; d: string }

/** Players' votes on a shared day: "right" and "wrong" (NIP-25 `+` / `-`), weighted by who voted. */
export type Votes = { right: number; wrong: number }
