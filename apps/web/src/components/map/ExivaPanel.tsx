/**
 * The map's exiva section: paste a Find Person or Find Fiend result, click where you stood, and the
 * map shades where the target can be (every cast intersected, see `lib/exiva.ts`). For Find Fiend,
 * the creatures of the named difficulty that spawn there, most spawns first.
 */
import { ToolBar } from './ToolBar'
import { useMemo, useState } from 'react'
import { useCatalogState } from '../../data/CatalogProvider'
import type { BestiaryEntry } from '../../data/catalog'
import type { SpawnsFile } from '../../data/spawns'
import { cellMayFit, parseExiva, type Cast, type Exiva } from '../../lib/exiva'
import { fmt, useT } from '../../i18n'

export type ExivaState = { casts: Cast[]; pending: Exiva | null }
export const NO_EXIVA: ExivaState = { casts: [], pending: null }

/** Floors a cast allows, from the floor it was cast on. */
function floorsFor(c: Cast): number[] {
  const z = c.from[2]
  const all = Array.from({ length: 16 }, (_, i) => i)
  if (c.exiva.level === 'same') return [z]
  if (c.exiva.level === 'higher') return all.filter((f) => f < z)
  if (c.exiva.level === 'lower') return all.filter((f) => f > z)
  return all
}

/** Bestiary creatures of `difficulty` with spawns where every cast fits: [key, spawns there]. */
export function fiendCandidates(spawns: SpawnsFile, entries: BestiaryEntry[], casts: Cast[], difficulty: string): [string, number][] {
  const floors = casts.map(floorsFor).reduce((a, b) => a.filter((f) => b.includes(f)))
  const out: [string, number][] = []
  for (const e of entries) {
    if (difficulty !== 'unknown' && (e.difficulty ?? '').toLowerCase() !== difficulty) continue
    if (e.rare) continue
    let n = 0
    for (const [x, y, z, count] of spawns.spawns[e.key] ?? [])
      if (floors.includes(z) && cellMayFit(casts, x, y, z, spawns.cell)) n += count
    if (n) out.push([e.key, n])
  }
  return out.sort(([a, n], [b, m]) => m - n || a.localeCompare(b))
}

export function ExivaPanel({
  state,
  onChange,
  spawns,
  onPickCreature,
  active,
}: {
  state: ExivaState
  onChange: (next: ExivaState) => void
  spawns: SpawnsFile | null
  onPickCreature: (key: string) => void
  active: string
}) {
  const t = useT()
  const { catalog } = useCatalogState()
  const [text, setText] = useState('')
  const [bad, setBad] = useState(false)
  const difficulty = state.casts.find((c) => c.exiva.difficulty)?.exiva.difficulty
  const candidates = useMemo(
    () => (catalog && spawns && difficulty && state.casts.length ? fiendCandidates(spawns, catalog.bestiary, state.casts, difficulty) : null),
    [catalog, spawns, difficulty, state.casts],
  )

  const read = (value: string) => {
    const e = parseExiva(value)
    setBad(!e && value.trim().length > 0)
    if (e) {
      setText('')
      onChange({ ...state, pending: e })
    } else setText(value)
  }

  const dirText = (e: Exiva) =>
    e.dir == null
      ? e.level === 'same'
        ? t('exiva.next')
        : e.level === 'higher'
          ? t('exiva.above')
          : t('exiva.below')
      : t(`exiva.range.${e.range}`, { dir: t(`exiva.dir.${e.dir}`) }) +
        (e.level === 'higher' ? ` · ${t('exiva.higher')}` : e.level === 'lower' ? ` · ${t('exiva.lower')}` : '')

  return (
    <section className="map-section map-exiva">
      <ToolBar
        title={t('exiva.title')}
        count={state.casts.length ? t('exiva.casts', { n: state.casts.length }) : undefined}
        info={<p>{t('exiva.hint')}</p>}
      />
      {state.pending ? (
        <p className="small exiva-pending">
          <b>{dirText(state.pending)}</b> · {t('exiva.clickWhere')}{' '}
          <button type="button" className="btn btn-sm" onClick={() => onChange({ ...state, pending: null })}>
            {t('common.cancel')}
          </button>
        </p>
      ) : (
        <>
          <input
            className="input"
            value={text}
            placeholder={t('exiva.paste')}
            aria-label={t('exiva.paste')}
            onChange={(e) => read(e.target.value)}
            onPaste={(e) => {
              e.preventDefault()
              read(e.clipboardData.getData('text'))
            }}
          />
          {bad && <p className="small text-danger">{t('exiva.bad')}</p>}
        </>
      )}
      {state.casts.length > 0 && (
        <ol className="exiva-casts small">
          {state.casts.map((c, i) => (
            <li key={i}>
              {dirText(c.exiva)}
              <span className="muted">
                {' '}
                · {c.from[0]},{c.from[1]},{c.from[2]}
              </span>{' '}
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                aria-label={t('exiva.remove')}
                onClick={() => onChange({ ...state, casts: state.casts.filter((_, j) => j !== i) })}
              >
                ×
              </button>
            </li>
          ))}
        </ol>
      )}
      {state.casts.length > 0 && (
        <button type="button" className="btn btn-sm" onClick={() => onChange({ casts: [], pending: null })}>
          {t('exiva.clear')}
        </button>
      )}
      {candidates && (
        <>
          <p className="small">
            {difficulty === 'unknown' ? t('exiva.anyDifficulty') : t('exiva.difficulty', { d: difficulty! })}
          </p>
          {candidates.length === 0 ? (
            <p className="muted small">{t('exiva.noCandidates')}</p>
          ) : (
            <ul className="exiva-candidates small">
              {candidates.slice(0, 30).map(([key, n]) => (
                <li key={key}>
                  <button type="button" className="chip" aria-pressed={key === active} onClick={() => onPickCreature(key)}>
                    {catalog?.index.bestiary.get(key)?.name ?? key} <span className="muted">· {fmt(n)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  )
}
