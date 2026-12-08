/**
 * Decodes common HTML entities in TibiaWiki/API strings (display names, not full markup).
 * Order: numeric → named (with `&amp;` last).
 */
export function decodeHtmlEntities(text: string): string {
  if (!text.includes('&')) return text
  let s = text
  s = s.replace(/&#x([0-9a-f]{1,6});/gi, (match, hex: string) => {
    const cp = parseInt(hex, 16)
    return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : match
  })
  s = s.replace(/&#(\d{1,7});/g, (match, dec: string) => {
    const cp = parseInt(dec, 10)
    return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : match
  })
  s = s.replace(/&quot;/gi, '"')
  s = s.replace(/&apos;/gi, "'")
  s = s.replace(/&lt;/gi, '<')
  s = s.replace(/&gt;/gi, '>')
  s = s.replace(/&nbsp;/gi, '\u00a0')
  s = s.replace(/&amp;/gi, '&')
  return s
}
