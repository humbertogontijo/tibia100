import { useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { CharacterCard, RareTile } from '../components/CharacterBits'
import { IconArrowRight, IconPlus, IconSearch } from '../components/icons'
import { holderPct, type AnyEntry, type Metric } from '../data/catalog'
import { useCatalogState } from '../data/CatalogProvider'
import { useCharacters } from '../data/characters'
import type { Owned } from '../lib/insights'

export function HomePage() {
  const characters = useCharacters()
  const { catalog } = useCatalogState()
  const mine = characters.filter((c) => c.source.kind !== 'shared')
  const friends = characters.filter((c) => c.source.kind === 'shared')

  if (!characters.length) return <Welcome />

  return (
    <div className="stack gap-32">
      <div className="page-head" style={{ marginBottom: 0 }}>
        <div>
          <h1>Your characters</h1>
          <p>Open a character to mark what it has, see what's rare, and compare it with friends.</p>
        </div>
        <Link to="/add" className="btn btn-primary">
          <IconPlus /> Add character
        </Link>
      </div>

      <div className="char-grid">
        {mine.map((c) => (
          <CharacterCard key={c.id} catalog={catalog} character={c} />
        ))}
        <Link to="/add" className="add-card">
          <span className="row gap-8">
            <IconPlus /> Add a character
          </span>
        </Link>
      </div>

      {friends.length > 0 && (
        <section className="stack gap-12">
          <h2 className="section-title">Shared with you</h2>
          <div className="char-grid">
            {friends.map((c) => (
              <CharacterCard key={c.id} catalog={catalog} character={c} />
            ))}
          </div>
        </section>
      )}

      {mine.length + friends.length >= 2 && (
        <div className="banner banner-accent">
          <span className="grow">
            You have {characters.length} characters. See who has the rarer collection.
          </span>
          <Link to="/compare" className="btn btn-sm btn-primary">
            Compare <IconArrowRight />
          </Link>
        </div>
      )}
    </div>
  )
}

function Welcome() {
  const navigate = useNavigate()
  const { catalog } = useCatalogState()
  const [name, setName] = useState('')

  function submit(e: FormEvent) {
    e.preventDefault()
    navigate(name.trim() ? `/add?name=${encodeURIComponent(name.trim())}` : '/add')
  }

  const showcase = useMemo(() => {
    if (!catalog) return []
    const pick = (metric: Metric, n: number): Owned[] =>
      (catalog[metric] as AnyEntry[])
        .map((entry) => ({ metric, entry, pct: holderPct(catalog, metric, entry) }))
        .filter((x) => x.pct != null && x.pct > 0)
        .sort((a, b) => a.pct! - b.pct!)
        .slice(0, n)
    return [...pick('achievement', 3), ...pick('mount', 2), ...pick('outfit', 2), ...pick('bosstiary', 1)]
  }, [catalog])

  return (
    <div>
      <section className="hero">
        <span className="eyebrow">Tibia character rarity</span>
        <h1>
          How <em>rare</em> is your character, really?
        </h1>
        <p className="lede">
          Check your achievements, bestiary, bosses, quests, outfits and mounts against{' '}
          {catalog ? catalog.characters.toLocaleString() : 'tens of thousands of'} characters sold on the Char Bazaar.
        </p>
        <form className="finder" onSubmit={submit} role="search">
          <label className="sr-only" htmlFor="finder-name">
            Character name
          </label>
          <input
            id="finder-name"
            className="input"
            placeholder="Your character's name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="off"
            autoFocus
          />
          <button type="submit" className="btn btn-primary btn-lg">
            <IconSearch /> <span className="hide-mobile">Find character</span>
          </button>
        </form>
        <p className="finder-note">No account needed. Your characters are stored only in this browser.</p>
      </section>

      <div className="steps">
        <div className="card step">
          <span className="step-num">1</span>
          <h3>Find your character</h3>
          <p>If it was ever sold on the Char Bazaar, we import everything in one click. Otherwise we fill in the basics from TibiaData.</p>
        </div>
        <div className="card step">
          <span className="step-num">2</span>
          <h3>Fill in the rest in minutes</h3>
          <p>Copy your achievements straight from Tibia.com. Tick bosses, outfits and mounts from searchable lists.</p>
        </div>
        <div className="card step">
          <span className="step-num">3</span>
          <h3>See what's rare and compare</h3>
          <p>Every entry shows how many characters have it. Share a link so friends can compare.</p>
        </div>
      </div>

      {showcase.length > 0 && (
        <section className="showcase">
          <div className="row between wrap gap-8">
            <h2 className="section-title">Rarest things on the Char Bazaar</h2>
            <Link to="/explore" className="row gap-4 small">
              Explore everything <IconArrowRight />
            </Link>
          </div>
          <div className="showcase-grid">
            {showcase.map((item) => (
              <RareTile key={`${item.metric}:${item.entry.key}`} item={item} />
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
