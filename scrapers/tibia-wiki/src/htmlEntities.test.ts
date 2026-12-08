import { describe, expect, it } from 'bun:test'
import { decodeHtmlEntities } from './htmlEntities'

describe('decodeHtmlEntities', () => {
  it('decodes apostrophe numeric entity', () => {
    expect(decodeHtmlEntities("A Father&#39;s Burden Quest")).toBe("A Father's Burden Quest")
  })

  it('decodes amp last', () => {
    expect(decodeHtmlEntities('a &amp; b')).toBe('a & b')
  })
})
