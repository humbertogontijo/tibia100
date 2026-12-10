import { describe, expect, test } from 'bun:test'
import { busiestSquare, floorsOf, type SpawnSquare } from './spawns'

describe('spawns', () => {
  const squares: SpawnSquare[] = [
    [100, 100, 7, 1],
    [116, 100, 7, 3],
    [500, 500, 7, 3],
    [100, 100, 8, 9],
  ]
  test('floors are ordered by spawn count', () => {
    expect(floorsOf(squares)).toEqual([
      { z: 8, n: 9 },
      { z: 7, n: 7 },
    ])
  })
  test('the busiest square counts its neighbours', () => {
    expect(busiestSquare(squares, 7, 16)).toEqual([100, 100, 7, 1])
    expect(busiestSquare(squares, 3, 16)).toBeNull()
  })
})

