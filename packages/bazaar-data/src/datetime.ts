const CET = 'Europe/Berlin'

export function sanitizeHtmlString(html: string): string {
  return html.replace(/\u00a0/g, ' ')
}

/** Parse Tibia bazaar datetime labels like `Mar 23 2026, 10:00 CET`. */
export function parseTibiaBazaarDateTime(text: string): Date | null {
  const s = sanitizeHtmlString(text).trim()
  if (!s) return null
  const withOffset = s
    .replace(/\bCET\b\s*$/i, '+01:00')
    .replace(/\bCEST\b\s*$/i, '+02:00')
  let ms = Date.parse(withOffset)
  if (!Number.isNaN(ms)) return new Date(ms)
  ms = Date.parse(s)
  if (!Number.isNaN(ms)) return new Date(ms)
  return null
}

/** Calendar day in Europe/Berlin for partitioning. */
export function toCetDateString(dt: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: CET,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(dt)
}

export function toIsoUtc(dt: Date): string {
  const copy = new Date(dt.getTime())
  copy.setUTCMilliseconds(0)
  return copy.toISOString().replace(/\.\d{3}Z$/, '+00:00')
}

export function parseFloorDate(raw: string | null | undefined): string | null {
  if (!raw) return null
  return raw.trim()
}