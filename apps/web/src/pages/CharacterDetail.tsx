import { useMemo, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useData } from '../context/DataContext'
import { useCharacters } from '../hooks/useCharacters'
import { getCharacter, upsertCharacter } from '../lib/characterStore'
import {
  bazaarRarityTableRowClass,
  bazaarRarityTextClass,
  formatPopulationPct,
} from '../lib/bazaarRarityStyle'
import { rarityPct } from '../lib/rarity'
import {
  lookupAchievementName,
  lookupBestiaryName,
  lookupBosstiaryName,
  lookupMountName,
  lookupOutfitName,
  lookupQuestName,
} from '../lib/wiki'
import { emptyCharacter } from '../lib/types'

export function CharacterDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const chars = useCharacters()
  const { rarity, wiki } = useData()
  const char = useMemo(() => (id ? getCharacter(id) : undefined), [id, chars])

  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')

  if (!id || !char) {
    return (
      <div className="page">
        <p>Character not found.</p>
        <Link to="/characters">Back to list</Link>
      </div>
    )
  }

  const current = char

  function startEdit() {
    setDraft(JSON.stringify(current, null, 2))
    setEditing(true)
  }

  function saveEdit() {
    try {
      const parsed = JSON.parse(draft) as Record<string, unknown>
      const next = emptyCharacter({
        ...current,
        ...parsed,
        id: current.id,
        name: typeof parsed.name === 'string' ? parsed.name : current.name,
      })
      upsertCharacter(next)
      setEditing(false)
    } catch {
      alert('Invalid JSON')
    }
  }

  return (
    <div className="page">
      <p>
        <Link to="/characters">← Characters</Link>
      </p>
      <header className="detail-header">
        <div>
          <h1>{current.name}</h1>
          <p className="muted">
            {[current.world, current.vocation, current.level != null ? `Lv ${current.level}` : '', current.sex]
              .filter(Boolean)
              .join(' · ') || 'No meta'}
          </p>
        </div>
        <div className="detail-actions">
          <button type="button" className="button button-secondary" onClick={() => navigate(`/compare?a=${current.id}`)}>
            Compare
          </button>
          {!editing ? (
            <button type="button" className="button button-ghost" onClick={startEdit}>
              Edit JSON
            </button>
          ) : (
            <>
              <button type="button" className="button" onClick={saveEdit}>
                Save
              </button>
              <button type="button" className="button button-ghost" onClick={() => setEditing(false)}>
                Cancel
              </button>
            </>
          )}
        </div>
      </header>

      {editing ? (
        <textarea className="textarea" rows={20} value={draft} onChange={(e) => setDraft(e.target.value)} />
      ) : (
        <>
          <Section title="Achievements" count={current.achievementIds.length}>
            <ItemTable
              rows={current.achievementIds.map((key) => {
                const pct = rarity && wiki ? rarityPct(rarity, 'achievement', key) : null
                return {
                  key,
                  name: wiki ? lookupAchievementName(wiki, key) : key,
                  pct,
                }
              })}
            />
          </Section>
          <Section title="Bestiary" count={current.bestiarySlugs.length}>
            <ItemTable
              rows={current.bestiarySlugs.map((slug) => ({
                key: slug,
                name: wiki ? lookupBestiaryName(wiki, slug) : slug,
                pct: rarity ? rarityPct(rarity, 'bestiary', slug) : null,
              }))}
            />
          </Section>
          <Section title="Bosstiary" count={current.bosstiarySlugs.length}>
            <ItemTable
              rows={current.bosstiarySlugs.map((slug) => ({
                key: slug,
                name: wiki ? lookupBosstiaryName(wiki, slug) : slug,
                pct: rarity ? rarityPct(rarity, 'bosstiary', slug) : null,
              }))}
            />
          </Section>
          <Section title="Quests" count={current.questKeys.length}>
            <ItemTable
              rows={current.questKeys.map((slug) => ({
                key: slug,
                name: wiki ? lookupQuestName(wiki, slug) : slug,
                pct: rarity ? rarityPct(rarity, 'quest', slug) : null,
              }))}
            />
          </Section>
          <Section title="Outfits" count={current.outfitSlugs.length}>
            <ul className="tag-list">
              {current.outfitSlugs.map((s) => (
                <li key={s}>{wiki ? lookupOutfitName(wiki, s) : s}</li>
              ))}
            </ul>
          </Section>
          <Section title="Mounts" count={current.mountIds.length}>
            <ul className="tag-list">
              {current.mountIds.map((m) => (
                <li key={m}>{wiki ? lookupMountName(wiki, m) : m}</li>
              ))}
            </ul>
          </Section>
        </>
      )}
    </div>
  )
}

function Section({
  title,
  count,
  children,
}: {
  title: string
  count: number
  children: ReactNode
}) {
  return (
    <section className="panel">
      <h2>
        {title} <span className="muted">({count})</span>
      </h2>
      {count === 0 ? <p className="muted small">None listed.</p> : children}
    </section>
  )
}

function ItemTable({
  rows,
}: {
  rows: { key: string; name: string; pct: number | null }[]
}) {
  const sorted = [...rows].sort((a, b) => {
    if (a.pct == null && b.pct == null) return a.name.localeCompare(b.name)
    if (a.pct == null) return 1
    if (b.pct == null) return -1
    return a.pct - b.pct || a.name.localeCompare(b.name)
  })
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            <th>Name</th>
            <th className="num">Population</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((row) => (
            <tr key={row.key} className={bazaarRarityTableRowClass(row.pct)}>
              <td>
                <span className={bazaarRarityTextClass(row.pct)}>{row.name}</span>
              </td>
              <td className="num">{formatPopulationPct(row.pct)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}