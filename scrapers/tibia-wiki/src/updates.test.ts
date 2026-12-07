import { describe, expect, test } from 'bun:test'
import { implementedOf, parseUpdate, parseWikiDate } from './buildCatalog'

describe('implementedOf', () => {
  test('the field, or the misspelling some pages use', () => {
    expect(implementedOf({ implemented: '15.40.bc14e9' })).toBe('15.40.bc14e9')
    expect(implementedOf({ implementation: '15.32' })).toBe('15.32')
    expect(implementedOf({ implemented: ' ', implementation: '15.32' })).toBe('15.32')
    expect(implementedOf({})).toBeNull()
  })
})

describe('parseWikiDate', () => {
  test('the date formats update pages use', () => {
    expect(parseWikiDate('November 30, 2026')).toBe('2026-11-30')
    expect(parseWikiDate('May 14, 2024 17:45')).toBe('2024-05-14')
    expect(parseWikiDate('January 27, 2026, 16:00')).toBe('2026-01-27')
    expect(parseWikiDate('March 3, 2026')).toBe('2026-03-03')
  })
  test('anything else: null', () => {
    expect(parseWikiDate('Summer 2004')).toBeNull()
    expect(parseWikiDate('')).toBeNull()
    expect(parseWikiDate(undefined)).toBeNull()
  })
})

describe('parseUpdate', () => {
  test('a named update keeps its name, without markup', () => {
    expect(
      parseUpdate({ templateType: 'Update', name: '25<sup>th</sup> Anniversary Update', implemented: '12.85.11485', date: 'January 07, 2022' }),
    ).toEqual({ version: '12.85.11485', date: '2022-01-07', name: '25th Anniversary Update' })
  })
  test('a build page: version without the page-number suffix, and its day', () => {
    expect(parseUpdate({ templateType: 'Update', implemented: '13.05.12613 (2)', date: 'October 14, 2022' })).toEqual({
      version: '13.05.12613',
      date: '2022-10-14',
    })
  })
  test('pages without a version or a date, or of another template: null', () => {
    expect(parseUpdate({ templateType: 'Update', date: 'October 14, 2022' })).toBeNull()
    expect(parseUpdate({ templateType: 'Update', implemented: '15.40' })).toBeNull()
    expect(parseUpdate({ templateType: 'Object', implemented: '15.40', date: 'November 30, 2026' })).toBeNull()
  })
})
