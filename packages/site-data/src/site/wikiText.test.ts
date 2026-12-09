import { describe, expect, test } from 'bun:test'
import { raidPlaces } from './wikiText.ts'

describe('raidPlaces', () => {
  test('no raid mentioned', () => {
    expect(raidPlaces('[[Hydra Mountain]], large spawn.')).toBeUndefined()
    expect(raidPlaces('[[Podzilla Bottom]], a Quara Raider spawn')).toBeUndefined()
  })
  test('only the sentences that mention a raid; a "<Town> Raids" page is the town', () => {
    expect(
      raidPlaces('Steppe of [[Zao]], [[Lion\'s Rock]]. Also [[Ankrahmun Raids|raids]] desert north of [[Ankrahmun]].'),
    ).toEqual(['Ankrahmun'])
  })
  test('every place when the raid sentence links none', () => {
    expect(
      raidPlaces('First floor of [[Vampire Crypts]] ({{Mapper Coords|128.211|126.139|12|4|text=here}}), only as a raid boss.'),
    ).toEqual(['Vampire Crypts'])
    expect(raidPlaces('Spawns randomly and during 3 different raids:\n* When orcs are invading [[Zzaion]], it spawns near the gate.')).toEqual(['Zzaion'])
  })
  test('drops the Raid page itself', () => {
    expect(raidPlaces('Announced in a random city. See [[Raid#Grynch Clan Goblin|raids]] in [[Thais]].')).toEqual(['Thais'])
  })
})
