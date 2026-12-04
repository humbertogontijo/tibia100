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

describe('canon', () => {
  test('questKey matches the historic slug format', () => {
    expect(questKey('The Djinn War - Efreet Faction')).toBe('the_djinn_war__efreet_faction')
  })
  test('normalizeVocation handles enum-style values', () => {
    expect(normalizeVocation('Vocation.ELITE_KNIGHT')).toBe('Elite Knight')
    expect(normalizeVocation('Vocation: Royal Paladin')).toBe('Royal Paladin')
  })
})
