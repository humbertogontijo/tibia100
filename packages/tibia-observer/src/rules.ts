/**
 * Helpers for editing Observer notification rules (`UserSettings`).
 *
 * Rules are stored whole with `/Settings/StoreUserSettings`. Edits spread the existing rule so
 * fields this client does not model survive the round trip.
 */
import type {
  CharacterBazaarNotificationRule,
  DynamicClientSettings,
  EventNotificationRule,
  ForumNotificationRule,
  MiniWorldChangeNotificationRule,
  NewsNotificationRule,
  NotificationSettings,
  OfflineTrainingNotificationRule,
  RaidNotificationRule,
  UserSettings,
} from './types'

export const NOTIFICATION_SETTINGS: NotificationSettings[] = ['none', 'appNotifications', 'appAndPushNotifications']
export const NOTIFICATION_SETTING_LABEL: Record<NotificationSettings, string> = {
  none: 'Off',
  appNotifications: 'In app',
  appAndPushNotifications: 'App + push',
}

export const NEWS_FIELDS: [keyof NewsNotificationRule, string][] = [
  ['cipsoftNews', 'CipSoft news'],
  ['communityNews', 'Community news'],
  ['developmentNews', 'Development news'],
  ['supportNews', 'Support news'],
  ['technicalNews', 'Technical news'],
  ['cipsoftTicker', 'CipSoft ticker'],
  ['communityTicker', 'Community ticker'],
  ['developmentTicker', 'Development ticker'],
  ['supportTicker', 'Support ticker'],
  ['technicalTicker', 'Technical ticker'],
]
export const FORUM_FIELDS: [keyof ForumNotificationRule, string][] = [
  ['communityBoards', 'Community boards'],
  ['supportBoards', 'Support boards'],
  ['tradeBoards', 'Trade boards'],
  ['worldBoards', 'World boards'],
  ['forumTracker', 'CM tracker'],
]
export const EVENT_FIELDS: [keyof EventNotificationRule, string][] = [
  ['globalEventAnnouncements', 'Global event announced'],
  ['globalEventStart', 'Global event starts'],
  ['globalEventEndReminder', 'Global event ending soon'],
  ['worldEventStart', 'World event starts'],
  ['worldEventEnd', 'World event ends'],
]
export const RAID_FIELDS: [keyof RaidNotificationRule & ('areaRevealed' | 'subareaRevealed' | 'raidStarted'), string][] = [
  ['areaRevealed', 'Area revealed'],
  ['subareaRevealed', 'Subarea revealed'],
  ['raidStarted', 'Raid started'],
]
export type TrainingField = Exclude<keyof OfflineTrainingNotificationRule, 'ruleId' | 'ruleName' | 'isEnabled' | 'characterId' | 'characterName'>
export const TRAINING_FIELDS: [TrainingField, string][] = [
  ['sixHoursAscending', '6 h stored'],
  ['oneHourAscending', '1 h to full'],
  ['thirtyMinutesAscending', '30 min to full'],
  ['poolFull', 'Pool full'],
  ['sixHoursDescending', '6 h left'],
  ['oneHourDescending', '1 h left'],
  ['thirtyMinutesDescending', '30 min left'],
  ['poolEmpty', 'Pool empty'],
]
export const VOCATIONS = ['knight', 'paladin', 'sorcerer', 'druid', 'monk'] as const

const ALL: NotificationSettings = 'appAndPushNotifications'
const fill = <K extends string>(fields: [K, string][], v: NotificationSettings) =>
  Object.fromEntries(fields.map(([k]) => [k, v])) as Record<K, NotificationSettings>

/** Settings for an account Observer has none for yet. */
export function emptyUserSettings(): UserSettings {
  return {
    appSetupCompleted: true,
    favouriteCharacters: [],
    newsNotificationRule: fill(NEWS_FIELDS, 'none'),
    raidNotificationRules: [],
    offlineTrainingNotificationRules: [],
    houseNotificationRules: [],
    characterBazaarNotificationRules: [],
    forumNotificationRule: fill(FORUM_FIELDS, 'none'),
    miniWorldChangeNotificationRules: [],
    eventNotificationRule: fill(EVENT_FIELDS, 'none'),
    enablePushNotificationsOverride: false,
  }
}

/** Fill any missing top-level groups so editors can assume they exist. */
export function normalizeUserSettings(s: UserSettings | null | undefined): UserSettings {
  const base = emptyUserSettings()
  if (!s) return base
  return {
    ...base,
    ...s,
    newsNotificationRule: { ...base.newsNotificationRule, ...s.newsNotificationRule },
    forumNotificationRule: { ...base.forumNotificationRule, ...s.forumNotificationRule },
    eventNotificationRule: { ...base.eventNotificationRule, ...s.eventNotificationRule },
    raidNotificationRules: s.raidNotificationRules ?? [],
    offlineTrainingNotificationRules: s.offlineTrainingNotificationRules ?? [],
    houseNotificationRules: s.houseNotificationRules ?? [],
    characterBazaarNotificationRules: s.characterBazaarNotificationRules ?? [],
    miniWorldChangeNotificationRules: s.miniWorldChangeNotificationRules ?? [],
  }
}

const uuid = () => crypto.randomUUID()

export function newMwcRule(world: string, catalogIds: number[]): MiniWorldChangeNotificationRule {
  return { ruleId: uuid(), ruleName: `MWCs ${world}`, isEnabled: true, world, miniworldChanges: catalogIds, notifications: ALL }
}

export function newRaidRule(world: string, regionIds: number[]): RaidNotificationRule {
  return { ruleId: uuid(), ruleName: `Raids ${world}`, world, regionIds, ...fill(RAID_FIELDS, ALL) }
}

export function newBazaarRule(): CharacterBazaarNotificationRule {
  return {
    ruleId: uuid(),
    ruleName: 'Char Bazaar',
    worlds: [],
    worldTypes: [],
    vocations: [],
    battlEyeProtected: true,
    battlEyeInitiallyActive: true,
    notProtected: true,
    characterAuctionStarted: ALL,
  }
}

export function newTrainingRule(characterId: number, characterName: string): OfflineTrainingNotificationRule {
  return { ...fill(TRAINING_FIELDS, 'none'), characterId, characterName, poolFull: ALL, thirtyMinutesDescending: ALL }
}

/** Problem with a rule name, per `/Status` validation parameters, or null when fine. */
export function ruleNameProblem(name: string | undefined, limits: DynamicClientSettings | null): string | null {
  const v = limits?.ruleNameValidationParameters
  const n = name ?? ''
  if (!n.trim()) return 'Give the rule a name.'
  if (v?.maxLength && n.length > v.maxLength) return `At most ${v.maxLength} characters.`
  if (v?.validationRegex) {
    try {
      if (!new RegExp(v.validationRegex).test(n)) return 'Only letters, digits, spaces, apostrophes and dashes.'
    } catch {
      /* server sent a pattern JS can't read; let the server judge */
    }
  }
  return null
}

export type RuleLimits = {
  raid: number
  training: number
  house: number
  bazaar: number
  mwc: number
}

export function ruleLimits(limits: DynamicClientSettings | null): RuleLimits {
  return {
    raid: limits?.maximumRaidNotificationRules ?? 15,
    training: limits?.maximumOfflineTrainingNotificationRules ?? 10,
    house: limits?.maximumHouseNotificationRules ?? 20,
    bazaar: limits?.maximumCharBazaarNotificationRules ?? 10,
    mwc: limits?.maximumMiniWorldChangeNotificationRules ?? 5,
  }
}
