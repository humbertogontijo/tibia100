import { Link } from 'react-router-dom'
import { useCharacters } from '../hooks/useCharacters'
import { useData } from '../context/DataContext'

export function HomePage() {
  const chars = useCharacters()
  const { rarity, wiki } = useData()

  return (
    <div className="page">
      <h1>Tibia True Face</h1>
      <p className="lead">
        Track characters locally, compare progress, and explore population rarity — no account required.
      </p>
      <div className="card-grid">
        <section className="card">
          <h2>Characters</h2>
          <p>
            {chars.length === 0
              ? 'No saved characters yet.'
              : `${chars.length} character${chars.length === 1 ? '' : 's'} in local storage.`}
          </p>
          <Link className="button" to="/characters">
            Manage characters
          </Link>
        </section>
        <section className="card">
          <h2>Compare</h2>
          <p>Side-by-side achievements, bestiary, bosstiary, and quests with rarity highlights.</p>
          <Link className="button" to="/compare">
            Open compare
          </Link>
        </section>
        <section className="card">
          <h2>Statistics</h2>
          <p>
            {rarity && wiki
              ? `Population sample: ${rarity.populationN.toLocaleString()} characters.`
              : 'Load rarity data to browse the rarest entries.'}
          </p>
          <Link className="button button-secondary" to="/statistics">
            View statistics
          </Link>
        </section>
      </div>
    </div>
  )
}