import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isJunkEntry, normalizeVocation, questKey } from './canon.ts'
import { parseDetailsHtml } from './details_html.ts'

const html = new TextDecoder('iso-8859-1').decode(
  readFileSync(join(import.meta.dir, '..', 'fixtures', 'auction-details.html')),
)
const parsed = parseDetailsHtml(html)

describe('parseDetailsHtml (real auction fixture)', () => {
  test('achievements resolve to numeric ids, nothing unknown', () => {
    expect(parsed.achievement_ids.length).toBeGreaterThan(200)
    expect(parsed.achievement_ids.every((id) => /^\d+$/.test(id))).toBe(true)
    // The titles are kept as shown: they're what facts store.
    expect(parsed.achievement_names.length).toBe(parsed.achievement_ids.length)
    expect(parsed.achievement_names).toContain('Yalahari of Wisdom')
    expect(parsed.unknown_achievements).toEqual([])
  })

  test('bestiary uses the name column, not the step column', () => {
    expect(parsed.bestiary_slugs).toContain('acidblob')
    expect(parsed.bestiary_slugs).toContain('acolyteofthecult')
    expect(parsed.bestiary_slugs.some((s) => /^\d+$/.test(s))).toBe(false)
    expect(parsed.bosstiary_slugs).toContain('abyssador')
  })

  test('no pagination footers or concatenated tables leak into any list', () => {
    for (const list of [
      parsed.achievement_ids,
      parsed.bestiary_slugs,
      parsed.bosstiary_slugs,
      parsed.quest_keys,
    ]) {
      expect(list.filter(isJunkEntry)).toEqual([])
    }
  })

  test('quest lines are canonical slugs', () => {
    expect(parsed.quest_keys).toContain('25_years_of_tibia')
    expect(parsed.quest_keys.every((q) => /^[a-z0-9_]+$/.test(q))).toBe(true)
  })

  test('outfits/mounts from page 1 plus pagination info', () => {
    expect(parsed.outfit_slugs).toContain('128:3')
    expect(parsed.mount_ids.length).toBeGreaterThan(0)
    expect(parsed.pages.Mounts).toBe(2)
    expect(parsed.pages.Outfits).toBe(2)
  })
})

describe('parseDetailsHtml details (everything else on the page)', () => {
  const d = parsed.details

  test('general block: numbers, booleans, dates, and text as shown', () => {
    expect(d.general.hit_points).toBe(6175)
    expect(d.general.experience).toBe(3696420256)
    expect(d.general.achievement_points).toBe(589)
    expect(d.general.boss_points).toBe(6665)
    expect(d.general.charm_expansion).toBe(true)
    expect(d.general.permanent_weekly_task_expansion).toBe(false)
    expect(d.general.creation_date).toBe('2023-02-08T10:12:20+00:00')
    expect(d.general.blessings).toBe('7/7')
    expect(d.general.exalted_dust).toBe('197/266')
  })

  test('auction start, skills, blessings and charms', () => {
    expect(d.auction_start).toBe('2026-03-22T09:05:00+00:00')
    expect(d.skills.distance_fighting).toEqual([119, 92.21])
    expect(d.skills.magic_level).toEqual([34, 60.26])
    expect(d.blessings["Adventurer's Blessing"]).toBe(0)
    expect(d.blessings['Twist of Fate']).toBe(1)
    expect(d.charms['Divine Wrath']).toEqual(['Major', 2, 1500])
  })

  test('bestiary and bosstiary keep step and kills, keyed like the slug lists', () => {
    expect(d.bestiary.acidblob).toEqual([1, 38, 0])
    expect(d.bosstiary.abyssador).toEqual([3, 172])
    expect(Object.keys(d.bestiary).sort()).toEqual(parsed.bestiary_slugs)
    expect(Object.keys(d.bosstiary).sort()).toEqual(parsed.bosstiary_slugs)
  })

  test('wiki parentheticals: 1:1 aliases and multi-row variants', () => {
    expect(d.bestiary.fishcreature).toEqual([2, 16, 0])
    expect(d.bestiary.monkcreature?.[0]).toBe(4)
    expect(parsed.bestiary_slugs).not.toContain('fish')
    expect(parsed.bestiary_slugs).not.toContain('butterfly')
    expect(parsed.bestiary_slugs).toContain('butterflypurple')
    expect(parsed.bestiary_slugs).toContain('butterflyblue')
    expect(parsed.bestiary_slugs).toContain('butterflyred')
    expect(d.bestiary.butterflypurple).toEqual([4, 151, 0])
    expect(d.bestiary.butterflyblue).toEqual([4, 41, 0])
    expect(d.bestiary.butterflyred).toEqual([3, 19, 0])
  })

  test('items keep amounts; store items and familiars are captured', () => {
    expect(d.items['761']).toBe(59)
    expect(d.items['637']).toBe(1)
    expect(d.store_items['23374']).toBe(285)
    expect(d.familiars).toEqual(['992'])
    expect(parsed.item_keys).toEqual(Object.keys(d.items).sort())
  })

  test('titles skip the note row; proficiencies, gems and talisman parse', () => {
    expect(d.titles).toHaveLength(28)
    expect(d.titles.some((t) => /updated on/i.test(t))).toBe(false)
    expect(d.proficiencies['falcon bow']).toEqual([5, 5, 30000000, 1])
    expect(d.gems[0]).toEqual(['Marksman Gem', '+2% Ice Resistance', '+2% Earth Resistance'])
    expect(d.bounty_talisman.bounty_points).toBe(1)
  })

  test('every paginated section is queued for its later pages', () => {
    expect(parsed.pages.ItemSummary).toBe(4)
    expect(parsed.paged.ItemSummary).toHaveLength(1)
  })
})

describe('parseDetailsHtml (auction with the Echo Warden column)', () => {
  const echo = parseDetailsHtml(
    readFileSync(join(import.meta.dir, '..', 'fixtures', 'auction-details-echo.html'), 'utf8'),
  ).details.bestiary
  test('every bestiary row carries the Echo Warden flag', () => {
    const rows = Object.values(echo)
    expect(rows.every((r) => r.length === 4)).toBe(true)
    expect(rows.filter((r) => r[3] === 1).length).toBe(145)
    expect(echo.bat).toEqual([4, 1359, 1, 1])
  })
  test('pages from before the column leave it out', () => {
    expect(Object.values(parsed.details.bestiary).every((r) => r.length === 3)).toBe(true)
  })
})

describe('canon', () => {
  test('questKey matches the historic slug format', () => {
    expect(questKey('The Djinn War - Efreet Faction')).toBe('the_djinn_war__efreet_faction')
  })
  test('normalizeVocation handles enum-style values', () => {
    expect(normalizeVocation('Vocation.ELITE_KNIGHT')).toBe('Elite Knight')
    expect(normalizeVocation('Vocation: Royal Paladin')).toBe('Royal Paladin')
  })
})
