import { expect, test } from 'bun:test'
import { cellMayFit, dirFits, fits, parseExiva, rangeOf, type Cast } from './exiva'

test('reads Find Person and Find Fiend results', () => {
  expect(parseExiva('12:01:33 Eternal Oblivion is very far to the south-east.')).toEqual({ range: 'veryFar', dir: 'south-east', level: 'any' })
  expect(parseExiva('Bob is far to the west.')).toEqual({ range: 'far', dir: 'west', level: 'any' })
  expect(parseExiva('Bob is to the north.')).toEqual({ range: 'near', dir: 'north', level: 'same' })
  expect(parseExiva('Bob is on a lower level to the north-west.')).toEqual({ range: 'near', dir: 'north-west', level: 'lower' })
  expect(parseExiva('Bob is above you.')).toEqual({ range: 'next', dir: null, level: 'higher' })
  expect(parseExiva('The fiend is far to the east. Be prepared to find a creature of difficulty level “Medium”.')).toEqual({
    range: 'far',
    dir: 'east',
    level: 'any',
    difficulty: 'medium',
  })
  expect(parseExiva('A fiend is standing next to you. Be prepared to find a creature of difficulty level "unknown".')).toMatchObject({ range: 'next', difficulty: 'unknown' })
  expect(parseExiva('hello there')).toBeNull()
})

test('distance is square, with the TibiaMaps breakpoints', () => {
  expect(rangeOf(4, -4)).toBe('next')
  expect(rangeOf(99, 50)).toBe('near')
  expect(rangeOf(-100, 0)).toBe('far')
  expect(rangeOf(250, 250)).toBe('far')
  expect(rangeOf(0, 251)).toBe('veryFar')
})

test('directions split at 2.42 : 1, edge squares count both ways', () => {
  expect(dirFits(10, 0, 'east')).toBe(true)
  expect(dirFits(10, -2, 'east')).toBe(true)
  expect(dirFits(10, -10, 'north-east')).toBe(true)
  expect(dirFits(10, -10, 'east')).toBe(false)
  // 24 : 10 is right at the line: either.
  expect(dirFits(24, -10, 'east')).toBe(true)
  expect(dirFits(24, -10, 'north-east')).toBe(true)
  expect(dirFits(0, 50, 'south')).toBe(true)
})

test('casts intersect', () => {
  const a: Cast = { exiva: parseExiva('X is to the east.')!, from: [1000, 1000, 7] }
  const b: Cast = { exiva: parseExiva('X is to the north.')!, from: [1050, 1080, 7] }
  expect(fits(a.exiva, a.from, [1050, 1000, 7])).toBe(true)
  expect(fits(a.exiva, a.from, [1050, 1000, 6])).toBe(false)
  expect(cellMayFit([a, b], 1040, 992, 7, 16)).toBe(true)
  expect(cellMayFit([a, b], 1200, 992, 7, 16)).toBe(false)
})
