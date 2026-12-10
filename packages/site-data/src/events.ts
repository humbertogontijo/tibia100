/**
 * The catalog's yearly events (TibiaWiki, see the wiki scraper's `events.ts`), each with the
 * achievements, monsters, outfits, mounts and quests the wiki ties to it.
 *
 * Ties are wiki links to the event's page: an achievement's related pages or spoiler, a monster's
 * location ("[[Green Claw Swamp]], on the [[Bewitched]] area."), an outfit's "how to get"; plus
 * hand-kept ones (`extra`, `kept/eventTies.ts`). An outfit or mount also belongs when the achievement
 * that proves it does, or when its "how to get" links one that belongs (a sleigh's variants link
 * the sleigh); a quest when it is named like the event. Quest "dangers" would add more, but they also list what you meet on the way
 * there (Rotworms and Snakes for Bewitched).
 */
import type { EventWindow } from '@tibia100/shared/events'
import type { EventEntry } from '@tibia100/shared/siteData'

type WikiEventRow = { slug: string; name: string; time: string; windows: EventWindow[]; rewardDays: number | null }
type Linked = {
  key: string
  text: (string | null | undefined)[]
  /** Its own page: rows linking it belong with it; a row named like the event belongs. */
  name?: string
  /** The achievement (catalog key) that proves it. */
  ach?: string | null
}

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

type Lists = 'achievement' | 'bestiary' | 'bosstiary' | 'outfit' | 'mount' | 'quest'
const LISTS: Lists[] = ['achievement', 'bestiary', 'bosstiary', 'outfit', 'mount', 'quest']

/**
 * `extra`: more ties by event name, already as catalog keys (`kept/eventTies.ts`, first taken
 * from Tibia Draptor's hand-kept lists: they catch monsters whose wiki location doesn't link the event, like Bane Bringer's).
 */
export function eventCatalog(
  events: readonly WikiEventRow[],
  lists: Partial<Record<Lists, readonly Linked[]>>,
  extra: Record<string, Partial<Record<Lists, readonly string[]>>> = {},
): EventEntry[] {
  const linked = Object.fromEntries(
    LISTS.map((l) => [l, (lists[l] ?? []).map((r) => ({ ...r, pages: linkedPages(r.text), self: r.name ? eventPageKey(r.name) : null }))]),
  ) as Record<Lists, (Linked & { pages: Set<string>; self: string | null })[]>
  return events.map((e) => {
    const page = eventPageKey(e.name)
    const tied = {} as Partial<Record<Lists, string[]>>
    for (const list of LISTS) {
      const rows = linked[list]
      const achs = new Set(tied.achievement ?? [])
      const hit = new Set<string>([
        ...rows.filter((r) => r.pages.has(page) || r.self === page || (r.ach && achs.has(r.ach))).map((r) => r.key),
        ...(extra[e.name]?.[list] ?? []),
      ])
      // Whatever links a row that belongs (an upgrade's "ask for [[Bright Percht Sleigh]]").
      for (let grew = true; grew; ) {
        grew = false
        const pages = new Set(rows.filter((r) => hit.has(r.key) && r.self).map((r) => r.self!))
        for (const r of rows)
          if (!hit.has(r.key) && [...r.pages].some((p) => pages.has(p))) {
            hit.add(r.key)
            grew = true
          }
      }
      if (hit.size) tied[list] = [...hit]
    }
    return {
      key: e.slug,
      name: e.name,
      time: e.time,
      windows: e.windows,
      ...(e.rewardDays != null ? { rewardDays: e.rewardDays } : {}),
      ...tied,
    }
  })
}
