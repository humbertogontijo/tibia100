import { describe, expect, test } from 'bun:test'
import { mapperCoords } from './wikiPages'

describe('mapperCoords', () => {
  test('reads positional coordinates', () => {
    expect(mapperCoords('{{Mapper Coords|129.210|126.20|12|4|text=here}}')).toEqual([[33234, 32276, 12]])
  })
  test('skips named arguments written first', () => {
    expect(mapperCoords('{{Mapper Coords|text=here|127.191|123.106|13|2|1|0.50.5}}')).toEqual([[32703, 31594, 13]])
  })
  test('ignores a template without coordinates', () => {
    expect(mapperCoords('{{Mapper Coords|text=here}}')).toEqual([])
  })
})
