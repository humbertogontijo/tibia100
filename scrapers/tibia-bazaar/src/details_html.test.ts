import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isJunkEntry, normalizeVocation, questKey } from './canon.ts'
import { deriveRow } from './derive.ts'
import { parseDetailsHtml } from './details_html.ts'
import type { BestiaryRow, BosstiaryRow } from './models.ts'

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

  test('bestiary and bosstiary keep the page rows as listed, names as shown', () => {
    const bestiary = d.bestiary as BestiaryRow[]
    const bosstiary = d.bosstiary as BosstiaryRow[]
    expect(bestiary.find((r) => r[0] === 'Acid Blob')).toEqual(['Acid Blob', 1, 38, 0])
    expect(bosstiary.find((r) => r[0] === 'Abyssador')).toEqual(['Abyssador', 3, 172])
    // No catalog lookup at scrape time: the page's "Fish" and three "Butterfly" rows stay as they are.
    expect(bestiary.filter((r) => r[0] === 'Butterfly')).toHaveLength(3)
    expect(parsed.bestiary_slugs).toContain('fish')
    expect(parsed.bestiary_slugs).not.toContain('fishcreature')
  })

  test('derived: wiki parentheticals, 1:1 aliases and multi-row variants', () => {
    const row = {
      auction_id: 1,
      auction_end_date: '2026-03-24',
      achievement_names: parsed.achievement_names,
      quest_names: parsed.quest_names,
      details: d,
    }
    const derived = deriveRow(row)
    const progress = new Map(
      derived.bestiary_progress!.split(' ').map((k, i) => [k, [Number(derived.bestiary_steps![i]), Number(derived.bestiary_mastery![i])]]),
    )
    const keys = derived.bestiary_keys.split(' ')
    expect(progress.get('fishcreature')).toEqual([2, 0])
    expect(progress.get('monkcreature')?.[0]).toBe(4)
    expect(keys).not.toContain('fish')
    expect(keys).not.toContain('butterfly')
    expect(keys).toEqual(expect.arrayContaining(['butterflypurple', 'butterflyblue', 'butterflyred']))
    expect(progress.get('butterflypurple')).toEqual([4, 0])
    expect(progress.get('butterflyblue')).toEqual([4, 0])
    expect(progress.get('butterflyred')).toEqual([3, 0])
    const bosses = derived.bosstiary_progress!.split(' ')
    expect(derived.bosstiary_steps![bosses.indexOf('abyssador')]).toBe('3')
    expect(derived.achievement_ids.split(' ')).toEqual(parsed.achievement_ids)
    expect(derived.quest_keys.split(' ')).toEqual(parsed.quest_keys)
    expect(derived.day).toBe('2026-03-22')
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
    const rows = echo as BestiaryRow[]
    expect(rows.every((r) => r.length === 5)).toBe(true)
    expect(rows.filter((r) => r[4] === 1).length).toBe(145)
    expect(rows.find((r) => r[0] === 'Bat')).toEqual(['Bat', 4, 1359, 1, 1])
  })
  test('pages from before the column leave it out', () => {
    expect((parsed.details.bestiary as BestiaryRow[]).every((r) => r.length === 4)).toBe(true)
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
