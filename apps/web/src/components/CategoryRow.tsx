/** One row of a category list: the entry, its rarity, and the character's ticks, steps and notes. */
import {
  animusPct,
  echoPct,
  holderPct,
  isMonsterMetric,
  type AchievementEntry,
  type AnyEntry,
  type BestiaryEntry,
  type BosstiaryEntry,
  type Catalog,
  type Metric,
  type OutfitEntry,
  type QuestEntry,
} from '../data/catalog'
import type { Sex } from '../data/characters'
import type { PlanItem } from '../lib/planner'
import { formatPct, tierOf } from '../lib/rarity'
import { RarityCell, StepBar } from './ui'
import { ListRow } from './ListRow'
import type { Row } from '../lib/entryRow'
import type { EntryEdit } from '../lib/entryEdit'
import { EntryBadges, EntryCheck, EntryControls, EntrySlotArt } from './EntryControls'
import { fmt, t, useT } from '../i18n'

export function EntryRow({
  metric,
  row,
  rank,
  showOwned,
  editable,
  sex,
  catalog,
  onEdit,
  onOpen,
  showCount,
  added,
  plan,
  scoreGain,
  level,
}: {
  metric: Metric
  row: Row
  rank?: number
  /** "Added …" label (Recently added sort). */
  added?: string
  /** A character is shown: mention ownership on ranked (explore) rows. */
  showOwned: boolean
  editable: boolean
  sex: Sex
  catalog: Catalog
  /** While editing: one change to the character's hold on the entry. */
  onEdit?: (e: EntryEdit) => void
  onOpen?: (entry: AnyEntry) => void
  showCount?: boolean
  /** What's still worth doing (with a character): points to gain and the effort. */
  plan?: PlanItem
  /** What finishing this entry adds to the character's score, in percent points. */
  scoreGain?: number
  /** The character's level, to flag quests it can't start yet. */
  level?: number | null
}) {
  const { entry, pct, owned } = row
  const t = useT()
  const monster = isMonsterMetric(metric) ? metric : null
  const tier = tierOf(pct)
  const sub = subtitle(metric, entry, catalog)
  const outfit = metric === 'outfit' ? (entry as OutfitEntry) : null
  const addons = row.addons ?? 0
  const hasAddons = outfit != null && outfit.addonRule !== 'none'
  const achievement = metric === 'achievement' ? (entry as AchievementEntry) : null
  const quest = metric === 'quest' ? (entry as QuestEntry) : null
  // The quest's minimum level (the wiki's field starts with it), when the character is below it.
  const needLevel = quest && !owned && level ? Number(/^\d+/.exec(quest.level ?? '')?.[0] ?? 0) : 0
  const aboveLevel = needLevel > (level ?? 0)
  const worth = scoreGain && showOwned && !row.complete && !row.otherSide ? scoreGain : null
  const meta = [
    added ? (
      <b key="added" className="added-tag">
        {t('cat.added', { date: added })}
      </b>
    ) : null,
    // Hunting: what the next step gives and takes, and where. Outfits: what's still missing.
    plan && monster ? (
      <b key="gain" className="gain-inline">
        +{fmt(plan.gain)} {monster === 'bestiary' ? t('sectionUnit.charm') : t('sectionUnit.boss')}
      </b>
    ) : null,
    worth ? (
      <span key="score" className="gain-score" title={t('cat.scoreGainHint')}>
        {t('cat.scoreGain', { pct: fmt(worth, { maximumSignificantDigits: 2 }) })}
      </span>
    ) : null,
    plan && (monster || outfit) ? plan.effort : null,
    sub,
    metric === 'bestiary' && !showOwned ? animusMeta(catalog, entry as BestiaryEntry) : null,
    metric === 'bestiary' && !showOwned ? echoMeta(catalog, entry as BestiaryEntry) : null,
    plan && monster && plan.loc?.length ? plan.loc.join(', ') : null,
    monster && showOwned && (row.kills != null || row.left != null) && !editable ? killsText(row) : null,
    row.note && !editable ? <i key="note">“{row.note}”</i> : null,
    outfit && hasAddons && showOwned && owned && !editable ? (
      <b key="addons" className={row.complete ? undefined : 'incomplete'}>
        {addons === 3 ? t('cat.fullAddons') : addons ? t('cat.addonN', { n: addons }) : t('cat.noAddonsCap')}
        {row.complete && addons !== 3 ? ` ${t('cat.completeParen')}` : ''}
      </b>
    ) : null,
    showOwned && rank != null && (monster ? row.complete : owned) ? (
      <b key="have" className="text-ok">
        {t('cat.youHave')}
      </b>
    ) : null,
  ].filter((x) => x != null && x !== '')
  return (
    <ListRow
      as="div"
      rank={rank}
      lead={editable && onEdit ? <EntryCheck name={entry.name} progress={row} onEdit={onEdit} /> : undefined}
      art={<EntrySlotArt metric={metric} entry={entry} progress={showOwned ? row : undefined} sex={sex} />}
      tier={tier}
      // While editing, the checkbox says it; otherwise a check on the slot. Monsters and bosses only
      // get the check at their last step (a started entry shows its steps, unchecked and not dimmed).
      badges={<EntryBadges entry={entry} progress={row} onEdit={editable ? onEdit : undefined} />}
      owned={showOwned ? (owned ? (editable || (monster && !row.complete) ? undefined : true) : false) : undefined}
      name={entry.name}
      tags={
        <>
          {outfit?.type === 'Special' && <span className="tag">{t('cat.special')}</span>}
          {achievement?.grade != null && (
            <span className="grade" aria-label={t('cat.grade', { n: achievement.grade })}>
              {'◆'.repeat(achievement.grade)}
            </span>
          )}
          {achievement?.secret && <span className="tag">{t('plan.secret')}</span>}
          {row.active && <span className="tag tag-accent">{t('cat.inProgress')}</span>}
          {aboveLevel && (
            <span className="tag tag-danger" title={t('cat.aboveLevelHint', { need: needLevel, level: level ?? 0 })}>
              {t('cat.aboveLevel')}
            </span>
          )}
          {row.otherSide && (
            <span className="tag" title={t('cat.otherSideHint')}>
              {t('cat.otherSide', { taken: row.otherSide.join(', ') })}
            </span>
          )}
        </>
      }
      meta={meta.length ? meta.flatMap((m, i) => (i ? [' · ', m] : [m])) : undefined}
      right={<RarityCell pct={pct} count={showCount ? entry.holders : undefined} />}
      onOpen={onOpen ? () => onOpen(entry) : null}
      hint={achievement?.spoiler}
    >
      {editable && onEdit ? (
        <EntryControls metric={metric} entry={entry} progress={row} onEdit={onEdit} />
      ) : (
        monster &&
        showOwned &&
        owned && (
          <div className="row-steps">
            {row.step == null ? <span className="step-unknown">{t('cat.stepUnknown')}</span> : <StepBar metric={monster} step={row.step} />}
          </div>
        )
      )}
    </ListRow>
  )
}

/** Explore: how many characters have the monster's Animus Mastery. */
function animusMeta(catalog: Catalog, e: BestiaryEntry): string | null {
  const p = animusPct(catalog, e)
  return p == null ? null : t('cat.animusPct', { pct: formatPct(p) })
}

/** Explore: how many characters killed the monster's Echo Warden. */
function echoMeta(catalog: Catalog, e: BestiaryEntry): string | null {
  const p = echoPct(catalog, e)
  return p == null ? null : t('cat.echoPct', { pct: formatPct(p) })
}


function subtitle(metric: Metric, e: AnyEntry, catalog: Catalog): string | null {
  // Quests say Free / Premium on their own.
  const rest = subtitleOf(metric, e, catalog)
  return metric !== 'quest' && e.free ? [t('cat.free'), rest].filter(Boolean).join(' · ') : rest
}

function subtitleOf(metric: Metric, e: AnyEntry, catalog: Catalog): string | null {
  switch (metric) {
    case 'achievement': {
      const a = e as AchievementEntry
      return [a.points != null ? t('cat.pts', { n: a.points }) : null, a.description].filter(Boolean).join(' · ') || null
    }
    case 'bestiary': {
      const b = e as BestiaryEntry
      return [b.class, b.difficulty].filter(Boolean).join(' · ') || null
    }
    case 'bosstiary':
      return (e as BosstiaryEntry).class
    case 'quest': {
      const q = e as QuestEntry
      return [q.premium ? t('plan.premium') : q.premium === false ? t('cat.free') : null, q.level ? t('cat.levelPlus', { level: q.level }) : null]
        .filter(Boolean)
        .join(' · ') || null
    }
    case 'outfit': {
      const o = e as OutfitEntry
      // The row's rarity is with the addons; also give the share for the outfit alone.
      return o.addonRule === 'none' || o.holders == null
        ? t('cat.noAddons')
        : `${t('cat.outfit')} ${formatPct(holderPct(catalog, 'outfit', o))}`
    }
    case 'mount':
      return e.how ?? null
    default:
      return null
  }
}

/** "123 kills · 377 to go", or what's known of it. */
function killsText(r: Row): string {
  const parts: string[] = []
  if (r.kills != null) parts.push(t('cat.kills', { n: fmt(r.kills) }))
  if (r.left) parts.push(t('cat.killsLeft', { n: fmt(r.left) }))
  return parts.join(' · ')
}

