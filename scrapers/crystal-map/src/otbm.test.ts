import { expect, test } from 'bun:test'
import { readTiles, type MapTile } from './otbm'

const u16 = (n: number) => [n & 0xff, n >> 8]

test('reads tiles, inline and child items, and their action ids and destinations', () => {
  // root(0) > map data(2) > tile area(4) at 32000,31000,7 > tile(5) +1,+2 with inline ground 100
  //   > item 1387 with aid 0xFE (escaped) and a destination; and an item inside it (skipped).
  const bytes = [
    0, 0, 0, 0,
    0xfe, 0, 0xfe, 2,
    0xfe, 4, ...u16(32000), ...u16(31000), 7,
    0xfe, 5, 1, 2, 9, ...u16(100),
    0xfe, 6, ...u16(1387), 4, 0xfd, 0xfe, 0, 8, ...u16(32100), ...u16(31100), 8,
    0xfe, 6, ...u16(5), 0xff,
    0xff,
    0xff, 0xff, 0xff, 0xff,
  ]
  const tiles: MapTile[] = []
  readTiles(new Uint8Array(bytes), (t) => tiles.push(t))
  expect(tiles).toEqual([
    { x: 32001, y: 31002, z: 7, house: false, items: [{ id: 100 }, { id: 1387, aid: 0xfe, dest: [32100, 31100, 8] }] },
  ])
})
