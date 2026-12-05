import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { IconInfo, IconSearch } from '../components/icons'
import { Combobox, Segmented, useToast } from '../components/ui'
import { METRIC_LABEL, METRICS, type Catalog } from '../data/catalog'
import { useCatalogState } from '../data/CatalogProvider'
import { newCharacter, saveCharacter, useCharacters, type Sex } from '../data/characters'
import {
  findAuction,
  findInBazaar,
  findOnTibia,
  normalizeName,
  snapshotPath,
  type BazaarMatch,
  type TibiaDataCharacter,
} from '../data/lookup'

const VOCATIONS = [
  'None',
  'Knight',
  'Elite Knight',
  'Paladin',
  'Royal Paladin',
  'Sorcerer',
  'Master Sorcerer',
  'Druid',
  'Elder Druid',
  'Monk',
  'Exalted Monk',
]

type Status<T> = { state: 'idle' | 'loading' } | { state: 'found'; value: T } | { state: 'missing' } | { state: 'error'; message: string }

export function AddCharacterPage() {
  const [params, setParams] = useSearchParams()
  const { catalog } = useCatalogState()
  const characters = useCharacters()
  const navigate = useNavigate()
  const toast = useToast()

  const searched = params.get('name')?.trim() ?? ''
  const auctionParam = Number(params.get('auction'))
  const auctionId = Number.isInteger(auctionParam) && auctionParam > 0 ? auctionParam : 0
  const [query, setQuery] = useState(searched)
  const [bazaar, setBazaar] = useState<Status<BazaarMatch>>({ state: 'idle' })
  const [tibia, setTibia] = useState<Status<TibiaDataCharacter>>({ state: 'idle' })

  const [form, setForm] = useState({ name: '', world: '', vocation: '', level: '', sex: 'male' as Sex })
  const [useSnapshot, setUseSnapshot] = useState(true)

  // Run both lookups whenever the searched name (or pinned auction) changes.
  useEffect(() => {
    if ((!searched && !auctionId) || !catalog) return
    let live = true
    if (searched) setForm((f) => ({ ...f, name: searched }))
    setBazaar({ state: 'loading' })
    setTibia({ state: 'loading' })
    const archive = auctionId ? findAuction(catalog, auctionId) : findInBazaar(catalog, searched)
    archive.then(
      (m) => {
        if (!live) return
        setBazaar(m ? { state: 'found', value: m } : { state: 'missing' })
        if (m && !searched) setForm((f) => ({ ...f, name: m.name }))
      },
      (e: unknown) => live && setBazaar({ state: 'error', message: e instanceof Error ? e.message : String(e) }),
    )
    const tibiaName = searched || undefined
    if (tibiaName) {
      findOnTibia(tibiaName).then(
        (c) => live && setTibia(c ? { state: 'found', value: c } : { state: 'missing' }),
        () => live && setTibia({ state: 'error', message: 'TibiaData is unavailable right now, so fill in the details below' }),
      )
    } else {
      setTibia({ state: 'idle' })
    }
    return () => {
      live = false
    }
  }, [searched, auctionId, catalog])

  // Prefill: live TibiaData beats the (older) auction snapshot.
  useEffect(() => {
    const b = bazaar.state === 'found' ? bazaar.value : null
    const t = tibia.state === 'found' ? tibia.value : null
    if (!b && !t) return
    setForm((f) => ({
      name: t?.name ?? b?.name ?? f.name,
      world: t?.world || b?.world || f.world,
      vocation: t?.vocation || b?.vocation || f.vocation,
      level: String(t?.level || b?.level || f.level || ''),
      sex: t?.sex ?? b?.sex ?? f.sex,
    }))
  }, [bazaar, tibia])

  const lookupDone =
    (searched || auctionId > 0) &&
    bazaar.state !== 'loading' &&
    bazaar.state !== 'idle' &&
    (!searched || tibia.state !== 'loading')
  const existing = characters.find((c) => normalizeName(c.name) === normalizeName(form.name))

  function search(e: FormEvent) {
    e.preventDefault()
    const n = query.trim()
    // A fresh name search drops a pinned auction id so we take the latest sale of that name.
    if (n) setParams({ name: n })
  }

  function create(e: FormEvent) {
    e.preventDefault()
    const name = form.name.trim()
    if (!name) return
    const snap = useSnapshot && bazaar.state === 'found' ? bazaar.value : null
    const live = tibia.state === 'found' && normalizeName(tibia.value.name) === normalizeName(name) ? tibia.value : null
    const c = saveCharacter(
      newCharacter({
        name,
        world: form.world.trim(),
        vocation: form.vocation,
        level: form.level ? Number(form.level) : null,
        sex: form.sex,
        ...(live
          ? {
              profile: {
                achievementPoints: live.achievementPoints,
                titles: live.unlockedTitles,
                checkedAt: new Date().toISOString(),
              },
            }
          : {}),
        ...(snap
          ? {
              source: { kind: 'bazaar', auctionId: snap.auctionId, auctionDate: snap.auctionDate },
              achievement: snap.achievement,
              bestiary: snap.bestiary,
              bosstiary: snap.bosstiary,
              quest: snap.quest,
              mount: snap.mount,
              outfit: snap.outfit,
              steps: snap.steps,
              ...(snap.title ? { title: snap.title } : {}),
              ...(snap.animus ? { animus: snap.animus } : {}),
            }
          : {}),
      }),
    )
    toast(snap ? `${c.name} added with the Char Bazaar snapshot` : `${c.name} added`)
    navigate(`/c/${c.id}`)
  }

  return (
    <div className="add-layout">
      <div className="page-head">
        <div>
          <h1>Add a character</h1>
          <p>Type the exact in-game name. We check our Char Bazaar archive and TibiaData, then fill in what we can.</p>
        </div>
      </div>

      <form className="card card-pad stack gap-12" onSubmit={search} role="search">
        <label className="field-label" htmlFor="lookup-name">
          Character name
        </label>
        <div className="row gap-8">
          <input
            id="lookup-name"
            className="input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="e.g. Zero Curse"
            autoComplete="off"
            autoFocus={!searched}
          />
          <button type="submit" className="btn btn-primary" disabled={!query.trim() || !catalog}>
            <IconSearch /> Look up
          </button>
        </div>
        {searched && (
          <div className="lookup-status">
            <StatusLine
              status={bazaar}
              loading="Searching the Char Bazaar archive…"
              found={(m) =>
                auctionId
                  ? `Char Bazaar auction #${m.auctionId} (sold ${formatDate(m.auctionDate)})`
                  : `Found in the Char Bazaar archive (sold ${formatDate(m.auctionDate)})`
              }
              missing={
                auctionId
                  ? `Auction #${auctionId} is not in the Char Bazaar archive`
                  : 'Not in the Char Bazaar archive (only characters that were sold are)'
              }
            />
            <StatusLine
              status={tibia}
              loading="Checking TibiaData…"
              found={(t) => `Found on TibiaData: level ${t.level} ${t.vocation}, ${t.world}`}
              missing="TibiaData has no character with this name"
            />
          </div>
        )}
      </form>

      {lookupDone && (
        <form className="stack gap-16" style={{ marginTop: 20 }} onSubmit={create}>
          {bazaar.state === 'found' && catalog && (
            <SnapshotCard catalog={catalog} match={bazaar.value} checked={useSnapshot} onChange={setUseSnapshot} />
          )}

          <div className="card card-pad stack gap-16">
            <div>
              <h2 className="section-title">Character details</h2>
              <p className="muted small" style={{ marginTop: 4 }}>
                {tibia.state === 'found' || bazaar.state === 'found'
                  ? 'Filled in for you. Adjust anything that looks off.'
                  : "We couldn't look this character up, so fill these in yourself. Only the name is required."}
              </p>
            </div>
            <div className="form-grid">
              <div className="field">
                <label className="field-label" htmlFor="f-name">
                  Name
                </label>
                <input id="f-name" className="input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="f-world">
                  World
                </label>
                <Combobox
                  id="f-world"
                  value={form.world}
                  onChange={(world) => setForm({ ...form, world })}
                  options={catalog?.worlds ?? []}
                  placeholder="Start typing… e.g. Antica"
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="f-voc">
                  Vocation
                </label>
                <select id="f-voc" className="select" value={form.vocation} onChange={(e) => setForm({ ...form, vocation: e.target.value })}>
                  <option value="">Choose…</option>
                  {VOCATIONS.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label className="field-label" htmlFor="f-level">
                  Level
                </label>
                <input
                  id="f-level"
                  className="input num"
                  type="number"
                  min={1}
                  max={5000}
                  inputMode="numeric"
                  value={form.level}
                  onChange={(e) => setForm({ ...form, level: e.target.value })}
                />
              </div>
              <div className="field">
                <span className="field-label">Sex</span>
                <Segmented
                  label="Sex"
                  value={form.sex}
                  onChange={(sex) => setForm({ ...form, sex })}
                  options={[
                    { value: 'male', label: 'Male' },
                    { value: 'female', label: 'Female' },
                  ]}
                />
                <span className="field-hint">Used to show the right outfit sprites.</span>
              </div>
            </div>
          </div>

          {existing && (
            <div className="banner">
              <IconInfo />
              <span className="grow">
                You already have <b>{existing.name}</b> saved.
              </span>
              <Link to={`/c/${existing.id}`} className="btn btn-sm">
                Open it
              </Link>
            </div>
          )}

          <div className="row gap-8" style={{ justifyContent: 'flex-end' }}>
            <Link to="/" className="btn btn-ghost">
              Cancel
            </Link>
            <button type="submit" className="btn btn-primary btn-lg" disabled={!form.name.trim()}>
              {bazaar.state === 'found' && useSnapshot ? 'Add with snapshot' : 'Add character'}
            </button>
          </div>
        </form>
      )}
    </div>
  )
}

function StatusLine<T>({
  status,
  loading,
  found,
  missing,
}: {
  status: Status<T>
  loading: string
  found: (v: T) => string
  missing: string
}) {
  const cls =
    status.state === 'found' ? 'ok' : status.state === 'missing' || status.state === 'error' ? 'miss' : 'loading'
  const text =
    status.state === 'found'
      ? found(status.value)
      : status.state === 'missing'
        ? missing
        : status.state === 'error'
          ? status.message
          : loading
  return (
    <div className={`status-line ${cls}`}>
      <span className="dotx" />
      {text}
    </div>
  )
}

function SnapshotCard({
  catalog,
  match,
  checked,
  onChange,
}: {
  catalog: Catalog
  match: BazaarMatch
  checked: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <div className="found">
      <div>
        <span className="eyebrow">Char Bazaar snapshot</span>
        <h2 className="section-title" style={{ marginTop: 4 }}>
          {match.name} was sold on {formatDate(match.auctionDate)}
        </h2>
        <p className="muted small" style={{ marginTop: 4 }}>
          Level {match.level} {match.vocation} on {match.world}. The auction page listed everything below, and it's yours to
          import as a starting point. You can update it afterwards.{' '}
          {match.auctionId > 0 ? <Link to={snapshotPath(match.auctionId)}>View full snapshot</Link> : null}
        </p>
      </div>
      <div className="found-stats">
        {METRICS.map((m) => {
          const n = m === 'outfit' ? Object.keys(match.outfit).length : match[m].length
          const unknown = match.unknown.includes(m)
          return (
            <div key={m} className="mini-stat">
              <div className="v">{unknown ? '—' : n}</div>
              <div className="l">
                {METRIC_LABEL[m]}
                {unknown ? ' (not captured)' : ` / ${catalog[m].length}`}
              </div>
            </div>
          )
        })}
      </div>
      <label className="toggle">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span>
          <b>Import this snapshot</b>
          <br />
          <span className="muted small">Untick if this isn't your character (names can be reused after a sale).</span>
        </span>
      </label>
    </div>
  )
}

function formatDate(iso: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}
