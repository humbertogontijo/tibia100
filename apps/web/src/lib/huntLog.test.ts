import { expect, test } from 'bun:test'
import { testCatalog } from '../data/catalog.fixtures'
import { newCharacter } from '../data/characters'
import { applyHunt, parseHuntLog, planHunt } from './huntLog'

const LOG = `Session data: From 2026-12-08, 14:02:11 to 2026-12-08, 15:10:44
Session: 01:08h
Raw XP Gain: 1,234,567
XP Gain: 1,851,850
Loot: 456,789
Supplies: 123,456
Balance: 333,333
Killed Monsters:
  250x dragon
  3x dragon lord
  1x the old whopper
  4x training dummy
Looted Items:
  12x dragon ham
`

const catalog = testCatalog({
  bestiary: [
    { key: 'dragon', name: 'Dragon', difficulty: 'Easy', steps: [] },
    { key: 'dragon-lord', name: 'Dragon Lord', difficulty: 'Hard', steps: [] },
  ],
  bosstiary: [{ key: 'the-old-whopper', name: 'The Old Whopper', class: 'Nemesis', steps: [] }],
})

test('reads the session and its kill list, not the loot', () => {
  const r = parseHuntLog(LOG)
  expect(r.ok).toBe(true)
  if (!r.ok) return
  expect(r.session.from).toBe('2026-12-08, 14:02:11')
  expect(r.session.kills).toEqual([
    { name: 'dragon', count: 250 },
    { name: 'dragon lord', count: 3 },
    { name: 'the old whopper', count: 1 },
    { name: 'training dummy', count: 4 },
  ])
})

test('rejects text that is not a hunting session', () => {
  expect(parseHuntLog('hello')).toEqual({ ok: false, error: 'noSession' })
  expect(parseHuntLog('Session data: From 2026-12-08, 14:02:11 to 2026-12-08, 15:10:44\nKilled Monsters:\nLooted Items:\n')).toEqual({ ok: false, error: 'noKills' })
})

test('adds kills on top of the saved count and only raises steps', () => {
  const r = parseHuntLog(LOG)
  if (!r.ok) throw new Error('parse')
  // Dragon (Easy: 25 / 250 / 500): 300 saved + 250 → finished. Dragon Lord started, count unknown.
  let c = newCharacter({ name: 'X', bestiary: ['dragon', 'dragon-lord'], steps: { bestiary: { dragon: 3, 'dragon-lord': 2 } }, kills: { bestiary: { dragon: 300 } } })
  const plan = planHunt(catalog, c, r.session)
  expect(plan.unknown).toEqual([{ name: 'training dummy', count: 4 }])
  const dragon = plan.gains.find((g) => g.key === 'dragon')!
  expect(dragon.after).toEqual({ step: 4, kills: 550, killsAtLeast: 550 })
  const lord = plan.gains.find((g) => g.key === 'dragon-lord')!
  expect(lord.after.kills).toBeNull()
  expect(lord.after.step).toBe(2)
  expect(lord.stepUp).toBe(false)
  const boss = plan.gains.find((g) => g.key === 'the-old-whopper')!
  expect(boss).toMatchObject({ metric: 'bosstiary', before: { step: null, kills: null }, after: { step: 1, kills: 1 }, stepUp: true })

  c = applyHunt(c, plan.gains)
  expect(c.steps?.bestiary?.dragon).toBe(4)
  expect(c.kills?.bestiary?.dragon).toBe(550)
  expect(c.kills?.bestiary?.['dragon-lord']).toBeUndefined()
  expect(c.bosstiary).toEqual(['the-old-whopper'])
  expect(c.steps?.bosstiary?.['the-old-whopper']).toBe(1)
})
