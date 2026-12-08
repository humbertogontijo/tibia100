import type { Catalog } from '../data/catalog'
import type { Character } from '../data/characters'
import { auctionPath } from '../data/lookup'
import { type Completion, type PartKey } from './completion'
import { bestiaryDone } from './progress'
import { fmt, t } from '../i18n'

/** auto: tibia.com keeps it current · done: filled in · check: may be stale · todo: needs the player. */
export type SourceStatus = 'auto' | 'done' | 'check' | 'todo'

export type PartSource = {
  status: SourceStatus
  /** Where the number comes from, in a word or two. */
  source: string
  /** Where to see that source for yourself: an in-app path (the Char Bazaar snapshot). */
  to?: string
  /** The longer story, for the tooltip. */
  detail: string
  action?: { label: string; run: () => void }
}

function ago(iso: string): string {
  const ms = Date.now() - Date.parse(iso)
  if (!Number.isFinite(ms)) return ''
  const h = Math.round(ms / 3600_000)
  if (h < 1) return t('src.justNow')
  if (h < 48) return t('src.hoursAgo', { n: h })
  return t('src.daysAgo', { n: Math.round(h / 24) })
}

/**
 * Where each category's number comes from: what tibia.com (through TibiaData) fills in on its own,
 * what came from a Char Bazaar snapshot, and what only the player can tell us.
 */
export function partSources(
  catalog: Catalog,
  c: Character,
  completion: Completion,
  on: { paste: () => void; open: (k: PartKey) => void },
): Record<PartKey, PartSource> {
  const p = c.profile
  const tibia = p ? `Tibia.com · ${ago(p.checkedAt)}` : 'Tibia.com'
  const snapshot =
    c.source.kind === 'bazaar'
      ? { date: c.source.auctionDate, source: t('src.snapshot'), to: auctionPath(c.source.auctionId) }
      : null
  const open = (k: PartKey, label: string) => ({ label, run: () => on.open(k) })

  const listed = (k: PartKey, label: string, count: number, unit: string): PartSource =>
    count === 0
      ? {
          status: 'todo',
          source: t('status.todo'),
          detail: t('src.notShown', { label }),
          action: open(k, t('src.fillIn')),
        }
      : snapshot
        ? {
            status: 'check',
            source: snapshot.source,
            to: snapshot.to,
            detail: t('src.fromSnapshot', { count: `${fmt(count)} ${unit}`, date: snapshot.date }),
            action: open(k, t('src.update')),
          }
        : { status: 'done', source: t('src.you'), detail: t('src.byYou', { count: `${fmt(count)} ${unit}` }), action: open(k, t('src.update')) }

  let points = 0
  for (const k of new Set(c.achievement)) points += catalog.index.achievement.get(k)?.points ?? 0
  const achievements: PartSource =
    p?.achievementPoints != null
      ? points > p.achievementPoints && completion.fromProfile.achievements
        ? {
            status: 'auto',
            source: tibia,
            detail: t('src.achOver', { n: p.achievementPoints, list: points }),
          }
        : points >= p.achievementPoints
        ? {
            status: 'auto',
            source: tibia,
            detail: t('src.achAll', { n: p.achievementPoints }),
          }
        : {
            status: 'check',
            source: tibia,
            detail: t('src.achSome', { n: p.achievementPoints, list: points }),
            action: { label: t('src.paste'), run: on.paste },
          }
      : {
          status: 'todo',
          source: t('status.todo'),
          detail: t('src.achNoAnswer', { n: c.achievement.length }),
          action: { label: t('src.paste'), run: on.paste },
        }

  const ticked = completion.counts.titlesOwned
  const fromData = completion.counts.titlesFromData
  const likelyNote = fromData > 0 ? ` ${t('src.fromDataNote', { n: fromData })}` : ''
  const titles: PartSource =
    p?.titles != null
      ? ticked >= p.titles
        ? { status: 'auto', source: tibia, detail: t('src.titlesAll', { n: p.titles }) + likelyNote }
        : {
            status: 'check',
            source: tibia,
            detail: t('src.titlesSome', { n: p.titles, ticked }) + likelyNote,
            action: open('titles', t('src.mark')),
          }
      : {
          status: ticked ? 'done' : 'todo',
          source: ticked ? t('src.you') : t('status.todo'),
          detail: t('src.titlesNoAnswer', { n: ticked }) + likelyNote,
          action: open('titles', t('src.mark')),
        }

  const finished = c.bestiary.filter((k) => bestiaryDone(c, k)).length
  const charm = listed('charm', t('src.lblBestiary'), finished, t('src.unitFinished'))
  const echoCount = c.echo?.length ?? 0
  // Echo Wardens: nothing public records them, but having none is normal, so it's only a hint.
  const echo: PartSource = echoCount
    ? { status: 'done', source: t('src.you'), detail: t('src.echoMarked', { n: echoCount }), action: open('echo', t('src.tick')) }
    : { status: 'check', source: t('src.you'), detail: t('src.noEcho'), action: open('echo', t('src.tick')) }

  const animusCount = c.animus?.length ?? 0
  return {
    charm,
    echo,
    boss: listed('boss', t('src.lblBosstiary'), c.bosstiary.length, t('src.unitBosses')),
    achievements,
    titles,
    quests: listed('quests', t('src.lblQuests'), c.quest.length, t('src.lblQuests')),
    outfits: listed('outfits', t('src.lblOutfits'), Object.keys(c.outfit).length, t('src.lblOutfits')),
    mounts: listed('mounts', t('src.lblMounts'), c.mount.length, t('src.lblMounts')),
    animus:
      animusCount === 0
        ? {
            status: 'todo',
            source: t('status.todo'),
            detail: t('src.animusNone'),
            action: open('animus', t('src.tick')),
          }
        : listed('animus', t('src.lblAnimus'), animusCount, t('partUnit.animus')),
  }
}
