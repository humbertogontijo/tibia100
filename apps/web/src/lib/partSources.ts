import type { Catalog } from '../data/catalog'
import type { Character } from '../data/characters'
import { snapshotPath } from '../data/lookup'
import { bestiaryDone, likelyTitles, type Completion, type PartKey } from './completion'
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

const RANK: Record<SourceStatus, number> = { auto: 0, done: 1, check: 2, todo: 3 }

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
  const snapshot = c.source.kind === 'bazaar' ? c.source.auctionDate : null
  // The auction the snapshot came from; older saves only know the date.
  const auction =
    c.source.kind === 'bazaar' && c.source.auctionId > 0
      ? { source: t('src.snapshot'), to: snapshotPath(c.source.auctionId) }
      : { source: `Char Bazaar · ${snapshot}` }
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
            ...auction,
            detail: t('src.fromSnapshot', { count: `${fmt(count)} ${unit}`, date: snapshot }),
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

  const ticked = completion.counts.titlesTicked
  const likely = likelyTitles(catalog, c, completion).filter((k) => !(c.title ?? []).includes(k)).length
  const likelyNote = likely > 0 ? ` ${t('src.likelyNote', { n: likely })}` : ''
  const titles: PartSource =
    p?.titles != null
      ? ticked >= p.titles
        ? { status: 'auto', source: tibia, detail: t('src.titlesAll', { n: p.titles }) }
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
  const bestiary = listed('charm', t('src.lblBestiary'), finished, t('src.unitFinished'))
  const echo = c.echo?.length ?? 0
  // Echo Wardens: nothing public records them, but having none is normal, so it's only a hint.
  const charm: PartSource = {
    ...bestiary,
    status: RANK[bestiary.status] >= RANK.check || echo ? bestiary.status : 'check',
    detail: `${bestiary.detail} ${echo ? t('src.echoMarked', { n: echo }) : t('src.noEcho')}`,
  }

  const animusCount = c.animus?.length ?? 0
  return {
    charm,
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
