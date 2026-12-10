import { expect, test } from 'bun:test'
import { floorImageUrl, TIBIAMAPS_MAP_DATA } from './index'

test('floor image urls', () => {
  expect(floorImageUrl(7, 'map')).toBe(`${TIBIAMAPS_MAP_DATA}/floor-07-map.png`)
  expect(floorImageUrl('15', 'path')).toBe(`${TIBIAMAPS_MAP_DATA}/floor-15-path.png`)
})
