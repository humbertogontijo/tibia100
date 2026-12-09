import { expect, test } from 'bun:test'
import { fingerprint } from './fingerprint'

// Tiles 0..99 on one row; pockets: 1 = tiles 0-9, 2 = tiles 10-19, 3 = tiles 50-59 (outside the box).
const pocketOf = new Int32Array(100)
for (let i = 0; i < 10; i++) (pocketOf[i] = 1), (pocketOf[10 + i] = 2), (pocketOf[50 + i] = 3)
const xy = (i: number): [number, number] => [i, 0]
const at = (name: string, i: number, n = 1) => Array.from({ length: n }, () => ({ name, i }))

test('a pocket of mostly listed creatures inside the box is matched, not one of mostly others', () => {
  const spawns = [...at('Rotworm', 1, 4), ...at('Carrion Worm', 2), ...at('Rat', 12, 6), ...at('Rotworm', 13), ...at('Rotworm', 51, 9)]
  const lists = [['Rotworm', 'Carrion Worm'], ['Rat'], ['Rat', 'Cave Rat'], ['Dragon']]
  const m = fingerprint([{ sub: 7, creatures: lists[0]!, box: [0, 0, 40, 0] }], lists, spawns, pocketOf, xy)
  expect(m.map((x) => [x.sub, x.pocket])).toEqual([[7, 1]])
  expect(m[0]!.spawns).toBe(5)
})

test('a pocket two subareas want goes to the better share', () => {
  const spawns = [...at('Larva', 1, 3), ...at('Scarab', 2, 3)]
  const lists = [['Larva', 'Scarab'], ['Larva'], ['Dragon']]
  const m = fingerprint(
    [
      { sub: 1, creatures: lists[0]!, box: [0, 0, 40, 0] },
      { sub: 2, creatures: lists[1]!, box: [0, 0, 40, 0] },
    ],
    lists,
    spawns,
    pocketOf,
    xy,
  )
  expect(m.map((x) => x.sub)).toEqual([1])
})
