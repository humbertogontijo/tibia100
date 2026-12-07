import { useState, type JSX, type KeyboardEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  COMPLETION_PARTS,
  formatCompletion,
  PART_LABEL,
  PART_UNIT,
  partShare,
  PARTS,
  type Completion,
  type PartKey,
} from '../lib/completion'
import type { PartSource, SourceStatus } from '../lib/partSources'
import { IconAlert, IconCheck, IconInfo, IconSliders } from './icons'
import { fmt, labels, t, tr, useLang } from '../i18n'

const STATUS_TITLE: Record<SourceStatus, string> = labels({
  auto: 'status.auto',
  done: 'status.done',
  check: 'status.check',
  todo: 'status.todo',
})

const STATUS_ICON: Record<SourceStatus, () => JSX.Element> = {
  auto: IconCheck,
  done: IconCheck,
  check: IconInfo,
  todo: IconAlert,
}

/** Where a number comes from, linked to it when it can be seen (the Char Bazaar snapshot). */
function SourceText({ source, className }: { source: PartSource; className?: string }) {
  if (!source.to) return <span className={className}>{source.source}</span>
  return (
    <Link
      to={source.to}
      className={`source-link ${className ?? ''}`}
      // The tile around it is a tab: following the link shouldn't also switch tabs.
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {source.source}
    </Link>
  )
}

/** The source line at the bottom of a category tile: an icon and where the number comes from. */
function SourceLine({ source }: { source: PartSource }) {
  const Icon = STATUS_ICON[source.status]
  return (
    <div className={`part-source s-${source.status}`} title={`${STATUS_TITLE[source.status]}. ${source.detail}`}>
      <Icon />
      <span className="sr-only">{STATUS_TITLE[source.status]}: </span>
      <SourceText source={source} className="part-source-text" />
    </div>
  )
}

/** The selected category's source spelled out, with what to do about it (top of the tab). */
export function SourceBanner({ source }: { source: PartSource }) {
  const Icon = STATUS_ICON[source.status]
  return (
    <div className={`source-banner s-${source.status}`}>
      <Icon />
      <p className="grow small">
        <b>{STATUS_TITLE[source.status]}</b>
        {/* "Needs you" is both the status and the source: say it once. */}
        {source.source !== STATUS_TITLE[source.status] && (
          <>
            {' · '}
            <SourceText source={source} />
          </>
        )}
        . <span className="muted">{source.detail}</span>
      </p>
      {source.action && (
        <button
          type="button"
          className={source.status === 'todo' ? 'btn btn-sm btn-primary' : 'btn btn-sm'}
          onClick={source.action.run}
        >
          {source.action.label}
        </button>
      )}
    </div>
  )
}

/** Short names for the radar's spokes. */
const RADAR_LABEL: Record<PartKey, string> = labels({
  charm: 'radar.charm',
  boss: 'radar.boss',
  achievements: 'radar.achievements',
  titles: 'radar.titles',
  quests: 'radar.quests',
  outfits: 'radar.outfits',
  mounts: 'radar.mounts',
  animus: 'radar.animus',
})

/** How complete each category is (0..1), or null when the player leaves it out. */
export type RadarShares = Record<PartKey, number | null>

export function radarShares(c: Completion): RadarShares {
  return Object.fromEntries(PARTS.map((k) => [k, c.parts.includes(k) ? partShare(c, k) : null])) as RadarShares
}

/**
 * The character drawn as the logo: a frame (100%) with one spoke per counted category, clockwise
 * from the top in `PARTS` order, and the filled shape showing how far each one is. All eight make
 * the octagon of the brand mark. `labels` adds names and percentages around it.
 */
export function CompletionRadar({ completion, size, labels }: { completion: Completion; size?: number; labels?: boolean }) {
  return <Radar shares={radarShares(completion)} size={size} labels={labels} />
}

export function Radar({
  shares,
  size = 160,
  labels,
  title,
}: {
  shares: RadarShares
  size?: number
  labels?: boolean
  title?: string
}) {
  useLang()
  const R = 40
  const padX = labels ? 46 : 4
  const padY = labels ? 20 : 4
  const w = 2 * (R + padX)
  const h = 2 * (R + padY)
  const cx = R + padX
  const cy = R + padY
  // One spoke per counted category; with fewer than three there is no shape, so draw them all.
  const counted = PARTS.filter((k) => shares[k] != null)
  const keys = counted.length >= 3 ? counted : PARTS
  const n = keys.length
  const dir = (i: number): [number, number] => {
    const t = (2 * Math.PI * i) / n
    return [Math.sin(t), -Math.cos(t)]
  }
  const at = (i: number, r: number) => {
    const [x, y] = dir(i)
    return `${(cx + x * r).toFixed(2)},${(cy + y * r).toFixed(2)}`
  }
  const ring = (f: number) => keys.map((_, i) => at(i, R * f)).join(' ')
  const shape = keys.map((k, i) => at(i, 2 + (R - 2) * Math.min(1, shares[k] ?? 0))).join(' ')
  const pct = (s: number | null) => (s == null ? '–' : `${Math.floor(s * 100)}%`)
  return (
    <svg
      className={labels ? 'radar radar-labelled' : 'radar'}
      width={size}
      height={(size * h) / w}
      viewBox={`0 0 ${w} ${h}`}
      role="img"
      aria-label={`${title ?? t('radar.title')}: ${PARTS.map((k) => `${PART_LABEL[k]} ${shares[k] == null ? t('radar.notCounted') : pct(shares[k])}`).join(', ')}`}
    >
      <polygon points={ring(0.5)} className="radar-ring" />
      <path d={keys.map((_, i) => `M${cx} ${cy}L${at(i, R)}`).join('')} className="radar-axis" />
      <polygon points={ring(1)} className="radar-frame" />
      <polygon points={shape} className="radar-shape" />
      {labels &&
        keys.map((k, i) => {
          const [x, y] = dir(i)
          const r = R + 6
          const tx = cx + x * r
          const ty = cy + y * r
          const anchor = Math.abs(x) < 0.01 ? 'middle' : x > 0 ? 'start' : 'end'
          // Labels above the centre sit over their spoke, those below under it, sides centred.
          const top = -6.5 + 6.5 * y
          const off = shares[k] == null
          return (
            <text key={k} x={tx} y={ty + top} textAnchor={anchor} className={off ? 'radar-label off' : 'radar-label'}>
              <tspan x={tx} dy="0.75em" className="radar-name">
                {RADAR_LABEL[k]}
              </tspan>
              <tspan x={tx} dy="1.15em" className="radar-pct">
                {pct(shares[k])}
              </tspan>
            </text>
          )
        })}
    </svg>
  )
}

/** A second line under each category's count, where there's more to say. */
const PART_DETAIL: Partial<Record<PartKey, (c: Completion) => string>> = {
  charm: (c) =>
    t('detail.creatures', { n: c.counts.bestiary, total: c.counts.bestiaryTotal }) +
    (c.counts.echo ? ` · ${t('detail.echo', { n: c.counts.echo })}` : ''),
  boss: (c) => t('detail.bosses', { n: c.counts.bosses, total: c.counts.bossTotal, mastered: c.counts.bossesMastered }),
  achievements: (c) => (c.fromProfile.achievements ? t('detail.fromTibia') : ''),
  titles: (c) => (c.fromProfile.titles ? t('detail.fromTibia') : ''),
  outfits: (c) => t('detail.outfits', { n: c.counts.outfits, total: c.counts.outfitsTotal, complete: c.counts.outfitsComplete }),
}

/**
 * The headline of a character page: the score, the radar and the categories. With `onPart` the
 * category tiles are the page's tabs; with `onToggle` the card has its own edit button that gives
 * each tile a switch to leave it out of the score.
 */
export function CompletionCard({
  completion,
  name,
  onPart,
  onToggle,
  onReset,
  sources,
  selected,
}: {
  completion: Completion
  name: string
  onPart?: (k: PartKey) => void
  onToggle?: (k: PartKey) => void
  onReset?: () => void
  /** Where each category's number comes from, with what the player can do about it. */
  sources?: Record<PartKey, PartSource>
  /** The category open below the card. */
  selected?: PartKey
}) {
  const { parts } = completion
  const custom = parts.length < COMPLETION_PARTS.length
  const needs = sources ? parts.filter((k) => sources[k].status === 'todo').length : 0
  const [choosing, setChoosing] = useState(false)
  useLang()
  const toggle = choosing ? onToggle : undefined
  return (
    <section className="card completion" aria-label={t('card.completionOf', { name })}>
      <div className="completion-main">
        <CompletionRadar completion={completion} size={248} labels />
        <div className="completion-score">
          <div className="completion-head">
            <span className="eyebrow">{custom ? t('card.completedOf', { n: parts.length, total: COMPLETION_PARTS.length }) : t('card.completed')}</span>
            {onToggle && (
              <button
                type="button"
                className={choosing ? 'btn btn-sm btn-primary' : 'btn btn-sm'}
                aria-pressed={choosing}
                aria-label={choosing ? t('card.doneChoosing') : t('card.chooseCount')}
                title={choosing ? undefined : t('card.chooseCount')}
                onClick={() => setChoosing((c) => !c)}
              >
                {choosing ? (
                  <>
                    <IconCheck /> {t('card.done')}
                  </>
                ) : (
                  <IconSliders />
                )}
              </button>
            )}
          </div>
          <div className="completion-pct">{formatCompletion(completion.ratio)}</div>
          <div className="completion-sub">
            {t('card.averageOf', { n: parts.length })}
            {completion.percentile != null && (
              <>
                {' · '}
                {tr('card.aheadOf', { pct: <b>{fmt(completion.percentile)}%</b> })}
              </>
            )}
          </div>
          <div className="completion-bar" aria-hidden>
            <span style={{ width: `${completion.ratio * 100}%` }} />
          </div>
          <div className="completion-sub muted small">
            GuildStats “Tibia Completed”: <b>{formatCompletion(completion.guildstats)}</b>
          </div>
        </div>
      </div>
      <div className="completion-parts" role={onPart ? 'tablist' : undefined} aria-label={onPart ? t('tabs.categories') : undefined}>
        {PARTS.map((k) => {
          const f = partShare(completion, k)
          const on = parts.includes(k)
          const tab = onPart
            ? {
                role: 'tab',
                tabIndex: 0,
                'aria-selected': selected === k,
                onClick: () => onPart(k),
                onKeyDown: (e: KeyboardEvent) => {
                  if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return
                  e.preventDefault()
                  onPart(k)
                },
              }
            : {}
          return (
            <div
              key={k}
              className={`part part-${k}${on ? '' : ' part-off'}${onPart ? ' part-tab' : ''}${selected === k ? ' part-selected' : ''}`}
              {...tab}
            >
              <div className="row between gap-8">
                <span className="part-label">{PART_LABEL[k]}</span>
                <span className="row gap-8">
                  <span className="part-pct">{fmt(Math.floor(f * 1000) / 10)}%</span>
                  {toggle && (
                    <label
                      className="part-toggle"
                      title={on ? t('card.counts') : t('card.leftOut')}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="checkbox"
                        checked={on}
                        disabled={on && parts.length === 1}
                        onChange={() => toggle(k)}
                        aria-label={t('card.countPart', { part: PART_LABEL[k] })}
                      />
                    </label>
                  )}
                </span>
              </div>
              <div className="part-bar" aria-hidden>
                <span style={{ width: `${Math.min(100, f * 100)}%` }} />
              </div>
              <div className="part-foot">
                <span className="num">
                  {completion.have[k].toLocaleString()} / {completion.max[k].toLocaleString()} {PART_UNIT[k]}
                </span>
                <span>{on ? PART_DETAIL[k]?.(completion) : t('tabs.notCounted')}</span>
              </div>
              {on && sources && <SourceLine source={sources[k]} />}
            </div>
          )
        })}
      </div>
      <p className="completion-formula">
        {needs > 0 && (
          <>
            <b className="s-todo">{t('card.needsYou', { n: needs })}</b> {t('card.needsYouRest')}{' '}
          </>
        )}
        {toggle ? `${t('card.untickHint')} ` : ''}
        {onPart && !toggle ? `${t('card.pickHint')} ` : ''}
        {custom && onReset && (
          <>
            <button type="button" className="linkish" onClick={onReset}>
              {t('card.countAll')}
            </button>
            {' · '}
          </>
        )}
        <Link to="/about">{t('layout.howScore')}</Link>
      </p>
    </section>
  )
}

/** Compact score for cards and lists. */
export function ScoreBadge({ completion }: { completion: Completion }) {
  useLang()
  return (
    <span className="score-badge">
      <CompletionRadar completion={completion} size={36} />
      <span>
        <b>{formatCompletion(completion.ratio)}</b>
        <small>{t('card.completedSmall')}</small>
      </span>
    </span>
  )
}
