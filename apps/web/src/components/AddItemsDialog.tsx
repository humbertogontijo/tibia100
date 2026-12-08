import { useId, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react'
import { holderPct, METRIC_LABEL, METRIC_SINGULAR, normalizeLookup, type AnyEntry, type Catalog, type Metric } from '../data/catalog'
import type { Character } from '../data/characters'
import { isTibiaAchievementPageText, parseNameList } from '../lib/importers'
import { formatPct, tierOf } from '../lib/rarity'
import { IconAlert, IconSearch, IconX } from './icons'
import { Dialog } from './ui'
import { EntryArt, Slot } from './Slot'
import { useT } from '../i18n'
import { UnlockPreview } from './ImportSections'

const PICK_LIMIT = 8

type Pick = { key: string; name: string; pct: number | null }

/**
 * Pick several entries by name: type to get suggestions (arrow keys + Enter, or click), picked
 * ones become chips. Pasting a list of names (one per line or comma-separated) picks every match.
 */
export function AddItemsDialog({
  open,
  onClose,
  catalog,
  metric,
  owned,
  onAdd,
  onTibiaPage,
  character,
}: {
  open: boolean
  onClose: () => void
  catalog: Catalog
  metric: Metric
  owned: ReadonlySet<string>
  onAdd: (keys: string[]) => void
  /** Open the Tibia.com achievements import instead (offered when that page is pasted here). */
  onTibiaPage?: () => void
  /** The character being edited: achievements show the outfits/mounts they would add. */
  character?: Character
}) {
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<Pick[]>([])
  const [active, setActive] = useState(0)
  const [unmatched, setUnmatched] = useState<string[]>([])
  const [tibiaPage, setTibiaPage] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const listId = useId()
  const label = METRIC_LABEL[metric].toLowerCase()
  const t = useT()

  const index = useMemo(
    () =>
      (catalog[metric] as AnyEntry[]).map((entry) => ({
        entry,
        norm: normalizeLookup(entry.name),
        words: entry.name.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean),
        pct: holderPct(catalog, metric, entry),
      })),
    [catalog, metric],
  )
  const byKey = useMemo(() => new Map(index.map((x) => [x.entry.key, x])), [index])

  const suggestions = useMemo(() => {
    const q = normalizeLookup(query)
    if (!q) return []
    const lower = query.trim().toLowerCase()
    const scored: { x: (typeof index)[number]; score: number }[] = []
    for (const x of index) {
      let score: number
      if (x.norm === q) score = 0
      else if (x.norm.startsWith(q)) score = 1
      else if (x.words.some((w) => w.startsWith(lower))) score = 2
      else if (x.norm.includes(q)) score = 3
      else continue
      scored.push({ x, score })
    }
    scored.sort((a, b) => a.score - b.score || a.x.entry.name.length - b.x.entry.name.length)
    return scored.slice(0, PICK_LIMIT).map((s) => s.x)
  }, [index, query])

  const pickedKeys = new Set(picked.map((p) => p.key))

  function pick(key: string) {
    const x = byKey.get(key)
    if (!x || owned.has(key)) return
    setPicked((prev) => (prev.some((p) => p.key === key) ? prev : [...prev, { key, name: x.entry.name, pct: x.pct }]))
    setQuery('')
    setActive(0)
    inputRef.current?.focus()
  }

  function onPaste(e: ClipboardEvent<HTMLInputElement>) {
    const text = e.clipboardData.getData('text/plain')
    if (!/[\n,;]/.test(text)) return
    e.preventDefault()
    if (isTibiaAchievementPageText(text)) {
      setTibiaPage(true)
      return
    }
    setTibiaPage(false)
    const res = parseNameList(text, catalog, metric)
    const fresh = res.matches.filter((m) => !owned.has(m.key))
    setPicked((prev) => {
      const have = new Set(prev.map((p) => p.key))
      return [
        ...prev,
        ...fresh.filter((m) => !have.has(m.key)).map((m) => ({ key: m.key, name: m.name, pct: byKey.get(m.key)?.pct ?? null })),
      ]
    })
    setUnmatched(res.unmatched)
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown' && suggestions.length) {
      e.preventDefault()
      setActive((a) => (a + 1) % suggestions.length)
    } else if (e.key === 'ArrowUp' && suggestions.length) {
      e.preventDefault()
      setActive((a) => (a - 1 + suggestions.length) % suggestions.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const s = suggestions[active]
      if (s) pick(s.entry.key)
    } else if (e.key === 'Backspace' && !query && picked.length) {
      setPicked((prev) => prev.slice(0, -1))
    }
  }

  const close = () => {
    setQuery('')
    setPicked([])
    setUnmatched([])
    setTibiaPage(false)
    onClose()
  }

  return (
    <Dialog
      open={open}
      onClose={close}
      title={t('view.add', { what: label })}
      subtitle={t('imp.addSub')}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={close}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!picked.length}
            onClick={() => {
              onAdd(picked.map((p) => p.key))
              close()
            }}
          >
            {picked.length
              ? t('imp.addN', { n: picked.length, what: picked.length === 1 ? METRIC_SINGULAR[metric] : label })
              : t('imp.add')}
          </button>
        </>
      }
    >
      <div className="picker">
        <label className="search">
          <IconSearch />
          <input
            ref={inputRef}
            className="input"
            type="search"
            autoFocus
            role="combobox"
            aria-expanded={suggestions.length > 0}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={suggestions[active] ? `${listId}-${active}` : undefined}
            aria-label={t('cat.search', { what: label })}
            placeholder={t('imp.typeName', { what: METRIC_SINGULAR[metric] })}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setActive(0)
            }}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
          />
        </label>
        {tibiaPage && (
          <div className="banner banner-danger">
            <IconAlert />
            <span className="grow">
              {t('imp.thatsPage')} {onTibiaPage ? t('imp.importInstead') : ''}
            </span>
            {onTibiaPage && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  close()
                  onTibiaPage()
                }}
              >
                {t('view.import')}
              </button>
            )}
          </div>
        )}
        {query.trim() && (
          <ul className="picker-list" id={listId} role="listbox" aria-label={t('imp.suggestions')}>
            {suggestions.length === 0 ? (
              <li className="picker-empty muted small">{t('imp.noMatch', { what: label, query: query.trim() })}</li>
            ) : (
              suggestions.map((x, i) => {
                const mine = owned.has(x.entry.key)
                const chosen = pickedKeys.has(x.entry.key)
                return (
                  <li
                    key={x.entry.key}
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={i === active}
                    aria-disabled={mine || chosen}
                    className={`picker-opt${i === active ? ' active' : ''}${mine || chosen ? ' disabled' : ''}`}
                    onMouseEnter={() => setActive(i)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pick(x.entry.key)}
                  >
                    <Slot pct={x.pct}>
                      <EntryArt metric={metric} entry={x.entry} />
                    </Slot>
                    <span className="grow nm">{x.entry.name}</span>
                    {mine ? (
                      <span className="muted small">{t('imp.alreadyYoursCap')}</span>
                    ) : chosen ? (
                      <span className="muted small">{t('imp.picked')}</span>
                    ) : (
                      <>
                        <span className="muted small num">{x.pct == null ? '' : formatPct(x.pct)}</span>
                      </>
                    )}
                  </li>
                )
              })
            )}
          </ul>
        )}
        {picked.length > 0 && (
          <div>
            <div className="field-label" style={{ marginBottom: 6 }}>
              {t('imp.pickedN', { n: picked.length })}
            </div>
            <div className="match-list">
              {picked.map((p) => (
                <span key={p.key} className={`match chip tier-${tierOf(p.pct)}`}>
                  {p.name}
                  <button
                    type="button"
                    aria-label={t('imp.remove', { name: p.name })}
                    onClick={() => setPicked((prev) => prev.filter((x) => x.key !== p.key))}
                  >
                    <IconX />
                  </button>
                </span>
              ))}
            </div>
          </div>
        )}
        {metric === 'achievement' && character && picked.length > 0 && (
          <UnlockPreview
            catalog={catalog}
            character={character}
            achievements={[...character.achievement, ...picked.map((p) => p.key)]}
          />
        )}
        {unmatched.length > 0 && (
          <div>
            <div className="field-label" style={{ marginBottom: 6 }}>
              {t('imp.unmatched', { n: unmatched.length })}
            </div>
            <div className="match-list">
              {unmatched.map((u, i) => (
                <span key={`${u}-${i}`} className="match bad">
                  {u}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </Dialog>
  )
}
