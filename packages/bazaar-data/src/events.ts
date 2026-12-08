/**
 * The catalog's yearly events (TibiaWiki, see the wiki scraper's `events.ts`), each with the
 * achievements and creatures the wiki ties to it.
 *
 * Ties are wiki links to the event's page: an achievement's related pages or spoiler, a creature's
 * location ("[[Green Claw Swamp]], on the [[Bewitched]] area."), plus Tibia Draptor's hand-kept
 * ones (`extra`). Quest "dangers" would add more, but they also list what you meet on the way
 * there (Rotworms and Snakes for Bewitched).
 */
import type { EventWindow } from '@tibia100/shared/catalog/events'

export type EventEntry = {
  key: string
  name: string
  /** The wiki's own words for when it runs ("June 21st–25th (+10 days of rewards)"). */
  time: string
  /** Yearly windows, server save to server save; empty when the wiki gives no fixed dates. */
  windows: EventWindow[]
  /** Days of world rewards after it, when the wiki says. */
  rewardDays?: number
  /** Catalog keys of the achievements, bestiary and bosstiary creatures tied to it. */
  achievement?: string[]
  bestiary?: string[]
  bosstiary?: string[]
}

type WikiEventRow = { slug: string; name: string; time: string; windows: EventWindow[]; rewardDays: number | null }
type Linked = { key: string; text: (string | null | undefined)[] }

/** "The Lightbearer", "Lightbearer Event" and "lightbearer" name the same page. */
export function eventPageKey(page: string): string {
  return page
    .replace(/_/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/^the\s+/, '')
    .replace(/\s+event$/, '')
}

/** Every page `text` links to (`[[Page]]`, `[[Page#Part|Label]]`), as `eventPageKey`s. */
function linkedPages(text: readonly (string | null | undefined)[]): Set<string> {
  const out = new Set<string>()
  for (const t of text) for (const m of (t ?? '').matchAll(/\[\[([^\]|#]+)/g)) out.add(eventPageKey(m[1]!))
  return out
}

type Lists = 'achievement' | 'bestiary' | 'bosstiary'

/**
 * `extra`: more ties by event name, already as catalog keys (Tibia Draptor's, which it keeps by
 * hand: they catch creatures whose wiki location doesn't link the event, like Bane Bringer's).
 */
export function eventCatalog(
  events: readonly WikiEventRow[],
  lists: Record<Lists, readonly Linked[]>,
  extra: Record<string, Partial<Record<Lists, readonly string[]>>> = {},
): EventEntry[] {
  const index = (rows: readonly Linked[]) => rows.map((r) => ({ key: r.key, pages: linkedPages(r.text) }))
  const linked = { achievement: index(lists.achievement), bestiary: index(lists.bestiary), bosstiary: index(lists.bosstiary) }
  return events.map((e) => {
    const page = eventPageKey(e.name)
    const keys = (list: Lists) => {
      const wiki = linked[list].filter((r) => r.pages.has(page)).map((r) => r.key)
      const hit = [...new Set([...wiki, ...(extra[e.name]?.[list] ?? [])])]
      return hit.length ? hit : undefined
    }
    const achievement = keys('achievement')
    const bestiary = keys('bestiary')
    const bosstiary = keys('bosstiary')
    return {
      key: e.slug,
      name: e.name,
      time: e.time,
      windows: e.windows,
      ...(e.rewardDays != null ? { rewardDays: e.rewardDays } : {}),
      ...(achievement ? { achievement } : {}),
      ...(bestiary ? { bestiary } : {}),
      ...(bosstiary ? { bosstiary } : {}),
    }
  })
}
