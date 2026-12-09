import { expect, test } from 'bun:test'
import { DOWN, NORTH, parseItems } from './items'

test('reads floor changes and types, for single ids and ranges', () => {
  const xml = `<items>
    <item id="1" name="stairs"><attribute key="floorchange" value="north"/></item>
    <item fromid="10" toid="12" name="hole"><attribute key="floorchange" value="down"/></item>
    <item id="20" name="door"><attribute key="type" value="door"/></item>
    <item id="30" name="plain"/>
  </items>`
  const { floorChange, types } = parseItems(xml)
  expect([...floorChange]).toEqual([[1, NORTH], [10, DOWN], [11, DOWN], [12, DOWN]])
  expect([...types]).toEqual([[20, 'door']])
})
