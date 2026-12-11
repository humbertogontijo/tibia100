import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { CharacterLink, useOpenCharacter } from '../components/OpenCharacter'
import { IconInfo, IconSearch } from '../components/icons'
import { Combobox, Segmented, useToast } from '../components/ui'
import { METRIC_LABEL, METRICS, type Catalog } from '../data/catalog'
import { useCatalogState } from '../data/CatalogProvider'
import { warmBazaar } from '../data/bazaarFiles'
import { localRef } from '../data/lookedUp'
import { auctionVariants, placeVariants } from '../lib/variants'
import { VariantPicker } from '../components/VariantPicker'
import { useWorlds } from '../data/worlds'
import { newCharacter, saveCharacter, useCharacters, type Sex } from '../data/characters'
import {
  findAuction,
  findInBazaar,
  findOnTibia,
  normalizeName,
  auctionPath,
  type BazaarMatch,
  type TibiaDataCharacter,
} from '../data/lookup'
import { useObserverStatus } from '../observer/ObserverPromo'
import { useObserverCharacters } from '../observer/useObserverCharacters'
import { fmt, fmtDate, tr, useT } from '../i18n'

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
  const worlds = useWorlds()
  // A search is likely: have the name and snapshot files' footers ready, so it starts at the data.
  useEffect(() => {
    if (catalog) warmBazaar(catalog, ['names', 'auctions'])
  }, [catalog])
  const characters = useCharacters()
  const navigate = useNavigate()
  const openCharacter = useOpenCharacter()
  const toast = useToast()
  const t = useT()

  const searched = params.get('name')?.trim() ?? ''
  const auctionParam = Number(params.get('auction'))
  const auctionId = Number.isInteger(auctionParam) && auctionParam > 0 ? auctionParam : 0
  // Opened from a compare slot: `cmp` is the slot (a or b), `other` the character in the other one.
  const cmpSlot = params.get('cmp') === 'a' || params.get('cmp') === 'b' ? (params.get('cmp') as 'a' | 'b') : null
  const cmpOther = params.get('other') ?? ''
  const returnTo: Record<string, string> = cmpSlot ? { cmp: cmpSlot, ...(cmpOther ? { other: cmpOther } : {}) } : {}
  const [query, setQuery] = useState(searched)
  const [bazaar, setBazaar] = useState<Status<BazaarMatch>>({ state: 'idle' })
  const [tibia, setTibia] = useState<Status<TibiaDataCharacter>>({ state: 'idle' })

  // With Observer linked: the characters it has seen that aren't saved here yet.
  const onAccount = useObserverCharacters(useObserverStatus() === 'linked')
  const notAdded = useMemo(
    () =>
      onAccount
        .filter((o) => !characters.some((c) => normalizeName(c.name) === normalizeName(o.name)))
        .sort((a, b) => b.level - a.level),
    [onAccount, characters],
  )

  const [form, setForm] = useState({ name: '', world: '', vocation: '', level: '', sex: 'male' as Sex })
  const [useSnapshot, setUseSnapshot] = useState(true)
  // Which Nomad, Horse or Butterfly each of the auction's rows is (the bazaar can't say).
  // Per auction found, so another search starts from the guess again.
  const [pickedBy, setPickedBy] = useState<Record<number, Record<string, string>>>({})
  const found = bazaar.state === 'found' ? bazaar.value : null
  const picked = (found && pickedBy[found.auctionId]) || {}
  const setPicked = (next: Record<string, string>) => found && setPickedBy((p) => ({ ...p, [found.auctionId]: next }))
  const variants = useMemo(() => (catalog && found ? auctionVariants(catalog, found) : []), [catalog, found])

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
        () => live && setTibia({ state: 'error', message: t('add.tibiaDown') }),
      )
    } else {
      setTibia({ state: 'idle' })
    }
    return () => {
      live = false
    }
    // Not `t`: it only words an error, and a language change shouldn't ask TibiaData again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searched, auctionId, catalog])

  // Prefill: live TibiaData beats the (older) auction snapshot.
  useEffect(() => {
    const b = bazaar.state === 'found' ? bazaar.value : null
    const d = tibia.state === 'found' ? tibia.value : null
    if (!b && !d) return
    setForm((f) => ({
      name: d?.name ?? b?.name ?? f.name,
      world: d?.world || b?.world || f.world,
      vocation: d?.vocation || b?.vocation || f.vocation,
      level: String(d?.level || b?.level || f.level || ''),
      sex: d?.sex ?? b?.sex ?? f.sex,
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
    // A fresh name search drops a pinned auction id so we take the latest sale of that name, but
    // keeps where to go back to (the compare page's slot).
    if (n) setParams({ name: n, ...returnTo })
  }

  function create(e: FormEvent) {
    e.preventDefault()
    const name = form.name.trim()
    if (!name) return
    const snap = useSnapshot && bazaar.state === 'found' ? placeVariants(bazaar.value, picked) : null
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
              ...(snap.echo ? { echo: snap.echo } : {}),
            }
          : {}),
      }),
    )
    toast(snap ? t('add.addedSnap', { name: c.name }) : t('add.added', { name: c.name }))
    if (cmpSlot) {
      const pair = new URLSearchParams({ [cmpSlot]: localRef(c.id) })
      if (cmpOther) pair.set(cmpSlot === 'a' ? 'b' : 'a', cmpOther)
      navigate(`/compare?${pair}`)
    } else {
      openCharacter(c.id)
    }
  }

  return (
    <div className="add-layout">
      <div className="page-head">
        <div>
          <h1>{t('add.title')}</h1>
          <p>{t('add.sub')}</p>
        </div>
      </div>

      <form className="card card-pad stack gap-12" onSubmit={search} role="search">
        <label className="field-label" htmlFor="lookup-name">
          {t('home.charName')}
        </label>
        <div className="row gap-8">
          <input
            id="lookup-name"
            className="input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('add.namePh')}
            autoComplete="off"
            autoFocus={!searched}
          />
          <button type="submit" className="btn btn-primary" disabled={!query.trim() || !catalog}>
            <IconSearch /> {t('add.lookUp')}
          </button>
        </div>
        {notAdded.length > 0 && (
          <div className="add-seen">
            <span className="muted small">{t('add.seenByObserver')}</span>
            <ul>
              {notAdded.map((o) => (
                <li key={o.characterId}>
                  <button
                    type="button"
                    className="add-seen-row"
                    aria-current={normalizeName(o.name) === normalizeName(searched) || undefined}
                    onClick={() => {
                      setQuery(o.name)
                      setParams({ name: o.name, ...returnTo })
                    }}
                  >
                    <b>{o.name}</b>
                    <span className="muted small">
                      {[t('plan.level', { level: o.level }), String(o.vocation).replace(/([a-z])([A-Z])/g, '$1 $2'), o.world].join(' · ')}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {searched && (
          <div className="lookup-status">
            <StatusLine
              status={bazaar}
              loading={t('add.searching')}
              found={(m) =>
                auctionId
                  ? t('add.foundAuction', { id: String(m.auctionId), date: formatDate(m.auctionDate) })
                  : t('add.foundArchive', { date: formatDate(m.auctionDate) })
              }
              missing={auctionId ? t('add.auctionMissing', { id: String(auctionId) }) : t('add.archiveMissing')}
            />
            <StatusLine
              status={tibia}
              loading={t('add.checking')}
              found={(d) => t('add.foundTibia', { level: d.level, vocation: d.vocation, world: d.world })}
              missing={t('add.tibiaMissing')}
            />
          </div>
        )}
      </form>

      {lookupDone && (
        <form className="stack gap-16 mt-20" onSubmit={create}>
          {bazaar.state === 'found' && catalog && (
            <SnapshotCard catalog={catalog} match={bazaar.value} checked={useSnapshot} onChange={setUseSnapshot} />
          )}
          {useSnapshot && variants.length > 0 && catalog && (
            <VariantPicker catalog={catalog} groups={variants} picked={picked} onChange={setPicked} />
          )}

          <div className="card card-pad stack gap-16">
            <div>
              <h2 className="section-title">{t('add.details')}</h2>
              <p className="muted small mt-4">
                {tibia.state === 'found' || bazaar.state === 'found'
                  ? t('add.filled')
                  : t('add.notFilled')}
              </p>
            </div>
            <div className="form-grid">
              <div className="field">
                <label className="field-label" htmlFor="f-name">
                  {t('char.name')}
                </label>
                <input id="f-name" className="input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="f-world">
                  {t('char.world')}
                </label>
                <Combobox
                  id="f-world"
                  value={form.world}
                  onChange={(world) => setForm({ ...form, world })}
                  options={worlds}
                  placeholder={t('add.worldPh')}
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="f-voc">
                  {t('char.vocation')}
                </label>
                <select id="f-voc" className="select" value={form.vocation} onChange={(e) => setForm({ ...form, vocation: e.target.value })}>
                  <option value="">{t('add.choose')}</option>
                  {VOCATIONS.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label className="field-label" htmlFor="f-level">
                  {t('char.level')}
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
                <span className="field-label">{t('char.sex')}</span>
                <Segmented
                  label={t('char.sex')}
                  value={form.sex}
                  onChange={(sex) => setForm({ ...form, sex })}
                  options={[
                    { value: 'male', label: t('char.male') },
                    { value: 'female', label: t('char.female') },
                  ]}
                />
                <span className="field-hint">{t('add.sexHint')}</span>
              </div>
            </div>
          </div>

          {existing && (
            <div className="banner">
              <IconInfo />
              <span className="grow">
                {tr('add.already', { name: <b>{existing.name}</b> })}
              </span>
              <CharacterLink id={existing.id} className="btn btn-sm">
                {t('add.openIt')}
              </CharacterLink>
            </div>
          )}

          <div className="row gap-8 justify-end">
            <Link to="/" className="btn btn-ghost">
              {t('common.cancel')}
            </Link>
            <button type="submit" className="btn btn-primary btn-lg" disabled={!form.name.trim()}>
              {bazaar.state === 'found' && useSnapshot ? t('add.withSnapshot') : t('acct.addCharacter')}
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
  const t = useT()
  return (
    <div className="found">
      <div>
        <span className="eyebrow">{t('src.snapshot')}</span>
        <h2 className="section-title mt-4">
          {t('add.soldOn', { name: match.name, date: formatDate(match.auctionDate) })}
        </h2>
        <p className="muted small mt-4">
          {t('add.snapText', { level: match.level ?? '', vocation: match.vocation, world: match.world })}{' '}
          {match.auctionId > 0 ? <Link to={auctionPath(match.auctionId)}>{t('add.viewSnap')}</Link> : null}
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
                {unknown ? ` ${t('add.notCaptured')}` : ` / ${fmt(catalog[m].length)}`}
              </div>
            </div>
          )
        })}
      </div>
      <label className="toggle">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span>
          <b>{t('add.importSnap')}</b>
          <br />
          <span className="muted small">{t('add.untick')}</span>
        </span>
      </label>
    </div>
  )
}

function formatDate(iso: string): string {
  return fmtDate(`${iso}T12:00:00Z`, { year: 'numeric', month: 'short', day: 'numeric' })
}
