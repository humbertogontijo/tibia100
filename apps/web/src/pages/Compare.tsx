import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useData } from '../context/DataContext'
import { useCharacters } from '../hooks/useCharacters'
import {
  buildAchievementCompareRows,
  buildBestiaryCompareRows,
  buildBosstiaryCompareRows,
  buildQuestCompareRows,
  type AchievementCompareRow,
  type HuntCompareRow,
} from '../lib/compare'
import {
  bazaarRarityTableRowClass,
  bazaarRarityTextClass,
  formatPopulationPct,
} from '../lib/bazaarRarityStyle'

type Tab = 'achievements' | 'bestiary' | 'bosstiary' | 'quests'

const tabs: { id: Tab; label: string }[] = [
  { id: 'achievements', label: 'Achievements' },
  { id: 'bestiary', label: 'Bestiary' },
  { id: 'bosstiary', label: 'Bosstiary' },
  { id: 'quests', label: 'Quests' },
]

export function ComparePage() {
  const chars = useCharacters()
  const { rarity, wiki } = useData()
  const [params, setParams] = useSearchParams()
  const [tab, setTab] = useState<Tab>('achievements')

  const idA = params.get('a') ?? ''
  const idB = params.get('b') ?? ''

  const charA = chars.find((c) => c.id === idA) ?? null
  const charB = chars.find((c) => c.id === idB) ?? null

  const achievementRows = useMemo(() => {
    if (!rarity || !wiki || tab !== 'achievements') return []
    return buildAchievementCompareRows(charA, charB, rarity, wiki)
  }, [tab, charA, charB, rarity, wiki])

  const huntRows = useMemo((): HuntCompareRow[] => {
    if (!rarity || !wiki) return []
    switch (tab) {
      case 'bestiary':
        return buildBestiaryCompareRows(charA, charB, rarity, wiki)
      case 'bosstiary':
        return buildBosstiaryCompareRows(charA, charB, rarity, wiki)
      case 'quests':
        return buildQuestCompareRows(charA, charB, rarity, wiki)
      default:
        return []
    }
  }, [tab, charA, charB, rarity, wiki])

  function setPair(nextA: string, nextB: string) {
    const p = new URLSearchParams(params)
    if (nextA) p.set('a', nextA)
    else p.delete('a')
    if (nextB) p.set('b', nextB)
    else p.delete('b')
    setParams(p)
  }

  if (chars.length === 0) {
    return (
      <div className="page">
        <h1>Compare</h1>
        <p>
          Add at least one character on the{' '}
          <Link to="/characters">Characters</Link> page.
        </p>
      </div>
    )
  }

  return (
    <div className="page">
      <h1>Compare</h1>
      <div className="form-grid compare-pickers">
        <label>
          Character A
          <select value={idA} onChange={(e) => setPair(e.target.value, idB)}>
            <option value="">—</option>
            {chars.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Character B
          <select value={idB} onChange={(e) => setPair(idA, e.target.value)}>
            <option value="">—</option>
            {chars.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {!charA && !charB && <p className="muted">Pick one or two characters.</p>}

      <div className="tab-bar" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={tab === t.id ? 'tab active' : 'tab'}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {!rarity || !wiki ? (
        <p className="muted">Waiting for rarity / wiki data…</p>
      ) : (
        <div className="table-wrap">
          <table className="data-table compare-table">
            <thead>
              <tr>
                <th>Name</th>
                {tab === 'achievements' && (
                  <>
                    <th>Category</th>
                    <th className="num">Pts</th>
                  </>
                )}
                <th className="num">Population</th>
                <th className="center">{charA?.name ?? 'A'}</th>
                <th className="center">{charB?.name ?? 'B'}</th>
              </tr>
            </thead>
            <tbody>
              {tab === 'achievements'
                ? achievementRows.map((row: AchievementCompareRow) => (
                    <CompareRowCells key={row.key} row={row} showAchievementMeta />
                  ))
                : huntRows.map((row) => <CompareRowCells key={row.key} row={row} />)}
            </tbody>
          </table>
          {tab === 'achievements' && achievementRows.length === 0 && (
            <p className="muted">No overlapping entries for this tab.</p>
          )}
          {tab !== 'achievements' && huntRows.length === 0 && (
            <p className="muted">No overlapping entries for this tab.</p>
          )}
        </div>
      )}
    </div>
  )
}

function CompareRowCells({
  row,
  showAchievementMeta,
}: {
  row: HuntCompareRow | AchievementCompareRow
  showAchievementMeta?: boolean
}) {
  const ach = showAchievementMeta ? (row as AchievementCompareRow) : null
  return (
    <tr className={bazaarRarityTableRowClass(row.populationPct)}>
      <td>
        <span className={bazaarRarityTextClass(row.populationPct)}>{row.name}</span>
      </td>
      {ach && (
        <>
          <td className="muted small">{ach.category}</td>
          <td className="num">{ach.points ?? '—'}</td>
        </>
      )}
      <td className="num">{formatPopulationPct(row.populationPct)}</td>
      <td className="center">{row.onA ? '✓' : ''}</td>
      <td className="center">{row.onB ? '✓' : ''}</td>
    </tr>
  )
}