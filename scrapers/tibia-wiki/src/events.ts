/**
 * Yearly events (world quests and holidays), with their dates parsed from TibiaWiki.
 *
 * World quests carry their dates in the quest infobox's `time` field ("June 21st–25th (+10 days of
 * rewards)"), which reaches us through the generated quests. A few holidays only describe their
 * dates in prose, so `WIKI_HOLIDAYS` restates them in the same format (with the wiki page as source).
 *
 * Every range is server save to server save, the way CipSoft announces them: "June 21st–25th" is
 * Bewitched from the server save of June 21 until the server save of June 25 ("keep the cauldron
 * boiling until June 25, server save"). See `@tibia100/shared/catalog/events`.
 */
import { occurrencesInYear as runsInYear, type EventWindow } from '@tibia100/shared/catalog/events'
import quests from '../generated/v1/quests'

export type { EventWindow, MonthDay, Occurrence, ServerDate } from '@tibia100/shared/catalog/events'

export type WikiEvent = {
  /** Wiki page slug (the quest slug for world quests). */
  slug: string
  name: string
  /** The wiki's text the windows were parsed from. */
  time: string
  /** Empty when the text has no fixed yearly dates ("occurs every 6 months"). */
  windows: EventWindow[]
  /** Days of world rewards after the event ("+7 days of rewards"), when the wiki says. */
  rewardDays: number | null
  source: 'quest' | 'holiday'
}

/** Holidays whose wiki page has no infobox `time`: their dates as the page's prose gives them. */
export const WIKI_HOLIDAYS: readonly { slug: string; name: string; time: string }[] = [
  // "It starts on December 12 … On December 31, Santa Claus … disappear."
  { slug: 'christmas', name: 'Christmas', time: 'December 12th–31st' },
  // "starts spawning on the Server Save of October 31st … until the Server Save on November 3rd"
  { slug: 'halloween', name: 'Halloween', time: 'October 31st–November 3rd' },
  // "The Flower Month (June) …"
  { slug: 'flower_month', name: 'Flower Month', time: 'June 1st–July 1st' },
]

const MONTHS = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
]
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth']

const MONTH = `(${MONTHS.join('|')})`
const DAY = `(\\d{1,2})(?:st|nd|rd|th)?`
/** "June 21st–25th", "December 22–January 10", "August 5th-12th". */
const RANGE_RE = new RegExp(`${MONTH}\\s+${DAY}\\s*[–—-]\\s*(?:${MONTH}\\s+)?${DAY}`, 'gi')
/** "From the second Friday until the third Friday of October and March". */
const WEEKDAY_RE = new RegExp(
  `(${ORDINALS.join('|')})\\s+(${WEEKDAYS.join('|')})\\s+until\\s+the\\s+(${ORDINALS.join('|')})\\s+\\2\\s+of\\s+((?:${MONTH}(?:\\s*,\\s*|\\s+and\\s+)?)+)`,
  'i',
)

const monthOf = (s: string) => MONTHS.indexOf(s.toLowerCase()) + 1

/** Yearly windows in a wiki `time` text; empty when it has no fixed dates. */
export function parseEventTime(raw: string): { windows: EventWindow[]; rewardDays: number | null } {
  // Drop HTML comments and the parenthesised reward note before reading the dates.
  const text = raw.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, '')
  const reward = text.match(/\+\s*(\d+)\s+days? of rewards/i)
  const rewardDays = reward ? Number(reward[1]) : null
  const dates = text.replace(/\([^)]*\)/g, '')

  const wd = dates.match(WEEKDAY_RE)
  if (wd) {
    const weekday = WEEKDAYS.indexOf(wd[2]!.toLowerCase())
    const fromNth = ORDINALS.indexOf(wd[1]!.toLowerCase()) + 1
    const toNth = ORDINALS.indexOf(wd[3]!.toLowerCase()) + 1
    const months = [...wd[4]!.matchAll(new RegExp(MONTH, 'gi'))].map((m) => monthOf(m[1]!)).sort((a, b) => a - b)
    return { windows: months.map((month) => ({ kind: 'weekday', month, weekday, fromNth, toNth })), rewardDays }
  }

  const windows: EventWindow[] = []
  for (const m of dates.matchAll(RANGE_RE)) {
    const fromMonth = monthOf(m[1]!)
    windows.push({
      kind: 'fixed',
      from: { month: fromMonth, day: Number(m[2]) },
      to: { month: m[3] ? monthOf(m[3]) : fromMonth, day: Number(m[4]) },
    })
  }
  return { windows, rewardDays }
}

/** The runs of `event` that start in `year` (a December–January window ends the next year). */
export function occurrencesInYear(event: Pick<WikiEvent, 'windows'>, year: number) {
  return runsInYear(event.windows, year)
}

type QuestRow = { slug: string; name: string; type: string | null; time: string | null }

/** Every yearly event TibiaWiki gives dates for: event-type quests, then the holidays. */
export function wikiEvents(rows: readonly QuestRow[] = quests as readonly QuestRow[]): WikiEvent[] {
  const fromQuests = rows
    .filter((q) => q.type === 'event' && q.time)
    .map((q) => ({ slug: q.slug, name: q.name, time: q.time!, ...parseEventTime(q.time!), source: 'quest' as const }))
  const holidays = WIKI_HOLIDAYS.map((h) => ({ ...h, ...parseEventTime(h.time), source: 'holiday' as const }))
  return [...fromQuests, ...holidays]
}
