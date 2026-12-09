import { expect, test } from 'bun:test'
import { readScript, readStartupTable, readTravel } from './scripts'

test('reads registered ids, keyed destinations and teleports', () => {
  const lua = `local config = {
  [25018] = { position = Position(32498, 31622, 6) },
  [25019] = { position = {x = 32665, y = 32735, z = 6} },
}
function a.onStepIn(c) c:teleportTo(config[item.actionid].position) end
a:aid(25018, 25019)`
  const s = readScript(lua)
  expect(s.ids).toEqual([25018, 25019])
  expect([...s.keyed]).toEqual([[25018, [[32498, 31622, 6]]], [25019, [[32665, 32735, 6]]]])
  expect(s.teleports).toBe(true)
})

test('reads NPC travel, skipping comments', () => {
  const lua = `local internalNpcName = "Captain Bluebear"
addTravelKeyword("carlin", 110, Position(32387, 31820, 6))
--addTravelKeyword("tibia", 0, Position(32235, 31674, 7))`
  expect(readTravel(lua)).toEqual({ name: 'Captain Bluebear', to: [[32387, 31820, 6]] })
})

test('reads startup tables: id → item positions, skipping comments', () => {
  const lua = `TeleportAction = {
	-- Adventurer's guild exit {x = 11111, y = 22222, z = 7}
	[4253] = {
		itemId = 1949,
		itemPos = {
			{ x = 32209, y = 32292, z = 6 },
			{ x = 32210, y = 32292, z = 6 },
		},
	},
	[5517] = { itemId = 1949, itemPos = { { x = 33459, y = 32267, z = 10 } } },
}`
  expect([...readStartupTable(lua)]).toEqual([
    [4253, [[32209, 32292, 6], [32210, 32292, 6]]],
    [5517, [[33459, 32267, 10]]],
  ])
})
