/** One row of a category list: the entry, its rarity, and the character's ticks, steps and notes. */
import { useState } from 'react'
import {
  animusPct,
  echoPct,
  holderPct,
  isCreatureMetric,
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
import { completeAddons } from '../lib/insights'
import type { PlanItem } from '../lib/planner'
import { creatureEchoPoints } from '@tibia100/shared/completion'
import { formatPct, tierOf } from '../lib/rarity'
import { CheckButton, RarityCell, StepBar } from './ui'
import { EntryArt } from './Slot'
import { assetUrl } from '../lib/paths'
import { ListRow } from './ListRow'
import { fmt, t, useT } from '../i18n'

/** `pct`: the entry's rarity (outfits: complete, i.e. with their addons). `complete`: owned and, for
 * outfits, with every addon it can have. */
export type Row = {
  entry: AnyEntry
  pct: number | null
  owned: boolean
  complete: boolean
  addons?: number
  /** Bestiary / bosstiary: the character's step (undefined: unknown or not owned). */
  step?: number
  /** Bestiary, with a character: its Echo Warden defeated, its Animus Mastery unlocked. */
  echo?: boolean
  animus?: boolean
  /** Quests, with a character: started but not finished. */
  active?: boolean
  /** Bestiary / bosstiary, with a character: kills recorded, and kills still needed to complete
   * (undefined when the catalog doesn't know the thresholds). */
  kills?: number
  left?: number
  /** Outfits, with a character: marked out of reach (left out of the score). */
  unobtainable?: boolean
  /** Outfits, with a character: the other side of a quest choice they took (the outfits they have
   * from it instead). Never theirs, quest reset or not. */
  otherSide?: string[]
  /** Quests, with a character: shown (the note editor is offered), with the note if any. */
  questLog?: boolean
  note?: string
}

/** Per-entry ticks besides owning it. */
export type ExtraField = 'echo' | 'animus' | 'questActive' | 'unobtainable'

export function EntryRow({
  metric,
  row,
  rank,
  showOwned,
  editable,
  sex,
  catalog,
  onToggle,
  onAddons,
  onStep,
  onExtra,
  onKills,
  onNote,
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
  onToggle: () => void
  /** Outfits: the next addons bitmask. */
  onAddons?: (addons: number) => void
  onStep?: (step: number | null) => void
  onExtra?: (field: ExtraField, on: boolean) => void
  onKills?: (kills: number | null) => void
  onNote?: (note: string) => void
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
  const creature = isCreatureMetric(metric) ? metric : null
  const tier = tierOf(pct)
  const sub = subtitle(metric, entry, catalog)
  const outfit = metric === 'outfit' ? (entry as OutfitEntry) : null
  const addons = row.addons ?? 0
  const hasAddons = outfit != null && outfit.addonRule !== 'none'
  // Only one Yalaharian addon can be had: picking one replaces the other.
  const toggleAddon = (bit: number) => onAddons?.(outfit?.addonRule === 'one' ? (addons & bit ? 0 : bit) : addons ^ bit)
  const achievement = metric === 'achievement' ? (entry as AchievementEntry) : null
  const quest = metric === 'quest' ? (entry as QuestEntry) : null
  // The quest's minimum level (the wiki's field starts with it), when the character is below it.
  const needLevel = quest && !owned && level ? Number(/^\d+/.exec(quest.level ?? '')?.[0] ?? 0) : 0
  const aboveLevel = needLevel > (level ?? 0)
  const worth = scoreGain && showOwned && !row.complete && !row.unobtainable && !row.otherSide ? scoreGain : null
  const meta = [
    added ? (
      <b key="added" className="added-tag">
        {t('cat.added', { date: added })}
      </b>
    ) : null,
    // Hunting: what the next step gives and takes, and where. Outfits: what's still missing.
    plan && creature ? (
      <b key="gain" className="gain-inline">
        +{fmt(plan.gain)} {creature === 'bestiary' ? t('sectionUnit.charm') : t('sectionUnit.boss')}
      </b>
    ) : null,
    worth ? (
      <span key="score" className="gain-score" title={t('cat.scoreGainHint')}>
        {t('cat.scoreGain', { pct: fmt(worth, { maximumSignificantDigits: 2 }) })}
      </span>
    ) : null,
    plan && (creature || outfit) ? plan.effort : null,
    sub,
    metric === 'bestiary' && !showOwned ? animusMeta(catalog, entry as BestiaryEntry) : null,
    metric === 'bestiary' && !showOwned ? echoMeta(catalog, entry as BestiaryEntry) : null,
    plan && creature && plan.loc?.length ? plan.loc.join(', ') : null,
    creature && showOwned && (row.kills != null || row.left != null) && !editable ? killsText(row) : null,
    row.note && !editable ? <i key="note">“{row.note}”</i> : null,
    outfit && hasAddons && showOwned && owned && !editable ? (
      <b key="addons" className={row.complete ? undefined : 'incomplete'}>
        {addons === 3 ? t('cat.fullAddons') : addons ? t('cat.addonN', { n: addons }) : t('cat.noAddonsCap')}
        {row.complete && addons !== 3 ? ` ${t('cat.completeParen')}` : ''}
      </b>
    ) : null,
    showOwned && rank != null && (creature ? row.complete : owned) ? (
      <b key="have" className="text-ok">
        {t('cat.youHave')}
      </b>
    ) : null,
  ].filter((x) => x != null && x !== '')
  return (
    <ListRow
      as="div"
      rank={rank}
      lead={
        editable ? (
          <CheckButton on={owned} label={t('cat.iHave', { name: entry.name })} onToggle={onToggle} />
        ) : undefined
      }
      art={
        <EntryArt
          metric={metric}
          entry={entry}
          sex={sex}
          addons={outfit ? (owned ? addons : completeAddons(outfit)) : undefined}
        />
      }
      tier={tier}
      // While editing, the checkbox says it; otherwise a check on the slot. Creatures and bosses only
      // get the check at their last step (a started entry shows its steps, unchecked and not dimmed).
      badges={
        row.echo != null || row.animus != null ? (
          <CreatureBadges entry={entry as BestiaryEntry} row={row} onExtra={editable ? onExtra : undefined} />
        ) : undefined
      }
      owned={showOwned ? (owned ? (editable || (creature && !row.complete) ? undefined : true) : false) : undefined}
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
          {row.unobtainable && <span className="tag">{t('cat.unobtainable')}</span>}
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
      {editable && row.active != null && (
        <div className="addon-pips">
          <button type="button" className="pip" aria-pressed={row.active} onClick={() => onExtra?.('questActive', !row.active)}>
            {t('cat.inProgress')}
          </button>
        </div>
      )}
      {editable && quest && row.questLog && <QuestNote note={row.note ?? ''} onNote={onNote} />}
      {editable && row.unobtainable != null && !row.otherSide && (
        <div className="addon-pips">
          <button
            type="button"
            className="pip"
            aria-pressed={row.unobtainable}
            title={t('cat.unobtainableHint')}
            onClick={() => onExtra?.('unobtainable', !row.unobtainable)}
          >
            {t('cat.unobtainable')}
          </button>
        </div>
      )}
      {editable && owned && hasAddons && (
        <div className="addon-pips">
          <button type="button" className="pip" aria-pressed={(addons & 1) > 0} onClick={() => toggleAddon(1)}>
            {t('cat.addonN', { n: 1 })}
          </button>
          <button type="button" className="pip" aria-pressed={(addons & 2) > 0} onClick={() => toggleAddon(2)}>
            {t('cat.addonN', { n: 2 })}
          </button>
        </div>
      )}
      {creature && showOwned && (owned || editable) && (
        <div className="row-steps">
          {owned && row.step == null && !editable ? (
            <span className="step-unknown">{t('cat.stepUnknown')}</span>
          ) : (
            <StepBar
              metric={creature}
              step={owned ? row.step : undefined}
              onChange={editable && onStep ? (s) => onStep(s) : undefined}
            />
          )}
          {editable && onKills && <KillsInput kills={row.kills} left={row.left} onChange={onKills} />}
        </div>
      )}
    </ListRow>
  )
}

/** Explore: how many characters have the creature's Animus Mastery. */
function animusMeta(catalog: Catalog, e: BestiaryEntry): string | null {
  const p = animusPct(catalog, e)
  return p == null ? null : t('cat.animusPct', { pct: formatPct(p) })
}

/** Explore: how many characters killed the creature's Echo Warden. */
function echoMeta(catalog: Catalog, e: BestiaryEntry): string | null {
  const p = echoPct(catalog, e)
  return p == null ? null : t('cat.echoPct', { pct: formatPct(p) })
}

/** The Cyclopedia's own corner marks (20×20, from the game client). */
const BADGE_ANIMUS = assetUrl('images/indicator_soulcore.png')
const BADGE_ECHO = assetUrl('images/indicator_charmpoints.png')

/**
 * A bestiary row's Animus Mastery (top left) and Echo Warden (top right), pinned to the creature's
 * slot as the Cyclopedia shows them: only once unlocked. While editing both show, faded when not
 * yet had, and tick on and off.
 */
function CreatureBadges({
  entry,
  row,
  onExtra,
}: {
  entry: BestiaryEntry
  row: Row
  onExtra?: (field: 'echo' | 'animus', on: boolean) => void
}) {
  const t = useT()
  const points = creatureEchoPoints(entry)
  return (
    <>
      {row.animus != null && (
        <CreatureBadge
          field="animus"
          on={row.animus}
          src={BADGE_ANIMUS}
          // The client's wording; while editing, what ticking it means.
          tip={row.animus ? t('cat.animusTip') : t('cat.animusTipOff')}
          onExtra={onExtra}
        />
      )}
      {row.echo != null && (
        <CreatureBadge
          field="echo"
          on={row.echo}
          src={BADGE_ECHO}
          tip={row.echo ? t('cat.echoTip', { n: points }) : t('cat.echoTipOff', { n: points })}
          onExtra={onExtra}
        />
      )}
    </>
  )
}

function CreatureBadge({
  field,
  on,
  src,
  tip,
  onExtra,
}: {
  field: 'echo' | 'animus'
  on: boolean
  src: string
  tip: string
  onExtra?: (field: 'echo' | 'animus', on: boolean) => void
}) {
  const img = <img src={src} width={20} height={20} alt="" />
  if (onExtra)
    return (
      <button
        type="button"
        className={`slot-badge slot-badge-${field}`}
        aria-pressed={on}
        aria-label={tip}
        title={tip}
        onClick={(e) => {
          e.stopPropagation()
          onExtra(field, !on)
        }}
        onKeyDown={(e) => e.stopPropagation()}
      >
        {img}
      </button>
    )
  if (!on) return null
  return (
    <span className={`slot-badge slot-badge-${field}`} role="img" aria-label={tip} title={tip}>
      {img}
    </span>
  )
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

/** The kill count while editing: typing it sets the step it implies. */
function KillsInput({ kills, left, onChange }: { kills?: number; left?: number; onChange: (kills: number | null) => void }) {
  const t = useT()
  return (
    <label className="kills-input" onClick={(e) => e.stopPropagation()}>
      <input
        className="input input-sm"
        type="number"
        inputMode="numeric"
        min={0}
        value={kills ?? ''}
        placeholder={t('cat.killsPlaceholder')}
        aria-label={t('cat.killsLabel')}
        onChange={(e) => {
          const v = e.target.value.trim()
          const n = Number(v)
          onChange(v === '' || !Number.isFinite(n) || n < 0 ? null : Math.trunc(n))
        }}
      />
      {left ? <span className="muted small">{t('cat.killsLeft', { n: fmt(left) })}</span> : null}
    </label>
  )
}

/** While editing a quest: its note. */
function QuestNote({ note, onNote }: { note: string; onNote?: (note: string) => void }) {
  const t = useT()
  const [draft, setDraft] = useState(note)
  return (
    <details className="quest-log" onClick={(e) => e.stopPropagation()}>
      <summary className="small">
        {t('quest.noteOnly')}
        {note ? ' · ' + t('quest.hasNote') : ''}
      </summary>
      <textarea
        className="textarea quest-note"
        rows={2}
        value={draft}
        placeholder={t('quest.notePlaceholder')}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => draft !== note && onNote?.(draft.trim())}
      />
    </details>
  )
}
