import { describe, expect, it } from 'bun:test'
import { extractWikiLinkPages, parseWikiSpoilerSegments } from './wikiMarkup'

describe('parseWikiSpoilerSegments', () => {
  it('parses [[Page|Label]] and surrounding text', () => {
    expect(parseWikiSpoilerSegments('Kill [[Energized Raging Mage|the mage]] twice.')).toEqual([
      { type: 'text', text: 'Kill ' },
      { type: 'link', page: 'Energized Raging Mage', label: 'the mage' },
      { type: 'text', text: ' twice.' },
    ])
  })

  it('parses [[Page]] without label', () => {
    expect(parseWikiSpoilerSegments('See [[Noble Lion]] for details.')).toEqual([
      { type: 'text', text: 'See ' },
      { type: 'link', page: 'Noble Lion', label: 'Noble Lion' },
      { type: 'text', text: ' for details.' },
    ])
  })

  it('returns empty for null/blank', () => {
    expect(parseWikiSpoilerSegments(null)).toEqual([])
    expect(parseWikiSpoilerSegments('   ')).toEqual([])
  })
})

describe('extractWikiLinkPages', () => {
  it('strips section anchors', () => {
    expect(
      extractWikiLinkPages(
        'During [[Threatened Dreams Quest#Sweet Dreams|Sweet Dreams]].',
      ),
    ).toEqual(['Threatened Dreams Quest'])
  })

  it('dedupes across multiple texts', () => {
    expect(
      extractWikiLinkPages('[[Foo Quest]]', 'Also [[Foo Quest]] and [[Bar Quest]].'),
    ).toEqual(['Foo Quest', 'Bar Quest'])
  })
})
