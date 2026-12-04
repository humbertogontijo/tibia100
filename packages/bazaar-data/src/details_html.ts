import * as cheerio from 'cheerio'
import type { CheerioAPI } from 'cheerio'
import type { Element } from 'domhandler'
import { slugifyName } from './slug.ts'

export type ParsedDetails = {
  achievement_slugs: string[]
  bestiary_slugs: string[]
  bosstiary_slugs: string[]
  quest_keys: string[]
  item_keys: string[]
  outfit_slugs: string[]
  mount_ids: string[]
}

function captionBlocks($: CheerioAPI): Map<string, Element> {
  const out = new Map<string, Element>()
  $('.CaptionContainer .Text').each((_, cap) => {
    const title = $(cap).text().replace(/\s+/g, ' ').trim()
    const container = (
      $(cap).closest('.TableContainer').get(0) ?? $(cap).closest('table').get(0)
    ) as Element | undefined
    if (container && title) out.set(title, container)
  })
  return out
}

function objectIdsFromImgs($: CheerioAPI, block: Element): string[] {
  const ids: string[] = []
  $(block)
    .find("img[src*='/objects/'], img[src*='/charactertrade/objects/']")
    .each((_, img) => {
      const src = $(img).attr('src') ?? ''
      const m = src.match(/\/objects\/(\d+)/)
      if (m) ids.push(m[1]!)
    })
  return [...new Set(ids)].sort()
}

function mountIdsFromImgs($: CheerioAPI, block: Element): string[] {
  const ids: string[] = []
  $(block)
    .find("img[src*='/mounts/'], img[src*='/charactertrade/mounts/']")
    .each((_, img) => {
      const src = $(img).attr('src') ?? ''
      const m = src.match(/\/mounts\/(\d+)/)
      if (m) ids.push(m[1]!)
    })
  return [...new Set(ids)].sort()
}

function outfitSlugsFromImgs($: CheerioAPI, block: Element): string[] {
  const slugs: string[] = []
  $(block)
    .find("img[src*='/outfits/'], img[src*='/charactertrade/outfits/']")
    .each((_, img) => {
      const src = $(img).attr('src') ?? ''
      const m = src.match(/\/outfits\/(\d+)_(\d+)/)
      if (m) slugs.push(`${m[1]}:${m[2]}`)
    })
  return [...new Set(slugs)].sort()
}

export function parseDetailsHtml(html: string): ParsedDetails {
  const $ = cheerio.load(html)
  const blocks = captionBlocks($)
  const out: ParsedDetails = {
    achievement_slugs: [],
    bestiary_slugs: [],
    bosstiary_slugs: [],
    quest_keys: [],
    item_keys: [],
    outfit_slugs: [],
    mount_ids: [],
  }

  const ach = blocks.get('Achievements')
  if (ach) {
    const names: string[] = []
    $(ach)
      .find('tr')
      .each((_, tr) => {
        const cells = $(tr)
          .find('td')
          .map((__, td) => $(td).text().replace(/\s+/g, ' ').trim())
          .get()
          .filter((c) => c && c !== '*' && c !== 'Secret')
        if (cells.length >= 1) {
          const name = cells[0]!
          if (name && !/^\d+$/.test(name) && !name.toLowerCase().includes('page')) {
            names.push(name)
          }
        }
      })
    out.achievement_slugs = [...new Set(names.map(slugifyName))].sort()
  }

  for (const [title, attr] of [
    ['Bestiary Progress', 'bestiary_slugs'],
    ['Bosstiary Progress', 'bosstiary_slugs'],
  ] as const) {
    const block = blocks.get(title)
    if (!block) continue
    const slugs: string[] = []
    $(block)
      .find('tr')
      .each((_, tr) => {
        const tds = $(tr)
          .find('td')
          .map((__, td) => $(td).text().replace(/\s+/g, ' ').trim())
          .get()
        if (!tds.length) return
        const name = tds[0]!
        if (name && !name.toLowerCase().startsWith('step') && name.toLowerCase() !== 'kills') {
          slugs.push(slugifyName(name))
        }
      })
    out[attr] = [...new Set(slugs)].sort()
  }

  const quests = blocks.get('Completed Quest Lines')
  if (quests) {
    const q: string[] = []
    const headerRe = /^(quest(\s+line)?(\s+name)?|name)$/i
    $(quests)
      .find('tr')
      .each((_, tr) => {
        const t = $(tr).text().replace(/\s+/g, ' ').trim()
        if (!t || headerRe.test(t)) return
        q.push(slugifyName(t))
      })
    out.quest_keys = [...new Set(q)].sort()
  }

  const items = blocks.get('Item Summary')
  if (items) out.item_keys = objectIdsFromImgs($, items)

  const mounts = blocks.get('Mounts')
  if (mounts) out.mount_ids = mountIdsFromImgs($, mounts)

  const outfits = blocks.get('Outfits')
  if (outfits) out.outfit_slugs = outfitSlugsFromImgs($, outfits)

  return out
}