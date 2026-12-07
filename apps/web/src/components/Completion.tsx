import { useState, type JSX, type KeyboardEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  AXES,
  AXIS_LABEL,
  AXIS_PARTS,
  axisShare,
  COMPLETION_PARTS,
  formatCompletion,
  PART_LABEL,
  PART_UNIT,
  SCORE_PARTS,
  type Axis,
  type Completion,
  type PartKey,
  type ScorePart,
} from '../lib/completion'
import { completionRatio } from '@tibia100/shared/completion'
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

/** How complete each score area is (0..1), or null when the player counts none of its categories. */
export type RadarShares = Record<Axis, number | null>

export function radarShares(c: Completion): RadarShares {
  return Object.fromEntries(AXES.map((a) => [a, axisShare(c, a)])) as RadarShares
}

/**
 * The character drawn as a radar: a frame (100%) with one spoke per score area, clockwise from the
 * top in `AXES` order, and the filled shape showing how far each one is. Areas left out sit at the
 * centre. `labels` adds names and percentages around it.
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
  const keys = AXES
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
      aria-label={`${title ?? t('radar.title')}: ${keys.map((k) => `${AXIS_LABEL[k]} ${shares[k] == null ? t('radar.notCounted') : pct(shares[k])}`).join(', ')}`}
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
                {AXIS_LABEL[k]}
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

/**
 * A row inside an area card: a category, or one of the two halves of the charm points (bestiary
 * entries, Echo Wardens), which the score pools but the card shows apart.
 */
type RowKey = PartKey | 'echo'

/** The bestiary area shows its charm points as entries and Echo Wardens. */
const axisRows = (a: Axis): RowKey[] => (a === 'bestiary' ? ['charm', 'echo', 'animus'] : AXIS_PARTS[a])

/** What a row shows: its name, how far it is, what it counts and the line under the count. */
function rowData(c: Completion, k: RowKey) {
  if (k === 'charm')
    return {
      label: t('card.subEntries'),
      have: c.entryPoints,
      max: c.entryPointsMax,
      unit: PART_UNIT.charm,
      on: c.scoreParts.includes('charm'),
      detail: t('detail.creatures', { n: c.counts.bestiary, total: c.counts.bestiaryTotal }),
    }
  if (k === 'echo')
    return {
      label: t('section.echo'),
      have: c.echoPoints,
      max: c.echoPointsMax,
      unit: PART_UNIT.charm,
      on: c.scoreParts.includes('echo'),
      detail: t('detail.echoOf', { n: c.counts.echo, total: c.counts.echoTotal }),
    }
  return {
    label: PART_LABEL[k],
    have: c.have[k],
    max: c.max[k],
    unit: PART_UNIT[k],
    on: c.parts.includes(k),
    detail: PART_DETAIL[k]?.(c),
  }
}

/**
 * One row inside an area card: its share, count and source. With `toggle` it gets a switch to
 * leave it out of the score.
 */
function CategoryRow({
  k,
  completion,
  toggle,
  source,
}: {
  k: RowKey
  completion: Completion
  toggle?: (k: ScorePart) => void
  source?: PartSource
}) {
  const { scoreParts } = completion
  const { label, have, max, unit, on, detail } = rowData(completion, k)
  const f = max > 0 ? Math.min(1, have / max) : 0
  const checked = scoreParts.includes(k)
  return (
    <div className={`axis-cat cat-${k}${on ? '' : ' part-off'}`}>
      <div className="row between gap-8">
        <span className="axis-cat-label">{label}</span>
        <span className="row gap-8">
          <span className="axis-cat-pct">{fmt(Math.floor(f * 1000) / 10)}%</span>
          {toggle && (
            <label className="part-toggle" title={on ? t('card.counts') : t('card.leftOut')} onClick={(e) => e.stopPropagation()}>
              <input
                type="checkbox"
                checked={checked}
                disabled={checked && scoreParts.length === 1}
                onChange={() => toggle(k)}
                aria-label={t('card.countPart', { part: label })}
              />
            </label>
          )}
        </span>
      </div>
      <div className="part-foot">
        <span className="num">
          {have.toLocaleString()} / {max.toLocaleString()} {unit}
        </span>
        <span>{on ? detail : t('tabs.notCounted')}</span>
      </div>
      {source && on && <SourceLine source={source} />}
    </div>
  )
}

/** A second line under each category's count, where there's more to say. */
const PART_DETAIL: Partial<Record<PartKey, (c: Completion) => string>> = {
  boss: (c) => t('detail.bosses', { n: c.counts.bosses, total: c.counts.bossTotal, mastered: c.counts.bossesMastered }),
  achievements: (c) => (c.fromProfile.achievements ? t('detail.fromTibia') : ''),
  titles: (c) => (c.fromProfile.titles ? t('detail.fromTibia') : ''),
  outfits: (c) => t('detail.outfits', { n: c.counts.outfits, total: c.counts.outfitsTotal, complete: c.counts.outfitsComplete }),
}

/**
 * The headline of a character page: the score, the radar and the four areas with their
 * categories. With `onAxis` the area cards pick what the page shows below; with `onToggle` the card
 * has its own edit button that gives each category a switch to leave it out of the score.
 */
export function CompletionCard({
  completion,
  name,
  onAxis,
  onToggle,
  onReset,
  sources,
  selected,
}: {
  completion: Completion
  name: string
  onAxis?: (a: Axis) => void
  onToggle?: (k: ScorePart) => void
  onReset?: () => void
  /** Where each category's number comes from, with what the player can do about it. */
  sources?: Record<PartKey, PartSource>
  /** The area open below the card. */
  selected?: Axis
}) {
  const { parts, scoreParts } = completion
  const custom = scoreParts.length < SCORE_PARTS.length
  const areas = AXES.filter((a) => AXIS_PARTS[a].some((k) => parts.includes(k))).length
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
            <span className="eyebrow">{!custom
                ? t('card.completed')
                : parts.length < COMPLETION_PARTS.length
                  ? t('card.completedOf', { n: parts.length, total: COMPLETION_PARTS.length })
                  : t('card.completedNoEcho')}</span>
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
            {t('card.averageOf', { n: areas })}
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
        </div>
      </div>
      <div className="completion-parts" role={onAxis ? 'tablist' : undefined} aria-label={onAxis ? t('tabs.areas') : undefined}>
        {AXES.map((a) => {
          const share = axisShare(completion, a)
          const on = share != null
          // A left-out area still shows how far it is, as if all of it counted.
          const f = share ?? completionRatio(completion.have, completion.max, AXIS_PARTS[a])
          const ks = axisRows(a)
          return (
            <div
              key={a}
              className={`part axis axis-${a}${on ? '' : ' part-off'}${onAxis ? ' part-tab' : ''}${selected === a ? ' part-selected' : ''}`}
              {...(onAxis
                ? {
                    role: 'tab',
                    tabIndex: 0,
                    'aria-selected': selected === a,
                    onClick: () => onAxis(a),
                    onKeyDown: (e: KeyboardEvent) => {
                      if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return
                      e.preventDefault()
                      onAxis(a)
                    },
                  }
                : {})}
            >
              <div className="row between gap-8">
                <span className="part-label">{AXIS_LABEL[a]}</span>
                <span className="part-pct">{fmt(Math.floor(f * 1000) / 10)}%</span>
              </div>
              <div className="part-bar" aria-hidden>
                <span style={{ width: `${Math.min(100, f * 100)}%` }} />
              </div>
              <div className="axis-cats">
                {ks.map((k) => (
                  <CategoryRow
                    key={k}
                    k={k}
                    completion={completion}
                    toggle={toggle}
                    source={k === 'echo' ? undefined : sources?.[k]}
                  />
                ))}
              </div>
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
        {onAxis && !toggle ? `${t('card.pickHint')} ` : ''}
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
