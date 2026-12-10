import { describe, expect, test } from 'bun:test'
import { bossPins } from './bossPins.ts'

describe('bossPins', () => {
  test("the wiki's own spot wins over Crystal's", () => {
    // Amenef the Burning: the wiki pins the teleport, Crystal the room behind it.
    expect(bossPins([[33849, 31787, 10, 'room']], [[33819, 31773, 10, 'location']]).pins).toEqual([[33819, 31773, 10]])
  })

  test('without a wiki spot: the lever before the room', () => {
    // Duke Krule: Grave Danger's lever and room, far from the Ancient Temple the wiki names.
    const r = bossPins([[33454, 31493, 13, 'lever'], [33456, 31473, 13, 'room']], [[32356, 32170, 7, 'place']])
    expect(r.pins).toEqual([[33454, 31493, 13]])
  })

  test("world spawns and raids, each where it shows up, before a room", () => {
    expect(bossPins([[32100, 32100, 8, 'room'], [32000, 32000, 7, 'spawn'], [32050, 32000, 7, 'raid']], []).pins).toEqual([
      [32000, 32000, 7],
      [32050, 32000, 7],
    ])
  })

  test('drops a spawn or raid far from the place the wiki names', () => {
    const r = bossPins([[32427, 31131, 15, 'raid']], [[32417, 32119, 15, 'place']])
    expect(r.pins).toEqual([])
    expect(r.dropped).toHaveLength(1)
  })

  test("leaves out the wiki's place and Crystal's weak matches", () => {
    expect(bossPins([[32000, 32000, 7, 'nearby']], [[32250, 32000, 7, 'place']]).pins).toEqual([])
  })
})
