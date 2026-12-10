/**
 * Tibia Observer REST surface from the official Flutter app (`tibia_data_api_client`, v1.1.5).
 * Paths are relative to {@link OBSERVER_API_BASE} (`/api/v1.0`).
 *
 * Request / response TypeScript models live in `./types` (`ObserverEndpointContracts`).
 * Auth: most routes need `Authorization: Bearer <token>` except Status and LoginWithAccessToken.
 */

import type { ObserverEndpointContracts } from './types'

export type ObserverHttpMethod = 'GET' | 'POST'

export type ObserverEndpoint = {
  method: ObserverHttpMethod
  /** Path under `/api/v{version}` (leading slash, no version prefix). */
  path: string
  /** Requires bearer token. */
  auth: boolean
  /** Path template params, e.g. `{ world: string }`. */
  pathParams?: string
  /** Query string params. */
  query?: string
  /** JSON body model name (POST only). `null` = no body. */
  body: string | null
  /** Response model name. */
  response: string
  note?: string
}

/** App / website pairing: create a short-lived App Token on tibia.com, then exchange it. */
export const OBSERVER_WEBSITE_CONNECT_URL =
  'https://www.tibia.com/account/?subtopic=accountmanagement&page=tibiaobserver&step=showconnecttibiaobservertoken&source=tibiaobserver&rejectcookies=' as const

export const OBSERVER_API_VERSION = '1.0' as const

/** Client version string sent on LoginWithAccessToken (matches current Play Store build). */
export const OBSERVER_CLIENT_VERSION = '1.1.5' as const

export const OBSERVER_ENDPOINTS = {
  status: {
    method: 'GET',
    path: '/Status',
    auth: false,
    body: null,
    response: 'TibiaDataApiAvailability',
    note: 'Public availability probe.',
  },
  accountLoginWithAccessToken: {
    method: 'POST',
    path: '/Account/LoginWithAccessToken',
    auth: false,
    body: 'LoginAccessTokenData',
    response: 'LoginResult',
    note: 'Exchange website App Token for bearer. No Authorization header.',
  },
  accountLogin: {
    method: 'POST',
    path: '/Account/login',
    auth: true,
    body: null,
    response: 'LoginResult',
    note: 'Refresh session; returns new bearerToken.',
  },
  accountAddAccountLink: {
    method: 'POST',
    path: '/Account/addAccountLink',
    auth: true,
    body: 'AccessTokenData',
    response: 'AddAccountResult',
    note: 'Link an extra Tibia account (max 3). Body: { value: "<App Token>" }.',
  },
  accountUpdateDeviceToken: {
    method: 'POST',
    path: '/Account/updateDeviceToken',
    auth: true,
    body: 'DeviceTokenData',
    response: 'void',
    note: 'FCM / push device token. Body: { deviceInfo, deviceModel }. No send-history API.',
  },
  accountAccounts: {
    method: 'GET',
    path: '/Account/accounts',
    auth: true,
    body: null,
    response: 'AccountData[]',
  },
  accountCharacters: {
    method: 'GET',
    path: '/Account/characters',
    auth: true,
    body: null,
    response: 'CharacterData[]',
  },
  accountAllNotifications: {
    method: 'GET',
    path: '/Account/allNotifications',
    auth: true,
    body: null,
    response: 'AllNotifications',
  },
  accountInvalidRuleGuids: {
    method: 'GET',
    path: '/Account/invalidRuleGuids',
    auth: true,
    body: null,
    response: 'string[]',
  },
  areaExploredAreas: {
    method: 'GET',
    path: '/Area/ExploredAreas',
    auth: true,
    body: null,
    response: 'ExploredAreaData[]',
  },
  areaGetAreaData: {
    method: 'GET',
    path: '/Area/GetAreaData',
    auth: true,
    body: null,
    response: 'AreaData',
  },
  characterBazaar: {
    method: 'GET',
    path: '/CharacterBazaar',
    auth: true,
    body: null,
    response: 'CharacterBazaarNotification[]',
  },
  dashboardBoostedCreature: {
    method: 'GET',
    path: '/Dashboard/boostedCreature',
    auth: true,
    body: null,
    response: 'BoostedCreatureResponse',
  },
  event: {
    method: 'GET',
    path: '/Event',
    auth: true,
    body: null,
    response: 'EventNotification[]',
  },
  forum: {
    method: 'GET',
    path: '/Forum',
    auth: true,
    body: null,
    response: 'ForumActionNotification[]',
  },
  forumCommunityManagementTrackerNotifications: {
    method: 'GET',
    path: '/Forum/CommunityManagementTrackerNotifications',
    auth: true,
    body: null,
    response: 'CommunityManagementTrackerNotification[]',
  },
  houseHousesOfTowns: {
    method: 'GET',
    path: '/House/HousesOfTowns/{world}',
    auth: true,
    pathParams: '{ world: string }',
    query: '{ towns: string[] }',
    body: null,
    response: 'HouseData[]',
  },
  houseTownsOfWorld: {
    method: 'GET',
    path: '/House/TownsOfWorld/{world}',
    auth: true,
    pathParams: '{ world: string }',
    body: null,
    response: 'string[]',
  },
  miniWorldChanges: {
    method: 'GET',
    path: '/MiniWorldChanges',
    auth: true,
    body: null,
    response: 'MiniWorldChangeNotification[]',
    note:
      'Active MWC notifications. No confirmed send-time field in APK serializer; capture live sample.',
  },
  miniWorldChangesGet: {
    method: 'GET',
    path: '/MiniWorldChanges/GetMiniWorldChanges',
    auth: true,
    body: null,
    response: 'MiniWorldChange[]',
    note: 'Catalog of known mini world changes ({ id, name }).',
  },
  miscNotifications: {
    method: 'GET',
    path: '/MiscNotifications',
    auth: true,
    body: null,
    response: 'MiscNotificationData',
  },
  news: {
    method: 'GET',
    path: '/News',
    auth: true,
    body: null,
    response: 'NewsNotificationData',
  },
  raids: {
    method: 'GET',
    path: '/Raids',
    auth: true,
    body: null,
    response: 'RaidAnnouncementNotification[]',
  },
  raidsRaidTypeInformation: {
    method: 'POST',
    path: '/Raids/RaidTypeInformation',
    auth: true,
    body: 'RaidTypeIds',
    response: 'RaidTypeInformation[]',
    note: 'POST with JSON body { ids: number[] } (strings are refused), not GET.',
  },
  settingsStoreUserSettings: {
    method: 'POST',
    path: '/Settings/StoreUserSettings',
    auth: true,
    body: 'UserSettings',
    response: 'UserSettings',
  },
  skill: {
    method: 'GET',
    path: '/Skill',
    auth: true,
    body: null,
    response: 'SkillData',
  },
  worlds: {
    method: 'GET',
    path: '/Worlds',
    auth: true,
    body: null,
    response: 'WorldData[]',
  },
} as const satisfies Record<keyof ObserverEndpointContracts, ObserverEndpoint>

export type ObserverEndpointKey = keyof typeof OBSERVER_ENDPOINTS
