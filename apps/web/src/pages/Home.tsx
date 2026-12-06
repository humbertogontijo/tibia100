import { useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { partRatio, type CompletionParts } from '@tibia100/shared/completion'
import { RareTile } from '../components/CharacterBits'
import { Radar, type RadarShares } from '../components/Completion'
import { BrandMark, IconArrowRight, IconSearch } from '../components/icons'
import { BoostedToday } from '../components/Planner'
import { holderPct, type AnyEntry, type Catalog, type Metric } from '../data/catalog'
import { useCatalogState } from '../data/CatalogProvider'
import { ObserverPromo } from '../observer/ObserverPromo'
import { COMPLETION_PARTS, formatCompletion, maxParts, PART_LABEL, PART_UNIT, PARTS, type PartKey } from '../lib/completion'
import type { Owned } from '../lib/insights'

/** The landing page. Saved characters live in the top bar's character menu. */
export function HomePage() {
  return <Welcome />
}

const PART_BLURB: Record<PartKey, string> = {
  charm: 'Finish bestiary entries, plus a bonus for each Echo Warden.',
  boss: 'Kill bosses to Prowess, Expertise and Mastery.',
  achievements: 'Collect achievement points.',
  titles: 'Earn every title.',
  quests: 'Finish every quest line.',
  outfits: 'Unlock outfits and their addons.',
  mounts: 'Tame, buy or earn every mount.',
  animus: 'Unlock the Animus Mastery of every creature.',
}

/**
 * The average Char Bazaar character, category by category: what the landing page draws in place
 * of a character. Always all categories: a player's own choice of what counts is for their
 * characters (and so are quest resets). Null when the data file has no score sample.
 */
function useBazaarAverage(catalog: Catalog | null) {
  return useMemo(() => {
    const sample = catalog?.scoreSample
    if (!catalog || !sample?.length) return null
    const max = maxParts(catalog)
    const sum = Object.fromEntries(COMPLETION_PARTS.map((k) => [k, 0])) as Record<PartKey, number>
    for (const row of sample) {
      const have = Object.fromEntries(COMPLETION_PARTS.map((k, i) => [k, row[i] ?? 0])) as CompletionParts
      for (const k of COMPLETION_PARTS) sum[k] += partRatio(have, max, k)
    }
    const share = Object.fromEntries(COMPLETION_PARTS.map((k) => [k, sum[k] / sample.length])) as Record<PartKey, number>
    const shares: RadarShares = share
    const ratio = PARTS.reduce((n, k) => n + share[k], 0) / PARTS.length
    return { share, shares, ratio, size: sample.length, max }
  }, [catalog])
}

function Welcome() {
  const navigate = useNavigate()
  const { catalog } = useCatalogState()
  const [name, setName] = useState('')
  const avg = useBazaarAverage(catalog)
  const max = catalog ? (avg?.max ?? maxParts(catalog)) : null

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
    return [...pick('achievement', 4), ...pick('bosstiary', 2), ...pick('bestiary', 2)]
  }, [catalog])

  return (
    <div>
      <header className="char-head">
        <span className="avatar avatar-lg home-mark" aria-hidden>
          <BrandMark />
        </span>
        <div className="grow">
          <h1>The road to 100% in Tibia</h1>
          <div className="meta">
            <span>Tibia completion tracker</span>
            <span>
              <span className="dot">· </span>
              {PARTS.length} categories
            </span>
            <span>
              <span className="dot">· </span>
              No account needed
            </span>
          </div>
        </div>
      </header>

      <section className="card completion" aria-label="How complete is your character?">
        <div className="completion-main">
          {avg ? (
            <Radar shares={avg.shares} size={248} labels title="The average character on the Char Bazaar" />
          ) : (
            <div className="skeleton home-radar-skeleton" aria-hidden />
          )}
          <div className="completion-score">
            <span className="eyebrow">Char Bazaar average</span>
            <div className="completion-pct">{avg ? formatCompletion(avg.ratio) : '–'}</div>
            <div className="completion-sub">
              {avg ? (
                <>
                  Tibia completed by the average character sold on the Char Bazaar (a sample of{' '}
                  <b>{avg.size.toLocaleString()}</b>). Where does yours land?
                </>
              ) : (
                'See how complete your character is, and get a plan for the points still out there.'
              )}
            </div>
            <form className="finder home-finder" onSubmit={submit} role="search">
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
            <div className="completion-sub muted small">Your characters are stored only in this browser.</div>
          </div>
        </div>

        {max && (
          <div className="completion-parts" aria-label="Categories">
            {PARTS.map((k) => {
              const f = avg?.share[k]
              return (
                <div key={k} className={`part part-${k}`}>
                  <div className="row between gap-8">
                    <span className="part-label">{PART_LABEL[k]}</span>
                    {f != null && (
                      <span className="part-pct" title="Char Bazaar average">
                        {Math.floor(f * 1000) / 10}%
                      </span>
                    )}
                  </div>
                  <div className="part-bar" aria-hidden>
                    <span style={{ width: `${Math.min(100, (f ?? 0) * 100)}%` }} />
                  </div>
                  <div className="part-foot">
                    <span className="num">
                      {max[k].toLocaleString()} {PART_UNIT[k]}
                    </span>
                    <span>{PART_BLURB[k]}</span>
                  </div>
                </div>
              )
            })}
          </div>
        )}
        <p className="completion-formula">
          Your score is the average of the categories, each an equal share. Don’t care about one? Leave it out.{' '}
          <Link to="/about">How the score works</Link>
        </p>
      </section>

      <section className="part-section home-section" aria-labelledby="home-how">
        <h2 id="home-how" className="section-title">
          How it works
        </h2>
        <div className="steps">
          <div className="card step">
            <span className="step-num">1</span>
            <h3>Find your character</h3>
            <p>If it was ever sold on the Char Bazaar, its bestiary, bosses and achievements come in with one click.</p>
          </div>
          <div className="card step">
            <span className="step-num">2</span>
            <h3>Fill in what's missing</h3>
            <p>Paste your achievements from Tibia.com, set bosstiary steps, and tick titles and Echo Wardens.</p>
          </div>
          <div className="card step">
            <span className="step-num">3</span>
            <h3>Follow the plan</h3>
            <p>Missing points ranked by value: where to hunt, which bosses to push, the titles you already qualify for.</p>
          </div>
        </div>
      </section>

      <ObserverPromo className="home-section" />

      {catalog && (
        <section className="home-section">
          <BoostedToday catalog={catalog} />
        </section>
      )}

      {showcase.length > 0 && (
        <section className="home-section" aria-labelledby="home-rare">
          <div className="row between wrap gap-8">
            <h2 id="home-rare" className="section-title">
              Rarest finishes on the Char Bazaar
            </h2>
            <Link to="/explore" className="row gap-4 small">
              Explore everything <IconArrowRight />
            </Link>
          </div>
          <div className="home-rare-grid">
            {showcase.map((item) => (
              <RareTile key={`${item.metric}:${item.entry.key}`} item={item} />
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
