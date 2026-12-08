const SPOILER_SECTION_HEAD = /^\{\{\s*Spoiler Section\s*\|/i

/** Converts common TibiaWiki/HTML bits in plain text segments (not link labels). */
export function normalizeWikiTooltipText(s: string): string {
  return s.replace(/<br\s*\/?>/gi, '\n')
}

export type WikiSpoilerSegment =
  | { type: 'text'; text: string }
  | { type: 'link'; page: string; label: string }

function pushText(segments: WikiSpoilerSegment[], text: string) {
  const normalized = normalizeWikiTooltipText(text)
  if (!normalized) return
  const last = segments[segments.length - 1]
  if (last?.type === 'text') {
    last.text += normalized
  } else {
    segments.push({ type: 'text', text: normalized })
  }
}

function parseBracedTemplate(t: string, openIdx: number): { end: number; replacement: string } | null {
  const close = t.indexOf('}}', openIdx + 2)
  if (close === -1) return null
  const inner = t.slice(openIdx + 2, close).trim()
  const parts = inner.split('|').map((p) => p.trim()).filter((p) => p.length > 0)
  const replacement =
    parts.length > 1 ? (parts[parts.length - 1] ?? inner) : (parts[0] ?? inner).trim()
  return { end: close + 2, replacement: replacement || inner }
}

/**
 * Splits TibiaWiki spoiler text into plain runs, `[[Page]]` / `[[Page|Label]]` links,
 * and `{{Spoiler Section|Article|Label}}` templates (Fandom Tibia Wiki).
 */
export function parseWikiSpoilerSegments(s: string | null | undefined): WikiSpoilerSegment[] {
  if (s == null) return []
  const t = s
  if (!t.trim()) return []

  const segments: WikiSpoilerSegment[] = []
  let pos = 0

  while (pos < t.length) {
    const linkIdx = t.indexOf('[[', pos)
    const braceIdx = t.indexOf('{{', pos)

    let nextAt = Infinity
    let mode: 'link' | 'spoiler' | 'tpl' | null = null
    let spoilerInnerStart = 0

    if (linkIdx >= 0 && linkIdx < nextAt) {
      mode = 'link'
      nextAt = linkIdx
    }

    if (braceIdx >= 0) {
      const after = t.slice(braceIdx)
      const spoilerHead = SPOILER_SECTION_HEAD.exec(after)
      if (spoilerHead) {
        const at = braceIdx
        if (at < nextAt) {
          mode = 'spoiler'
          nextAt = at
          spoilerInnerStart = braceIdx + spoilerHead[0].length
        }
      } else if (braceIdx < nextAt) {
        mode = 'tpl'
        nextAt = braceIdx
      }
    }

    if (mode === null) {
      pushText(segments, t.slice(pos))
      break
    }

    if (nextAt > pos) {
      pushText(segments, t.slice(pos, nextAt))
    }

    if (mode === 'link') {
      const end = t.indexOf(']]', linkIdx + 2)
      if (end === -1) {
        pushText(segments, t.slice(linkIdx, linkIdx + 2))
        pos = linkIdx + 2
        continue
      }
      const inner = t.slice(linkIdx + 2, end)
      const pipe = inner.indexOf('|')
      const page = (pipe === -1 ? inner : inner.slice(0, pipe)).trim()
      const label = (pipe === -1 ? inner : inner.slice(pipe + 1)).trim()
      if (page) {
        segments.push({ type: 'link', page, label: label || page })
      } else {
        pushText(segments, t.slice(linkIdx, end + 2))
      }
      pos = end + 2
      continue
    }

    if (mode === 'spoiler') {
      const close = t.indexOf('}}', spoilerInnerStart)
      if (close === -1) {
        pushText(segments, t.slice(nextAt, nextAt + 2))
        pos = nextAt + 2
        continue
      }
      const inner = t.slice(spoilerInnerStart, close).trim()
      const pipe = inner.indexOf('|')
      let page: string
      let label: string
      if (pipe === -1) {
        page = inner
        label = inner
      } else {
        page = inner.slice(0, pipe).trim()
        label = inner.slice(pipe + 1).trim() || page
      }
      if (page) {
        segments.push({ type: 'link', page, label: label || page })
      } else {
        pushText(segments, t.slice(nextAt, close + 2))
      }
      pos = close + 2
      continue
    }

    const parsed = parseBracedTemplate(t, braceIdx)
    if (!parsed) {
      pushText(segments, t.slice(braceIdx, braceIdx + 2))
      pos = braceIdx + 2
      continue
    }
    pushText(segments, parsed.replacement)
    pos = parsed.end
  }

  return segments
}

/** Wiki link page titles from markup (strips `#section` anchors). */
export function extractWikiLinkPages(...texts: (string | null | undefined)[]): string[] {
  const pages = new Set<string>()
  for (const text of texts) {
    for (const seg of parseWikiSpoilerSegments(text)) {
      if (seg.type !== 'link') continue
      const page = seg.page.split('#')[0]?.trim()
      if (page) pages.add(page)
    }
  }
  return [...pages]
}
