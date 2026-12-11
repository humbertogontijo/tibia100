/**
 * Collections: `/collections` lists them, `/collections/:id` shows one with the selected character's
 * progress on every item and edits it in a draft (like a character's page). A collection's link
 * (`/s#…`, `pages/Share.tsx`) previews it and saves a copy.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Avatar } from '../components/CharacterBits'
import { buildRow, rowContext, type RowContext } from '../lib/entryRow'
import { EntryRow } from '../components/CategoryRow'
import { EntryDetailsProvider, useOpenEntry } from '../components/OpenEntry'
import { ListRow } from '../components/ListRow'
import { EntryArt, Slot } from '../components/Slot'
import { IconCheck, IconCollection, IconEdit, IconExport, IconMore, IconPlus, IconSearch, IconTrash, IconX } from '../components/icons'
import { Dialog, Menu, RarityCell, Segmented, useToast } from '../components/ui'
import {
  holderPct,
  METRIC_SINGULAR,
  normalizeLookup,
  titlePct,
  type AnyEntry,
  type Catalog,
  type Metric,
} from '../data/catalog'
import { useCatalogState } from '../data/CatalogProvider'
import { useActiveCharacter, type Character } from '../data/characters'
import {
  COLLECTION_KINDS,
  deleteCollection,
  itemDone,
  itemName,
  itemProgress,
  newCollection,
  newSection,
  sameCollection,
  saveCollection,
  saveCopy,
  useCollection,
  useCollections,
  type Collection,
  type CollectionItem,
  type CollectionKind,
  type CollectionSection,
} from '../data/collections'
import { ownedTitles, titleName } from '../lib/titles'
import { outfitFullPct } from '../lib/insights'
import { tierOf } from '../lib/rarity'
import { useT } from '../i18n'
import { ListBar } from '../components/ListControls'
import { useListView } from '../components/useListView'
import { PageSkeleton } from './Character'
import { collectionCodec, type SharedCollection } from '../share/kinds/collection'
import { fragmentOf } from '../share/link'
import { useShareLink } from '../share/useShareLink'

type T = ReturnType<typeof useT>

// ---- progress -------------------------------------------------------------------------------------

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
    <span className={`coll-meter${value >= 1 ? ' full' : ''}`} aria-hidden="true">
      <span style={{ width: `${Math.round(value * 100)}%` }} />
    </span>
  )
}

/** The overall share as a ring with the percentage inside. */
function Ring({ value, size = 64 }: { value: number; size?: number }) {
  const r = 15.5
  const len = 2 * Math.PI * r
  const pct = Math.floor(value * 100)
  return (
    <span className={`coll-ring${value >= 1 ? ' full' : ''}`} style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 36 36">
        <circle className="track" cx="18" cy="18" r={r} />
        <circle className="bar" cx="18" cy="18" r={r} strokeDasharray={`${len * value} ${len}`} />
      </svg>
      <b style={{ fontSize: Math.max(11, size * 0.24) }}>{value >= 1 ? <IconCheck /> : `${pct}%`}</b>
    </span>
  )
}

// ---- item rarity & art (cards, search) ------------------------------------------------------------

function entryOf(catalog: Catalog, item: CollectionItem): AnyEntry | null {
  if (item.kind === 'title') return (catalog.titleIndex.get(item.key) as AnyEntry | undefined) ?? null
  return (catalog.index[item.kind].get(item.key) as AnyEntry | undefined) ?? null
}

function itemPct(catalog: Catalog, item: CollectionItem, entry: AnyEntry): number | null {
  if (item.kind === 'title') return titlePct(catalog, entry as never)
  if (item.kind === 'outfit') return outfitFullPct(catalog, entry as never)
  return holderPct(catalog, item.kind, entry)
}

function kindLabel(kind: CollectionKind, t: T): string {
  return kind === 'title' ? t('coll.kindTitle') : METRIC_SINGULAR[kind]
}

// ---- list -----------------------------------------------------------------------------------------

export function CollectionsPage() {
  const t = useT()
  const { catalog } = useCatalogState()
  const collections = useCollections()
  const character = useActiveCharacter() ?? undefined
  const navigate = useNavigate()
  const [opening, setOpening] = useState(false)
  const byName = (a: Collection, b: Collection) => a.name.localeCompare(b.name)
  const list = useListView<Collection, 'recent' | 'name'>(collections, {
    scope: 'collections',
    sorts: {
      recent: { label: t('coll.sortRecent'), dir: 'desc', compare: (a, b) => a.updatedAt.localeCompare(b.updatedAt) },
      name: { label: t('filter.az'), dir: 'asc', compare: byName },
    },
    defaultSort: 'recent',
    primary: 2,
    tieBreak: byName,
    search: (c) => [c.name, c.description ?? ''],
  })

  if (!catalog) return <PageSkeleton />

  const shown = list.items

  const create = () => {
    const c = newCollection(t('coll.untitled'), t('coll.firstSection'))
    navigate(`/collections/${c.id}`, { state: { edit: true } })
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>{t('coll.title')}</h1>
          <p>{t('coll.sub')}</p>
        </div>
        <div className="row gap-8 wrap">
          <button type="button" className="btn" onClick={() => setOpening(true)}>
            {t('coll.fromLink')}
          </button>
          <button type="button" className="btn btn-primary" onClick={create}>
            <IconPlus /> {t('coll.new')}
          </button>
        </div>
      </div>

      {collections.length > 0 && (
        <ListBar
          list={list}
          search={{ label: t('coll.search', { n: collections.length }), placeholder: t('coll.search', { n: collections.length }) }}
          count={(n) => t('coll.countN', { n })}
        />
      )}

      {shown.length === 0 && list.active ? (
        <p className="muted">{t('filter.nothingMatches')}</p>
      ) : shown.length === 0 ? (
        <div className="card coll-empty">
          <span className="coll-empty-icon">
            <IconCollection />
          </span>
          <h3>{t('coll.emptyTitle')}</h3>
          <p className="muted">{t('coll.empty')}</p>
          <div className="row gap-8 wrap justify-center">
            <button type="button" className="btn btn-primary" onClick={create}>
              <IconPlus /> {t('coll.new')}
            </button>
            <button type="button" className="btn" onClick={() => setOpening(true)}>
              {t('coll.fromLink')}
            </button>
          </div>
        </div>
      ) : (
        <div className="coll-grid">
          {shown.map((c) => (
            <CollectionCard key={c.id} catalog={catalog} collection={c} character={character} />
          ))}
        </div>
      )}

      <OpenLinkDialog open={opening} onClose={() => setOpening(false)} />
    </div>
  )
}

function CollectionCard({ catalog, collection, character }: { catalog: Catalog; collection: Collection; character?: Character }) {
  const t = useT()
  const items = collection.sections.flatMap((s) => s.items)
  const titles = useMemo(() => (character ? ownedTitles(catalog, character) : undefined), [catalog, character])
  const tl = tally(catalog, character, items, titles)
  const preview = items.slice(0, 6)
  return (
    <Link to={`/collections/${collection.id}`} className="card coll-card">
      <div className="coll-card-art" aria-hidden="true">
        {preview.length ? (
          preview.map((i) => {
            const entry = entryOf(catalog, i)
            const done = character ? itemDone(catalog, character, i, titles) : false
            return (
              <Slot key={`${i.kind}:${i.key}`} tier={entry ? tierOf(itemPct(catalog, i, entry)) : undefined} size={64} className={done ? 'is-done' : undefined}>
                {entry ? <EntryArt metric={i.kind} entry={entry} sex={character?.sex} /> : null}
              </Slot>
            )
          })
        ) : (
          <span className="muted small">{t('coll.noItemsYet')}</span>
        )}
        {items.length > preview.length && <span className="coll-card-more">+{items.length - preview.length}</span>}
      </div>
      <div className="coll-card-body">
        <b className="coll-card-name">{collection.name}</b>
        {collection.description && <span className="muted small coll-desc">{collection.description}</span>}
        <span className="muted small">{t('coll.counts', { items: items.length, sections: collection.sections.length })}</span>
      </div>
      <div className="coll-card-foot">
        {character ? (
          <span className="coll-card-who">
            <Avatar catalog={catalog} character={character} />
            <span className="small">{character.name}</span>
          </span>
        ) : (
          <span className="muted small">{t('char.noneSelected')}</span>
        )}
        {character && tl.total > 0 && (
          <span className="coll-card-progress">
            <Meter value={tl.share} />
            <span className="small">{t('coll.done', { done: tl.done, total: tl.total })}</span>
          </span>
        )}
      </div>
    </Link>
  )
}

function OpenLinkDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT()
  const navigate = useNavigate()
  const [link, setLink] = useState('')
  const hash = link.trim() ? fragmentOf(link) : ''
  const go = () => hash && navigate(`/s#${hash}`)
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('coll.fromLink')}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn btn-primary" onClick={go} disabled={!hash}>
            {t('coll.open')}
          </button>
        </>
      }
    >
      <input
        className="input"
        autoFocus
        value={link}
        onChange={(e) => setLink(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && go()}
        placeholder={t('coll.linkPlaceholder')}
        aria-label={t('coll.fromLink')}
      />
    </Dialog>
  )
}

// ---- one collection -------------------------------------------------------------------------------

export function CollectionPage() {
  const { id } = useParams()
  const collection = useCollection(id)
  const { catalog } = useCatalogState()
  const character = useActiveCharacter() ?? undefined
  const location = useLocation()
  if (!collection) return <Navigate to="/collections" replace />
  if (!catalog) return <PageSkeleton />
  return (
    <CollectionView
      key={collection.id}
      catalog={catalog}
      collection={collection}
      character={character}
      onChange={saveCollection}
      startEditing={(location.state as { edit?: boolean } | null)?.edit === true}
    />
  )
}

/** A collection someone shared (`pages/Share.tsx`): view it, save a copy. */
export function SharedCollectionView({ shared }: { shared: SharedCollection }) {
  const { catalog } = useCatalogState()
  const character = useActiveCharacter() ?? undefined
  const navigate = useNavigate()
  const t = useT()
  if (!catalog) return <PageSkeleton />
  return (
    <CollectionView
      catalog={catalog}
      collection={{ ...shared, id: '', updatedAt: '' }}
      character={character}
      banner={
        <div className="banner banner-accent coll-banner">
          <IconCollection />
          <span className="grow">{t('coll.sharedBanner')}</span>
          <button type="button" className="btn btn-primary" onClick={() => navigate(`/collections/${saveCopy(shared).id}`)}>
            {t('coll.saveCopy')}
          </button>
        </div>
      }
    />
  )
}

type Show = 'all' | 'todo' | 'done'

function CollectionView({
  catalog,
  collection: saved,
  character,
  onChange,
  startEditing = false,
  banner,
}: {
  catalog: Catalog
  collection: Collection
  /** The selected character: the items show its progress. */
  character?: Character
  /** Absent: read-only (a shared link). */
  onChange?: (c: Collection) => void
  startEditing?: boolean
  banner?: ReactNode
}) {
  const t = useT()
  const toast = useToast()
  const navigate = useNavigate()
  // Edits go to a draft that only reaches the saved collection on Apply.
  const [draft, setDraft] = useState<Collection | null>(() => (startEditing && onChange ? saved : null))
  const editing = draft != null
  const collection = draft ?? saved
  const dirty = draft != null && !sameCollection(saved, draft)
  const [show, setShow] = useState<Show>('all')
  const [adding, setAdding] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const titles = useMemo(() => (character ? ownedTitles(catalog, character) : undefined), [catalog, character])
  const contexts = useMemo(() => {
    const out = new Map<Metric, RowContext>()
    return (m: Metric) => {
      let c = out.get(m)
      if (!c) out.set(m, (c = rowContext(m, character)))
      return c
    }
  }, [character])

  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const all = collection.sections.flatMap((s) => s.items)
  const overall = tally(catalog, character, all, titles)
  const update = (patch: Partial<Collection>) => setDraft((d) => d && { ...d, ...patch })
  const setSections = (sections: CollectionSection[]) => update({ sections })
  const isDone = (i: CollectionItem) => (character ? itemDone(catalog, character, i, titles) : false)
  const visibleItems = (items: CollectionItem[]) =>
    editing || !character || show === 'all' ? items : items.filter((i) => isDone(i) === (show === 'done'))

  function apply() {
    if (draft && dirty && onChange) {
      onChange(draft)
      toast(t('coll.saved'), { label: t('view.undo'), run: () => onChange(saved) })
    }
    setDraft(null)
    setAdding(null)
  }

  const shareEvents = useMemo(() => (saved.id ? [collectionCodec.toEvent(saved, Date.now())] : null), [saved])
  const link = useShareLink(shareEvents)
  const share = async () => {
    const url = link
    if (!url) return
    try {
      await navigator.clipboard.writeText(url)
      toast(t('coll.linkCopied'))
    } catch {
      window.prompt(t('coll.copyThis'), url)
    }
  }

  const shownSections = editing ? collection.sections : collection.sections.filter((s) => visibleItems(s.items).length > 0)

  return (
    <EntryDetailsProvider catalog={catalog} character={character}>
      <div>
        <p className="small muted coll-back">
          <Link to="/collections">← {t('coll.title')}</Link>
        </p>
        {banner}

        <header className={`card coll-hero${editing ? ' editing' : ''}`}>
          <div className="coll-hero-main">
            <span className="coll-hero-icon" aria-hidden="true">
              <IconCollection />
            </span>
            <div className="grow coll-hero-text">
              {editing ? (
                <>
                  <input
                    className="input coll-name"
                    value={collection.name}
                    onChange={(e) => update({ name: e.target.value })}
                    aria-label={t('coll.name')}
                    placeholder={t('coll.name')}
                  />
                  <textarea
                    className="input coll-description"
                    value={collection.description ?? ''}
                    onChange={(e) => update({ description: e.target.value || undefined })}
                    placeholder={t('coll.descriptionPlaceholder')}
                    rows={2}
                    aria-label={t('coll.description')}
                  />
                </>
              ) : (
                <>
                  <h1>{collection.name || t('coll.untitled')}</h1>
                  {collection.description && <p className="coll-hero-desc">{collection.description}</p>}
                </>
              )}
            </div>
            <div className="coll-hero-actions">
              {onChange &&
                (editing ? (
                  <span className="editing-tag">
                    <IconEdit /> {t('view.editing')}
                  </span>
                ) : (
                  <button type="button" className="btn" onClick={() => setDraft(saved)}>
                    <IconEdit /> {t('view.edit')}
                  </button>
                ))}
              {onChange && (
                <>
                  <button type="button" className="btn" onClick={() => void share()} disabled={!saved.sections.some((s) => s.items.length)} title={t('coll.share')} aria-label={t('coll.share')}>
                    <IconExport /> <span className="btn-label">{t('coll.share')}</span>
                  </button>
                  <Menu
                    trigger={(toggle) => (
                      <button type="button" className="btn btn-icon" aria-label={t('char.more')} onClick={toggle}>
                        <IconMore />
                      </button>
                    )}
                  >
                    <button type="button" role="menuitem" className="danger" onClick={() => setConfirmDelete(true)}>
                      <IconTrash /> {t('coll.delete')}
                    </button>
                  </Menu>
                </>
              )}
            </div>
          </div>
          {character && overall.total > 0 && (
            <div className="coll-hero-progress">
              <Ring value={overall.share} />
              <div className="grow">
                <b>{t('coll.done', { done: overall.done, total: overall.total })}</b>
                <span className="muted small">
                  {overall.done === overall.total ? t('coll.allDone', { name: character.name }) : t('coll.toGo', { n: overall.total - overall.done })}
                </span>
                <div className="coll-hero-sections">
                  {collection.sections
                    .filter((s) => s.items.length)
                    .map((s) => {
                      const st = tally(catalog, character, s.items, titles)
                      return (
                        <span key={s.id} className="coll-hero-section" title={s.name}>
                          <span className="small">{s.name || t('coll.untitledSection')}</span>
                          <Meter value={st.share} />
                        </span>
                      )
                    })}
                </div>
              </div>
            </div>
          )}
        </header>

        {!editing && character && all.length > 0 && (
          <div className="coll-toolbar">
            <Segmented
              label={t('filter.show')}
              value={show}
              onChange={setShow}
              options={[
                { value: 'all', label: t('filter.all') },
                { value: 'todo', label: t('coll.todoN', { n: overall.total - overall.done }) },
                { value: 'done', label: t('coll.doneN', { n: overall.done }) },
              ]}
            />
          </div>
        )}

        {!editing && all.length === 0 && (
          <div className="card coll-empty">
            <span className="coll-empty-icon">
              <IconCollection />
            </span>
            <h3>{t('coll.nothingYet')}</h3>
            {onChange && (
              <button type="button" className="btn btn-primary" onClick={() => setDraft(saved)}>
                <IconPlus /> {t('coll.addItems')}
              </button>
            )}
          </div>
        )}

        {!editing && all.length > 0 && shownSections.length === 0 && <p className="muted coll-none">{t('filter.nothingMatches')}</p>}

        {(all.length > 0 || editing) &&
          shownSections.map((section) => {
            const si = collection.sections.indexOf(section)
            const st = tally(catalog, character, section.items, titles)
            const items = visibleItems(section.items)
            const setSection = (patch: Partial<CollectionSection>) =>
              setSections(collection.sections.map((s, i) => (i === si ? { ...s, ...patch } : s)))
            const moveSection = (d: number) => {
              const next = [...collection.sections]
              ;[next[si], next[si + d]] = [next[si + d]!, next[si]!]
              setSections(next)
            }
            const moveItem = (from: number, d: number) => {
              const next = [...section.items]
              ;[next[from], next[from + d]] = [next[from + d]!, next[from]!]
              setSection({ items: next })
            }
            return (
              <section key={section.id} className="coll-section">
                <div className="coll-section-head">
                  {editing ? (
                    <input
                      className="input"
                      value={section.name}
                      onChange={(e) => setSection({ name: e.target.value })}
                      aria-label={t('coll.sectionName')}
                      placeholder={t('coll.sectionName')}
                    />
                  ) : (
                    <h2 className="section-title">{section.name || t('coll.untitledSection')}</h2>
                  )}
                  {character && st.total > 0 && (
                    <span className="coll-section-progress">
                      <Meter value={st.share} />
                      <span className="muted small">{t('coll.done', { done: st.done, total: st.total })}</span>
                    </span>
                  )}
                  {editing && (
                    <span className="coll-section-actions">
                      <button type="button" className="btn btn-sm" onClick={() => moveSection(-1)} disabled={si === 0} aria-label={t('coll.moveUp')} title={t('coll.moveUp')}>
                        ↑
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => moveSection(1)}
                        disabled={si === collection.sections.length - 1}
                        aria-label={t('coll.moveDown')}
                        title={t('coll.moveDown')}
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() =>
                          (!section.items.length || window.confirm(t('coll.deleteSectionConfirm'))) &&
                          setSections(collection.sections.filter((_, i) => i !== si))
                        }
                        aria-label={t('coll.deleteSection')}
                        title={t('coll.deleteSection')}
                      >
                        <IconTrash />
                      </button>
                    </span>
                  )}
                </div>
                {editing && section.items.length === 0 && <p className="muted small coll-section-empty">{t('coll.sectionEmpty')}</p>}
                {items.length > 0 && (
                  <div className="list" role="list">
                    {items.map((item) => {
                      const idx = section.items.indexOf(item)
                      return (
                        <div key={`${item.kind}:${item.key}`} className={`coll-row${editing ? ' editing' : ''}`}>
                          <ItemRow catalog={catalog} item={item} character={character} titles={titles} context={contexts} />
                          {editing && (
                            <span className="coll-row-actions">
                              <button type="button" className="btn btn-ghost btn-sm btn-icon" onClick={() => moveItem(idx, -1)} disabled={idx === 0} aria-label={t('coll.moveItemUp')}>
                                ↑
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm btn-icon"
                                onClick={() => moveItem(idx, 1)}
                                disabled={idx === section.items.length - 1}
                                aria-label={t('coll.moveItemDown')}
                              >
                                ↓
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm btn-icon coll-remove"
                                onClick={() => setSection({ items: section.items.filter((i) => i !== item) })}
                                aria-label={t('coll.remove', { name: itemName(catalog, item) ?? item.key })}
                              >
                                <IconX />
                              </button>
                            </span>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
                {editing &&
                  (adding === section.id ? (
                    <ItemSearch
                      catalog={catalog}
                      character={character}
                      taken={new Set(section.items.map((i) => `${i.kind}:${i.key}`))}
                      onAdd={(item) => setSection({ items: [...section.items, item] })}
                      onDone={() => setAdding(null)}
                    />
                  ) : (
                    <button type="button" className="btn coll-add" onClick={() => setAdding(section.id)}>
                      <IconPlus /> {t('coll.addItems')}
                    </button>
                  ))}
              </section>
            )
          })}

        {editing && (
          <button type="button" className="btn coll-add-section" onClick={() => setSections([...collection.sections, newSection('')])}>
            <IconPlus /> {t('coll.addSection')}
          </button>
        )}

        {editing && (
          <div className="edit-bar" role="region" aria-label={t('view.editing')}>
            <span className="grow">
              <b>{t('view.editing')}</b>
              <span className="muted"> · {dirty ? t('coll.unsaved') : t('view.noChanges')}</span>
            </span>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setDraft(null)
                setAdding(null)
              }}
            >
              {t('common.cancel')}
            </button>
            <button type="button" className="btn btn-primary" onClick={apply}>
              <IconCheck /> {t('view.apply')}
            </button>
          </div>
        )}

        <Dialog
          open={confirmDelete}
          onClose={() => setConfirmDelete(false)}
          title={t('coll.deleteConfirm', { name: saved.name })}
          footer={
            <>
              <button type="button" className="btn btn-ghost" onClick={() => setConfirmDelete(false)}>
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  deleteCollection(saved.id)
                  navigate('/collections')
                }}
              >
                <IconTrash /> {t('coll.delete')}
              </button>
            </>
          }
        >
          <p className="muted">{t('coll.deleteSub', { n: all.length })}</p>
        </Dialog>
      </div>
    </EntryDetailsProvider>
  )
}

/** One goal: the same row the character's lists show (steps, kills, addons, notes), read-only. */
function ItemRow({
  catalog,
  item,
  character,
  titles,
  context,
}: {
  catalog: Catalog
  item: CollectionItem
  character?: Character
  titles?: Set<string>
  context: (m: Metric) => RowContext
}) {
  const t = useT()
  const open = useOpenEntry()
  const entry = entryOf(catalog, item)
  if (!entry)
    return (
      <ListRow
        as="div"
        art={null}
        rated={false}
        name={item.key}
        meta={`${kindLabel(item.kind, t)} · ${t('coll.notInCatalog')}`}
      />
    )
  if (item.kind === 'title') {
    const on = titles?.has(item.key) ?? false
    const pct = itemPct(catalog, item, entry)
    const te = catalog.titleIndex.get(item.key)!
    return (
      <ListRow
        as="div"
        art={<EntryArt metric="title" entry={entry} />}
        pct={pct}
        owned={character ? on : undefined}
        name={titleName(te, { sex: character?.sex ?? 'male' })}
        tags={<span className="tag">{t('coll.kindTitle')}</span>}
        meta={te.description ?? te.notes ?? undefined}
        right={<RarityCell pct={pct} />}
      />
    )
  }
  const metric: Metric = item.kind
  const row = buildRow(catalog, metric, entry, context(metric))
  return (
    <EntryRow
      metric={metric}
      row={row}
      showOwned={Boolean(character)}
      editable={false}
      sex={character?.sex ?? 'male'}
      catalog={catalog}
      onOpen={open ? () => open({ metric, key: item.key }) : undefined}
    />
  )
}

/** Search across everything the catalog has; a click adds the item. */
function ItemSearch({
  catalog,
  character,
  taken,
  onAdd,
  onDone,
}: {
  catalog: Catalog
  character?: Character
  taken: Set<string>
  onAdd: (i: CollectionItem) => void
  onDone: () => void
}) {
  const t = useT()
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState<CollectionKind | ''>('')
  const titles = useMemo(() => (character ? ownedTitles(catalog, character) : undefined), [catalog, character])
  const results = useMemo(() => {
    const q = normalizeLookup(query.trim())
    if (q.length < 2) return []
    const out: (CollectionItem & { name: string; entry: AnyEntry })[] = []
    for (const k of kind ? [kind] : COLLECTION_KINDS) {
      const list = (k === 'title' ? catalog.title : catalog[k]) as unknown as AnyEntry[]
      for (const e of list) if (normalizeLookup(e.name).includes(q)) out.push({ kind: k, key: e.key, name: e.name, entry: e })
    }
    return out
      .sort(
        (a, b) =>
          Number(normalizeLookup(b.name).startsWith(q)) - Number(normalizeLookup(a.name).startsWith(q)) || a.name.localeCompare(b.name),
      )
      .slice(0, 40)
  }, [catalog, query, kind])
  return (
    <div className="coll-search">
      <div className="coll-search-bar">
        <span className="coll-search-input">
          <IconSearch />
          <input
            className="input"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && onDone()}
            placeholder={t('coll.searchPlaceholder')}
            aria-label={t('coll.searchPlaceholder')}
          />
        </span>
        <select className="select" value={kind} onChange={(e) => setKind(e.target.value as CollectionKind | '')} aria-label={t('coll.kind')}>
          <option value="">{t('coll.anyKind')}</option>
          {COLLECTION_KINDS.map((k) => (
            <option key={k} value={k}>
              {kindLabel(k, t)}
            </option>
          ))}
        </select>
        <button type="button" className="btn" onClick={onDone}>
          {t('coll.doneAdding')}
        </button>
      </div>
      {results.length > 0 && (
        <ul className="picker-list coll-results">
          {results.map((r) => {
            const id = `${r.kind}:${r.key}`
            const has = taken.has(id)
            const pct = itemPct(catalog, r, r.entry)
            const mine = character ? itemDone(catalog, character, r, titles) : false
            return (
              <li key={id}>
                <button type="button" className={`picker-opt${has ? ' disabled' : ''}`} disabled={has} onClick={() => onAdd({ kind: r.kind, key: r.key })}>
                  <Slot tier={tierOf(pct)} size={64}>
                    <EntryArt metric={r.kind} entry={r.entry} sex={character?.sex} />
                  </Slot>
                  <span className="nm grow">{r.name}</span>
                  <span className="muted small">{kindLabel(r.kind, t)}</span>
                  {mine && (
                    <span className="coll-has" title={t('cat.youHave')}>
                      <IconCheck />
                    </span>
                  )}
                  <span className="coll-add-mark">{has ? <IconCheck /> : <IconPlus />}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {query.trim().length >= 2 && !results.length && <p className="muted small">{t('coll.noResults')}</p>}
      {query.trim().length < 2 && <p className="muted small">{t('coll.searchHint')}</p>}
    </div>
  )
}
