import { describe, expect, test } from 'bun:test'
import { readLua, readRaid, readWorldSpawns } from './bosses'

const bosses = new Map(['Outburst', 'Deathstrike', 'Ratmiral Blackwhiskers', 'Court Warlock', 'Ghazbaran', 'Willi Wasp', 'Heoni'].map((n) => [n.toLowerCase(), n]))
const want = (s: string) => bosses.get(s.toLowerCase())
const pts = (src: string) => readLua(src, want, 'f.lua').map((p) => [p.name, ...p.pos, p.kind])

describe('readLua', () => {
  test('a BossLever config: the room, and the lever', () => {
    const src = `local config = {
	boss = {
		name = "Outburst",
		position = Position(32234, 31284, 14),
	},
	playerPositions = {
		{ pos = Position(32207, 31284, 14), teleport = Position(32234, 31292, 14) },
	},
}
local lever = BossLever(config)
lever:position({ x = 32207, y = 31283, z = 14 })`
    expect(pts(src)).toEqual([
      ['Outburst', 32234, 31284, 14, 'room'],
      ['Outburst', 32207, 31283, 14, 'lever'],
    ])
  })

  test("a table naming the boss beside other position fields picks the boss's", () => {
    const src = `warzoneConfig = {
	[45700] = {
		center = Position(33110, 31965, 10),
		bossResp = Position(33102, 31956, 10),
		boss = "Deathstrike",
		teleportTo = Position(33096, 31955, 10),
	},
}`
    expect(pts(src)).toEqual([['Deathstrike', 33102, 31956, 10, 'room']])
  })

  test('createMonster with a position held in a variable', () => {
    const src = `local ratmiralPosition = Position(33900, 31370, 15)
local m = Game.createMonster("Ratmiral Blackwhiskers", ratmiralPosition, true, true)`
    expect(pts(src)).toEqual([['Ratmiral Blackwhiskers', 33900, 31370, 15, 'script']])
  })

  test('a file about one boss: its center and lever variables', () => {
    const src = `local BOSS_NAME = "Court Warlock"
local ARENA_CENTER = Position(33838, 32141, 2)
local LEVER_POSITION = Position(33843, 32147, 3)
local EXIT = Position(33000, 32000, 7)`
    expect(pts(src)).toEqual([
      ['Court Warlock', 33838, 32141, 2, 'room'],
      ['Court Warlock', 33843, 32147, 3, 'lever'],
    ])
  })

  test('ignores names that are not bosses and positions off the map', () => {
    expect(pts(`Game.createMonster("Rat", Position(32000, 32000, 7))`)).toEqual([])
    expect(pts(`Game.createMonster("Outburst", Position(10000, 10000, 7))`)).toEqual([])
  })
})

describe('readRaid', () => {
  test('single spawns at their tile, area spawns at the middle', () => {
    const xml = `<raid>
	<singlespawn delay="60000" name="Ghazbaran" x="32228" y="31163" z="15"/>
	<areaspawn delay="1" fromx="32290" fromy="31683" fromz="7" tox="32400" toy="31739" toz="7">
		<monster name="Willi Wasp" amount="1" />
		<monster name="Wasp" amount="25" />
	</areaspawn>
</raid>`
    expect(readRaid(xml, (n) => !!want(n), 'r.xml').map((p) => [p.name, ...p.pos])).toEqual([
      ['Ghazbaran', 32228, 31163, 15],
      ['Willi Wasp', 32345, 31711, 7],
    ])
  })
})

describe('readWorldSpawns', () => {
  test('offsets from the spawn center, the floor as given', () => {
    const xml = `<monsters>
	<monster centerx="33230" centery="31750" centerz="4" radius="3">
		<monster name="Heoni" x="2" y="-1" z="4" spawntime="60" />
		<monster name="Rat" x="0" y="0" z="4" spawntime="60" />
	</monster>
</monsters>`
    expect(readWorldSpawns(xml, (n) => !!want(n), 'w.xml').map((p) => [p.name, ...p.pos, p.kind])).toEqual([['Heoni', 33232, 31749, 4, 'spawn']])
  })
})
