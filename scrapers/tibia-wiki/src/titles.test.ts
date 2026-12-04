import { describe, expect, test } from 'bun:test'
import { parseTitlesWikitext } from './titles'

const SAMPLE = `=== Titles ===
Intro text.

{| class="wikitable sortable" style="text-align: center;"
! Name !! style="width: 100px;" | Permanent? !! In-Game Description !! Notes !! Implemented
|-
| {{Anchor|Beastly}} [[Beastly]] || {{Yes No|yes}} || Reached 2000 charm points. Quite beastly!||  || [[Winter Update 2023]]
|-
| {{Anchor|Blood Moon Hunter}} [[Blood Moon Hunter]] / {{Anchor|Blood Moon Huntress}} [[Blood Moon Huntress|Huntress]] || {{Yes No|no}} || Unlocked All ''[[Bestiary/Classes#Lycanthrope|Lycanthrope]]'' Bestiary entries. ||  || [[Summer Update 2019]]
|-
| {{Anchor|Cleansing Conqueror}} [[Cleansing Conqueror]] / {{Anchor|Cleansing Conqueress}} [[Cleansing Conqueress]]|| {{Yes No|yes}} || Complete [[Rotten Blood Quest]]. || || [[Winter Update 2023]]
|-
| {{Anchor|King of Demon}} [[King of Demon|King]] / {{Anchor|Queen of Demon}} [[Queen of Demon|Queen of Demon]] || {{Yes No|yes}} || Defeat [[Morshabaal]] 5 times. || || [[Summer Update 2022]]
|}

== References ==`

describe('parseTitlesWikitext', () => {
  const titles = parseTitlesWikitext(SAMPLE)
  const by = Object.fromEntries(titles.map((t) => [t.slug, t]))

  test('parses every row', () => {
    expect(titles.map((t) => t.name)).toEqual(['Beastly', 'Blood Moon Hunter', 'Cleansing Conqueror', 'King of Demon'])
    expect(by.kingofdemon?.female).toBe('Queen of Demon')
  })

  test('reads permanence, description and update', () => {
    expect(by.beastly).toMatchObject({
      permanent: true,
      description: 'Reached 2000 charm points. Quite beastly!',
      implemented: 'Winter Update 2023',
      female: null,
    })
    expect(by.bloodmoonhunter?.permanent).toBe(false)
    expect(by.bloodmoonhunter?.description).toBe('Unlocked All Lycanthrope Bestiary entries.')
  })

  test('expands a one-word female form and keeps cells glued to ||', () => {
    expect(by.bloodmoonhunter?.female).toBe('Blood Moon Huntress')
    expect(by.cleansingconqueror).toMatchObject({ female: 'Cleansing Conqueress', permanent: true })
  })
})
