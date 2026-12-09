import { expect, test } from 'bun:test'
import { DOWN, NORTH, SOUTH_ALT } from './items'
import { floorChangeDestination, key, upstairs } from './links'

test('stairs up go one floor up in their direction', () => {
  expect(floorChangeDestination(100, 200, 8, NORTH, new Map())).toEqual([100, 199, 7])
})

test('a hole drops you beside the stairs below', () => {
  const flags = new Map([[key(100, 200, 8), NORTH]])
  expect(floorChangeDestination(100, 200, 7, DOWN, flags)).toEqual([100, 201, 8])
  const alt = new Map([[key(100, 199, 8), SOUTH_ALT]])
  expect(floorChangeDestination(100, 200, 7, DOWN, alt)).toEqual([100, 198, 8])
  expect(upstairs(5, 5, 9)).toEqual([5, 6, 8])
})
