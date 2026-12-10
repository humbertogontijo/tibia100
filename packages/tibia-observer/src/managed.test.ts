import { describe, expect, it } from 'bun:test'
import { isManagedWorld, reconcileManagedRules, trainingCharacters, watchedWorlds, type ReconcileInput } from './managed'
import { emptyUserSettings, type RuleLimits } from './rules'
import type { CharacterData, MiniWorldChangeNotificationRule, UserSettings } from './types'

const limits: RuleLimits = { raid: 15, training: 10, house: 20, bazaar: 10, mwc: 5 }

function run(settings: UserSettings, worlds: string[], extra: Partial<ReconcileInput> = {}) {
  let n = 0
  return reconcileManagedRules({
    settings,
    worlds,
    created: [],
    mwcIds: [1, 2, 3],
    explored: [
      { world: 'Antica', exploredAreas: [{ areaId: 20, name: 'B' }, { areaId: 10, name: 'A' }] },
      { world: 'Bona', exploredAreas: [{ areaId: 10, name: 'A' }] },
    ],
    limits,
    newId: () => `id${++n}`,
    ...extra,
  })
}

const mwcRule = (p: Partial<MiniWorldChangeNotificationRule>): MiniWorldChangeNotificationRule => ({
  ruleId: 'user',
  ruleName: 'Mine',
  isEnabled: true,
  world: 'Antica',
  miniworldChanges: [],
  notifications: 'none',
  ...p,
})

const char = (name: string, world: string, level: number) => ({ name, world, level }) as CharacterData

describe('watchedWorlds', () => {
  it('watches only the site characters\' worlds, in site order; the account lends its spelling', () => {
    const w = watchedWorlds(
      [
        { name: 'Alt', world: 'bona' },
        { name: 'Main', world: 'Antica' },
      ],
      [char('Low', 'Belobra', 8), char('High', 'Bona', 300)],
    )
    expect(w.map((x) => x.world)).toEqual(['Bona', 'Antica'])
    expect(w[0]).toEqual({ world: 'Bona', sources: ['site', 'account'], characters: ['Alt'] })
    expect(w[1]).toEqual({ world: 'Antica', sources: ['site'], characters: ['Main'] })
  })

  it('ignores characters without a world', () => {
    expect(watchedWorlds([{ name: 'X', world: ' ' }], [])).toEqual([])
  })
})

describe('reconcileManagedRules', () => {
  it('creates one rule of each kind per world and turns events on', () => {
    const r = run(emptyUserSettings(), ['Antica'])
    expect(r.changed).toBe(true)
    expect(r.settings.miniWorldChangeNotificationRules).toEqual([
      { ruleId: 'id1', ruleName: 'Tibia100 Antica', isEnabled: true, world: 'Antica', miniworldChanges: [1, 2, 3], notifications: 'appNotifications' },
    ])
    expect(r.settings.raidNotificationRules).toEqual([
      {
        ruleId: 'id2',
        ruleName: 'Tibia100 Antica',
        isEnabled: true,
        world: 'Antica',
        regionIds: [10, 20],
        areaRevealed: 'appNotifications',
        subareaRevealed: 'appNotifications',
        raidStarted: 'appNotifications',
      },
    ])
    expect(Object.values(r.settings.eventNotificationRule).every((v) => v === 'appNotifications')).toBe(true)
    expect(r.created).toEqual(['id1', 'id2'])
  })

  it('is a no-op the second time', () => {
    const first = run(emptyUserSettings(), ['Antica'])
    const again = run(first.settings, ['Antica'], { created: first.created })
    expect(again.changed).toBe(false)
    expect(again.created).toEqual(first.created)
  })

  it('takes over a user rule for the world, keeping its name and push setting', () => {
    const s = { ...emptyUserSettings(), miniWorldChangeNotificationRules: [mwcRule({ isEnabled: false, miniworldChanges: [2], notifications: 'appAndPushNotifications' })] }
    const r = run(s, ['antica'])
    expect(r.settings.miniWorldChangeNotificationRules).toEqual([
      mwcRule({ isEnabled: true, miniworldChanges: [1, 2, 3], notifications: 'appAndPushNotifications' }),
    ])
    expect(r.created).toEqual(['id1']) // only the raid rule is ours
  })

  it('folds duplicate rules for a watched world into one', () => {
    const s = {
      ...emptyUserSettings(),
      miniWorldChangeNotificationRules: [
        mwcRule({ ruleId: 'a', miniworldChanges: [9] }),
        mwcRule({ ruleId: 'b', notifications: 'appAndPushNotifications', miniworldChanges: [8] }),
      ],
    }
    const [rule, ...rest] = run(s, ['Antica']).settings.miniWorldChangeNotificationRules
    expect(rest).toEqual([])
    expect(rule).toMatchObject({ ruleId: 'a', miniworldChanges: [1, 2, 3, 8, 9], notifications: 'appAndPushNotifications' })
  })

  it("leaves rules for worlds it doesn't watch alone", () => {
    const other = mwcRule({ ruleId: 'x', world: 'Bona', isEnabled: false })
    const s = { ...emptyUserSettings(), miniWorldChangeNotificationRules: [other, mwcRule({ ruleId: 'y', world: 'Bona' })] }
    expect(run(s, ['Antica']).settings.miniWorldChangeNotificationRules.slice(0, 2)).toEqual(s.miniWorldChangeNotificationRules)
  })

  it('removes only its own rules when a world stops being watched', () => {
    const first = run(emptyUserSettings(), ['Antica', 'Bona'])
    const withUser = {
      ...first.settings,
      miniWorldChangeNotificationRules: [...first.settings.miniWorldChangeNotificationRules, mwcRule({ ruleId: 'u', world: 'Calmera' })],
    }
    const r = run(withUser, ['Bona'], { created: [...first.created, 'gone'] })
    expect(r.settings.miniWorldChangeNotificationRules.map((x) => x.world)).toEqual(['Bona', 'Calmera'])
    expect(r.settings.raidNotificationRules.map((x) => x.world)).toEqual(['Bona'])
    // MWC rules got id1 (Antica), id2 (Bona); raid rules id3 (Antica), id4 (Bona).
    expect(r.created.sort()).toEqual(['id2', 'id4'])
  })

  it('skips worlds once the rule slots are full', () => {
    const r = run(emptyUserSettings(), ['A', 'B', 'C'], { limits: { ...limits, mwc: 2 } })
    expect(r.mwc).toEqual(['A', 'B'])
    expect(r.skipped).toEqual({ mwc: ['C'], raid: [] })
  })
})

describe('isManagedWorld', () => {
  it('matches case-insensitively', () => {
    const watch = { worlds: [], mwc: ['Antica'], raid: [], skipped: { mwc: [], raid: [] }, syncedAt: null, error: null }
    expect(isManagedWorld(watch, 'mwc', 'antica')).toBe(true)
    expect(isManagedWorld(watch, 'raid', 'Antica')).toBe(false)
  })
})

describe('managed raid rules', () => {
  it('switches a disabled raid rule back on', () => {
    const s = {
      ...emptyUserSettings(),
      raidNotificationRules: [{ ruleId: 'r', ruleName: 'Tibia100 Antica', isEnabled: false, world: 'Antica', regionIds: [10, 20] }],
    }
    const r = run(s, ['Antica'])
    expect(r.settings.raidNotificationRules[0]).toMatchObject({ isEnabled: true, raidStarted: 'appNotifications' })
    expect(r.changed).toBe(true)
  })

  it('lists only the world\'s explored regions (Observer rejects unexplored ones)', () => {
    const s = {
      ...emptyUserSettings(),
      raidNotificationRules: [{ ruleId: 'r', ruleName: 'Tibia100 Bona', isEnabled: true, world: 'Bona', regionIds: [5, 10, 20] }],
    }
    expect(run(s, ['Bona']).settings.raidNotificationRules[0]!.regionIds).toEqual([10])
  })
})

describe('managed training rules', () => {
  const chars = [
    { characterId: 11, name: 'Main' },
    { characterId: 22, name: 'Alt' },
  ]

  it('finds the site characters on the account by name', () => {
    expect(
      trainingCharacters(
        [
          { name: 'alt', world: 'Bona' },
          { name: 'Elsewhere', world: 'Bona' },
        ],
        [{ ...char('Alt', 'Bona', 100), characterId: 22 }],
      ),
    ).toEqual([{ characterId: 22, name: 'Alt' }])
  })

  it('adds one rule per character with the estimate\'s thresholds on, the rest off', () => {
    const r = run(emptyUserSettings(), [], { trainingCharacters: chars })
    expect(r.training).toEqual(['Main', 'Alt'])
    const rule = r.settings.offlineTrainingNotificationRules[0]!
    expect(rule).toMatchObject({ ruleId: 'id1', ruleName: 'Tibia100 Main', isEnabled: true, characterId: 11, characterName: 'Main', poolFull: 'appNotifications', thirtyMinutesAscending: 'none' })
    expect(r.created).toEqual(['training:11', 'training:22'])
    expect(run(r.settings, [], { trainingCharacters: chars, created: r.created }).changed).toBe(false)
  })

  it('keeps the user\'s own rule and choices, lifting only what the estimate needs', () => {
    const s = { ...emptyUserSettings(), offlineTrainingNotificationRules: [{ ruleId: '00000000-0000-0000-0000-000000000000', isEnabled: false, characterId: 11, characterName: 'Main', poolFull: 'appAndPushNotifications' as const }] }
    const r = run(s, [], { trainingCharacters: chars.slice(0, 1) })
    expect(r.settings.offlineTrainingNotificationRules).toHaveLength(1)
    expect(r.settings.offlineTrainingNotificationRules[0]!.ruleId).toBe('id1')
    expect(r.settings.offlineTrainingNotificationRules[0]).toMatchObject({
      ruleName: 'Tibia100 Main',
      poolFull: 'appAndPushNotifications',
      poolEmpty: 'appNotifications',
    })
    expect(r.created).toEqual([])
  })

  it('removes its own rules for characters gone, and skips when slots run out', () => {
    const first = run(emptyUserSettings(), [], { trainingCharacters: chars })
    const r = run(first.settings, [], { trainingCharacters: chars.slice(1), created: first.created })
    expect(r.settings.offlineTrainingNotificationRules.map((x) => x.characterId)).toEqual([22])
    const full = run(emptyUserSettings(), [], { trainingCharacters: chars, limits: { ...limits, training: 1 } })
    expect(full.training).toEqual(['Main'])
    expect(full.trainingSkipped).toEqual(['Alt'])
  })
})
