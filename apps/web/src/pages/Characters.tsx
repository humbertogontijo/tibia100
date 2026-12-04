import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  deleteCharacter,
  exportCharactersJson,
  importCharactersJson,
  upsertCharacter,
} from '../lib/characterStore'
import { achievementNamesTextToIds } from '../lib/importHelpers'
import { emptyCharacter } from '../lib/types'
import { useCharacters } from '../hooks/useCharacters'
import { useData } from '../context/DataContext'

export function CharactersPage() {
  const chars = useCharacters()
  const { wiki } = useData()
  const [jsonText, setJsonText] = useState('')
  const [achText, setAchText] = useState('')
  const [formName, setFormName] = useState('')
  const [formWorld, setFormWorld] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  function flash(ok: string) {
    setError(null)
    setMessage(ok)
  }

  function flashErr(msg: string) {
    setMessage(null)
    setError(msg)
  }

  function handleImportJson() {
    try {
      importCharactersJson(jsonText, 'merge')
      flash('Imported JSON into local storage.')
      setJsonText('')
    } catch (e) {
      flashErr(e instanceof Error ? e.message : 'Invalid JSON')
    }
  }

  function handleQuickAdd() {
    const name = formName.trim()
    if (!name) {
      flashErr('Name is required.')
      return
    }
    const achievementIds = achievementNamesTextToIds(achText, wiki)
    const id = crypto.randomUUID()
    upsertCharacter(
      emptyCharacter({
        id,
        name,
        world: formWorld.trim() || undefined,
        achievementIds,
      }),
    )
    flash(`Added “${name}”.`)
    setFormName('')
    setFormWorld('')
    setAchText('')
  }

  function handleExport() {
    const blob = new Blob([exportCharactersJson()], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'ttf-characters.json'
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="page">
      <h1>Characters</h1>
      <p className="lead">Stored under <code>ttf.characters.v1</code> in this browser.</p>

      {message && <p className="banner banner-info">{message}</p>}
      {error && (
        <p className="banner banner-warn" role="alert">
          {error}
        </p>
      )}

      <section className="panel">
        <h2>Saved</h2>
        {chars.length === 0 ? (
          <p className="muted">No characters yet — import JSON or use the quick form below.</p>
        ) : (
          <ul className="char-list">
            {chars.map((c) => (
              <li key={c.id} className="char-list-item">
                <div>
                  <Link to={`/characters/${c.id}`} className="char-link">
                    {c.name}
                  </Link>
                  <span className="muted char-meta">
                    {c.world ? `${c.world} · ` : ''}
                    {c.achievementIds.length} achievements
                  </span>
                </div>
                <button type="button" className="button button-ghost" onClick={() => deleteCharacter(c.id)}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
        <button type="button" className="button button-secondary" onClick={handleExport} disabled={chars.length === 0}>
          Export all JSON
        </button>
      </section>

      <section className="panel">
        <h2>Paste JSON</h2>
        <p className="muted small">
          Single <code>LocalCharacter</code> object or an array. Unknown fields are ignored; missing arrays default
          to empty.
        </p>
        <textarea
          className="textarea"
          rows={8}
          value={jsonText}
          onChange={(e) => setJsonText(e.target.value)}
          placeholder='{"name":"Sir Tibia","achievementIds":["1","2"],...}'
        />
        <button type="button" className="button" onClick={handleImportJson} disabled={!jsonText.trim()}>
          Import merge
        </button>
      </section>

      <section className="panel">
        <h2>Quick add</h2>
        <div className="form-grid">
          <label>
            Name
            <input value={formName} onChange={(e) => setFormName(e.target.value)} />
          </label>
          <label>
            World
            <input value={formWorld} onChange={(e) => setFormWorld(e.target.value)} />
          </label>
        </div>
        <label>
          Achievements (one name per line)
          <textarea
            className="textarea"
            rows={6}
            value={achText}
            onChange={(e) => setAchText(e.target.value)}
            placeholder={'Dragon Slayer\nMaster Explosiver'}
          />
        </label>
        <p className="muted small">
          Names are slugified and matched against the wiki catalog when loaded; numeric Tibia ids are accepted as-is.
        </p>
        <button type="button" className="button" onClick={handleQuickAdd}>
          Add character
        </button>
      </section>
    </div>
  )
}