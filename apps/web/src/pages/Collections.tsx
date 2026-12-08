/**
 * Collections: `/collections` lists them, `/collections/:id` edits one (sections of goals, checked
 * against a character), `/collections/shared#…` previews one from a link and saves a copy.
 */
import { useMemo, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import { EntryArt } from '../components/Slot'
import { useToast } from '../components/ui'
import { METRIC_LABEL, STEP_LABEL, isCreatureMetric, normalizeLookup, type Catalog } from '../data/catalog'
import { useCatalogState } from '../data/CatalogProvider'
import { stepOf, useCharacters, type Character } from '../data/characters'
import {
  COLLECTION_KINDS,
  collectionLink,
  decodeCollection,
  deleteCollection,
  itemDone,
  itemName,
  itemProgress,
  newCollection,
  newSection,
  saveCollection,
  saveCopy,
  useCollection,
  useCollections,
  type Collection,
  type CollectionItem,
  type CollectionKind,
} from '../data/collections'
import { ownedTitles } from '../lib/completion'
import { useT } from '../i18n'

const CHAR_KEY = 'tibia100.collectionCharacter'

/** The character progress is checked against, remembered between visits. */
function useProgressCharacter(): [Character | undefined, Character[], (id: string) => void] {
  const characters = useCharacters()
  const [id, setId] = useState<string>(() => {
    try {
      return localStorage.getItem(CHAR_KEY) ?? ''
    } catch {
      return ''
    }
  })
  const pick = (next: string) => {
    setId(next)
    try {
      localStorage.setItem(CHAR_KEY, next)
    } catch {
      /* storage blocked */
    }
  }
  return [characters.find((c) => c.id === id) ?? characters[0], characters, pick]
}

function CharacterPick({ character, characters, onPick }: { character?: Character; characters: Character[]; onPick: (id: string) => void }) {
  const t = useT()
  if (!characters.length) return <span className="muted small">{t('coll.noCharacters')}</span>
  return (
    <label className="coll-char">
      {t('coll.progressFor')}
      <select className="input" value={character?.id ?? ''} onChange={(e) => onPick(e.target.value)}>
        {characters.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
    </label>
  )
}

type Tally = { done: number; total: number; share: number }

function tally(catalog: Catalog, c: Character | undefined, items: CollectionItem[], titles?: Set<string>): Tally {
  const total = items.length
  if (!c || !total) return { done: 0, total, share: 0 }
  let done = 0
  let sum = 0
  for (const i of items) {
    if (itemDone(catalog, c, i, titles)) done++
    sum += itemProgress(catalog, c, i, titles)
  }
  return { done, total, share: sum / total }
}

function Meter({ value }: { value: number }) {
  return (
    <span className="coll-meter" aria-hidden="true">
      <span style={{ width: `${Math.round(value * 100)}%` }} />
    </span>
  )
}

// ---- list -----------------------------------------------------------------------------------------

export function CollectionsPage() {
  const t = useT()
  const { catalog } = useCatalogState()
  const collections = useCollections()
  const [character, characters, pick] = useProgressCharacter()
  const [name, setName] = useState('')
  const [link, setLink] = useState('')
  const navigate = useNavigate()
  const titles = useMemo(() => (catalog && character ? ownedTitles(catalog, character) : undefined), [catalog, character])

  const create = () => {
    const c = newCollection(name.trim() || t('coll.untitled'), t('coll.firstSection'))
    navigate(`/collections/${c.id}`)
  }
  const openLink = () => {
    const hash = link.split('#')[1]
    if (hash) navigate(`/collections/shared#${hash}`)
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>{t('coll.title')}</h1>
          <p>{t('coll.sub')}</p>
        </div>
        <CharacterPick character={character} characters={characters} onPick={pick} />
      </div>

      <section className="card card-pad coll-create">
        <input
          className="input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && create()}
          placeholder={t('coll.namePlaceholder')}
          aria-label={t('coll.name')}
        />
        <button className="btn btn-primary" onClick={create}>
          {t('coll.create')}
        </button>
      </section>

      {collections.length === 0 ? (
        <p className="muted coll-empty">{t('coll.empty')}</p>
      ) : (
        <div className="coll-grid">
          {[...collections]
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
            .map((c) => {
              const items = c.sections.flatMap((s) => s.items)
              const tl = catalog ? tally(catalog, character, items, titles) : null
              return (
                <Link key={c.id} to={`/collections/${c.id}`} className="card card-pad coll-card">
                  <b>{c.name}</b>
                  {c.description && <span className="muted small coll-desc">{c.description}</span>}
                  <span className="muted small">{t('coll.counts', { items: items.length, sections: c.sections.length })}</span>
                  {tl && character && tl.total > 0 && (
                    <span className="coll-card-progress">
                      <Meter value={tl.share} />
                      <span className="small">{t('coll.done', { done: tl.done, total: tl.total })}</span>
                    </span>
                  )}
                </Link>
              )
            })}
        </div>
      )}

      <section className="card card-pad coll-import">
        <h2 className="section-title">{t('coll.fromLink')}</h2>
        <div className="coll-create">
          <input className="input" value={link} onChange={(e) => setLink(e.target.value)} placeholder={t('coll.linkPlaceholder')} aria-label={t('coll.fromLink')} />
          <button className="btn" onClick={openLink} disabled={!link.includes('#')}>
            {t('coll.open')}
          </button>
        </div>
      </section>
    </div>
  )
}

// ---- one collection -------------------------------------------------------------------------------

export function CollectionPage() {
  const { id } = useParams()
  const collection = useCollection(id)
  const { catalog } = useCatalogState()
  const t = useT()
  if (!collection) return <Navigate to="/collections" replace />
  if (!catalog) return <p className="muted">{t('common.loading')}</p>
  return <CollectionView catalog={catalog} collection={collection} onChange={saveCollection} />
}

export function SharedCollectionPage() {
  const { hash } = useLocation()
  const { catalog } = useCatalogState()
  const navigate = useNavigate()
  const t = useT()
  const shared = useMemo(() => decodeCollection(hash), [hash])
  if (!shared) {
    return (
      <div className="card card-pad">
        <p>{t('coll.badLink')}</p>
        <Link to="/collections">{t('coll.title')}</Link>
      </div>
    )
  }
  if (!catalog) return <p className="muted">{t('common.loading')}</p>
  return (
    <CollectionView
      catalog={catalog}
      collection={{ ...shared, id: '', updatedAt: '' }}
      banner={
        <div className="banner coll-banner">
          <span>{t('coll.sharedBanner')}</span>
          <button className="btn btn-primary" onClick={() => navigate(`/collections/${saveCopy(shared).id}`)}>
            {t('coll.saveCopy')}
          </button>
        </div>
      }
    />
  )
}

function CollectionView({
  catalog,
  collection,
  onChange,
  banner,
}: {
  catalog: Catalog
  collection: Collection
  /** Absent: read-only (a shared link). */
  onChange?: (c: Collection) => void
  banner?: React.ReactNode
}) {
  const t = useT()
  const toast = useToast()
  const navigate = useNavigate()
  const [character, characters, pick] = useProgressCharacter()
  const titles = useMemo(() => (character ? ownedTitles(catalog, character) : undefined), [catalog, character])
  const [adding, setAdding] = useState<string | null>(null)
  const all = collection.sections.flatMap((s) => s.items)
  const overall = tally(catalog, character, all, titles)
  const edit = onChange
  const update = (patch: Partial<Collection>) => edit?.({ ...collection, ...patch })
  const setSections = (sections: Collection['sections']) => update({ sections })

  const share = async () => {
    const url = collectionLink(collection)
    try {
      await navigator.clipboard.writeText(url)
      toast(t('coll.linkCopied'))
    } catch {
      window.prompt(t('coll.copyThis'), url)
    }
  }

  return (
    <div>
      <p className="small muted">
        <Link to="/collections">← {t('coll.title')}</Link>
      </p>
      {banner}
      <header className="coll-head">
        <div className="grow">
          {edit ? (
            <input className="input coll-name" value={collection.name} onChange={(e) => update({ name: e.target.value })} aria-label={t('coll.name')} />
          ) : (
            <h1>{collection.name}</h1>
          )}
          {edit ? (
            <textarea
              className="input coll-description"
              value={collection.description ?? ''}
              onChange={(e) => update({ description: e.target.value || undefined })}
              placeholder={t('coll.descriptionPlaceholder')}
              rows={2}
              aria-label={t('coll.description')}
            />
          ) : (
            collection.description && <p className="muted">{collection.description}</p>
          )}
        </div>
        <div className="coll-head-side">
          <CharacterPick character={character} characters={characters} onPick={pick} />
          {character && overall.total > 0 && (
            <span className="coll-card-progress">
              <Meter value={overall.share} />
              <span className="small">{t('coll.done', { done: overall.done, total: overall.total })}</span>
            </span>
          )}
          {edit && (
            <span className="coll-head-actions">
              <button className="btn" onClick={() => void share()} disabled={!all.length}>
                {t('coll.share')}
              </button>
              <button
                className="btn"
                onClick={() => {
                  if (window.confirm(t('coll.deleteConfirm', { name: collection.name }))) {
                    deleteCollection(collection.id)
                    navigate('/collections')
                  }
                }}
              >
                {t('coll.delete')}
              </button>
            </span>
          )}
        </div>
      </header>

      {collection.sections.map((section, si) => {
        const tl = tally(catalog, character, section.items, titles)
        const setSection = (patch: Partial<typeof section>) => setSections(collection.sections.map((s, i) => (i === si ? { ...s, ...patch } : s)))
        const move = (d: number) => {
          const next = [...collection.sections]
          ;[next[si], next[si + d]] = [next[si + d]!, next[si]!]
          setSections(next)
        }
        return (
          <section key={section.id} className="card coll-section">
            <div className="coll-section-head">
              {edit ? (
                <input className="input" value={section.name} onChange={(e) => setSection({ name: e.target.value })} aria-label={t('coll.sectionName')} placeholder={t('coll.sectionName')} />
              ) : (
                <h2 className="section-title">{section.name || t('coll.untitledSection')}</h2>
              )}
              {character && tl.total > 0 && <span className="muted small">{t('coll.done', { done: tl.done, total: tl.total })}</span>}
              {edit && (
                <span className="coll-section-actions">
                  <button className="btn" onClick={() => move(-1)} disabled={si === 0} aria-label={t('coll.moveUp')}>
                    ↑
                  </button>
                  <button className="btn" onClick={() => move(1)} disabled={si === collection.sections.length - 1} aria-label={t('coll.moveDown')}>
                    ↓
                  </button>
                  <button
                    className="btn"
                    onClick={() => (!section.items.length || window.confirm(t('coll.deleteSectionConfirm'))) && setSections(collection.sections.filter((_, i) => i !== si))}
                    aria-label={t('coll.deleteSection')}
                  >
                    ✕
                  </button>
                </span>
              )}
            </div>
            {section.items.length === 0 && <p className="muted small coll-section-empty">{t('coll.sectionEmpty')}</p>}
            <ul className="coll-items">
              {section.items.map((item) => (
                <ItemRow
                  key={`${item.kind}:${item.key}`}
                  catalog={catalog}
                  item={item}
                  character={character}
                  titles={titles}
                  onRemove={edit ? () => setSection({ items: section.items.filter((i) => i !== item) }) : undefined}
                />
              ))}
            </ul>
            {edit &&
              (adding === section.id ? (
                <ItemSearch
                  catalog={catalog}
                  taken={new Set(section.items.map((i) => `${i.kind}:${i.key}`))}
                  onAdd={(item) => setSection({ items: [...section.items, item] })}
                  onDone={() => setAdding(null)}
                />
              ) : (
                <button className="btn coll-add" onClick={() => setAdding(section.id)}>
                  {t('coll.addItems')}
                </button>
              ))}
          </section>
        )
      })}
      {edit && (
        <button className="btn" onClick={() => setSections([...collection.sections, newSection('')])}>
          {t('coll.addSection')}
        </button>
      )}
    </div>
  )
}

function ItemRow({
  catalog,
  item,
  character,
  titles,
  onRemove,
}: {
  catalog: Catalog
  item: CollectionItem
  character?: Character
  titles?: Set<string>
  onRemove?: () => void
}) {
  const t = useT()
  const name = itemName(catalog, item)
  const entry = item.kind === 'title' ? catalog.titleIndex.get(item.key) : catalog.index[item.kind].get(item.key)
  const done = character ? itemDone(catalog, character, item, titles) : false
  let state = ''
  if (character && !done && item.kind !== 'title' && isCreatureMetric(item.kind) && character[item.kind].includes(item.key)) {
    const step = stepOf(character, item.kind, item.key)
    if (step != null) state = STEP_LABEL[item.kind][step] ?? ''
  }
  return (
    <li className={`coll-item${done ? ' done' : ''}`}>
      <span className="coll-item-art">{entry ? <EntryArt metric={item.kind} entry={entry as never} /> : null}</span>
      <span className="grow">
        <span className="coll-item-name">{name ?? item.key}</span>
        <span className="muted small">
          {kindLabel(item.kind, t)}
          {state ? ` · ${state}` : ''}
          {!name ? ` · ${t('coll.notInCatalog')}` : ''}
        </span>
      </span>
      {character && <span className={`coll-check${done ? ' on' : ''}`} aria-label={done ? t('coll.isDone') : t('coll.notDone')}>{done ? '✓' : ''}</span>}
      {onRemove && (
        <button className="btn coll-remove" onClick={onRemove} aria-label={t('coll.remove', { name: name ?? item.key })}>
          ✕
        </button>
      )}
    </li>
  )
}

function kindLabel(kind: CollectionKind, t: ReturnType<typeof useT>): string {
  return kind === 'title' ? t('coll.kindTitle') : METRIC_LABEL[kind]
}

/** Search across everything the catalog has; a click adds the item. */
function ItemSearch({ catalog, taken, onAdd, onDone }: { catalog: Catalog; taken: Set<string>; onAdd: (i: CollectionItem) => void; onDone: () => void }) {
  const t = useT()
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState<CollectionKind | ''>('')
  const results = useMemo(() => {
    const q = normalizeLookup(query.trim())
    if (q.length < 2) return []
    const out: (CollectionItem & { name: string })[] = []
    for (const k of kind ? [kind] : COLLECTION_KINDS) {
      const list = (k === 'title' ? catalog.title : catalog[k]) as { key: string; name: string }[]
      for (const e of list) if (normalizeLookup(e.name).includes(q)) out.push({ kind: k, key: e.key, name: e.name })
    }
    return out.sort((a, b) => Number(normalizeLookup(b.name).startsWith(q)) - Number(normalizeLookup(a.name).startsWith(q)) || a.name.localeCompare(b.name)).slice(0, 30)
  }, [catalog, query, kind])
  return (
    <div className="coll-search">
      <div className="coll-create">
        <input className="input" autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('coll.searchPlaceholder')} aria-label={t('coll.searchPlaceholder')} />
        <select className="input" value={kind} onChange={(e) => setKind(e.target.value as CollectionKind | '')} aria-label={t('coll.kind')}>
          <option value="">{t('coll.anyKind')}</option>
          {COLLECTION_KINDS.map((k) => (
            <option key={k} value={k}>
              {kindLabel(k, t)}
            </option>
          ))}
        </select>
        <button className="btn" onClick={onDone}>
          {t('coll.doneAdding')}
        </button>
      </div>
      {results.length > 0 && (
        <ul className="coll-results">
          {results.map((r) => {
            const id = `${r.kind}:${r.key}`
            const has = taken.has(id)
            return (
              <li key={id}>
                <button className="linkish" disabled={has} onClick={() => onAdd({ kind: r.kind, key: r.key })}>
                  {has ? '✓ ' : '+ '}
                  {r.name}
                </button>
                <span className="muted small"> · {kindLabel(r.kind, t)}</span>
              </li>
            )
          })}
        </ul>
      )}
      {query.trim().length >= 2 && !results.length && <p className="muted small">{t('coll.noResults')}</p>}
    </div>
  )
}
