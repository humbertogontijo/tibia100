import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Avatar, characterMeta } from '../components/CharacterBits'
import { IconAlert, IconChevronDown, IconPaste, IconPlus, IconSearch, IconExport, IconSwap } from '../components/icons'
import { EntryDetailsProvider } from '../components/OpenEntry'
import { ImportCharacterDialog, ExportCharacterDialog } from '../components/CharacterTransfer'
import { Menu } from '../components/ui'
import { Slot } from '../components/Slot'
import { type Catalog } from '../data/catalog'
import { useCatalogState } from '../data/CatalogProvider'
import { useActiveCharacter, useCharacters, type Character } from '../data/characters'
import { auctionRef, formatRef, localRef, parseRef, searchBazaar, useLookedUp, type CompareRef, type LookedUp } from '../data/lookedUp'
import { characterFromBazaar, normalizeName, type BazaarMatch } from '../data/lookup'
import { completionOf, formatCompletion } from '../lib/completion'
import { useCountResets, useScoreParts } from '../data/prefs'
import { PageSkeleton } from './Character'
import { fmtDate, useT } from '../i18n'

/** The lists the comparison can show: a catalog metric, the character titles, or the bestiary's
 * Echo Wardens and Animus Masteries. */
import { CompareCompletion, Diff, entryMetric, type ListKind } from '../components/CompareDiff'
import { VariantGuessNote } from '../components/VariantPicker'
import { guessedNames } from '../lib/variants'

type Slot = 'a' | 'b'

export function ComparePage() {
  const characters = useCharacters()
  const { catalog } = useCatalogState()
  const [params, setParams] = useSearchParams()
  const [metric, setMetric] = useState<ListKind>('achievement')
  const [mobileCol, setMobileCol] = useState<'a' | 'both' | 'b'>('a')
  const t = useT()

  // Your own characters first, then shared ones; a missing or deleted id falls back to the next free one.
  const ordered = useMemo(
    () => [...characters].sort((x, y) => Number(x.source.kind === 'shared') - Number(y.source.kind === 'shared')),
    [characters],
  )
  // A slot is a ref (see data/lookedUp.ts); a missing or deleted local character falls back to the
  // next free saved one.
  const known = (raw: string | null) => {
    const ref = parseRef(raw)
    if (!ref || (ref.kind === 'local' && !characters.some((c) => c.id === ref.id))) return null
    return formatRef(ref)
  }
  // Slot A starts on the character selected in the account menu.
  const active = useActiveCharacter()
  const first = active ?? ordered[0]
  const idA = known(params.get('a')) ?? (first ? localRef(first.id) : '')
  const idB = known(params.get('b')) ?? (ordered.map((c) => localRef(c.id)).find((r) => r !== idA) ?? '')
  const refA = parseRef(idA)
  const refB = parseRef(idB)
  const lookA = useLookedUp(refA, catalog)
  const lookB = useLookedUp(refB, catalog)
  const resolve = (ref: CompareRef | null, look: LookedUp | null) =>
    ref?.kind === 'local'
      ? characters.find((c) => c.id === ref.id)
      : look?.state === 'found'
        ? look.character
        : undefined
  const a = resolve(refA, lookA)
  const b = resolve(refB, lookB)
  const setPair = (na: string, nb: string) => {
    const next = new URLSearchParams()
    if (na) next.set('a', na)
    if (nb) next.set('b', nb)
    setParams(next, { replace: true })
  }
  // Picking the character that is already on the other side swaps the two.
  const pick = (slot: Slot, id: string) => {
    if (slot === 'a') setPair(id, id === idB ? idA : idB)
    else setPair(id === idA ? idB : idA, id)
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>{t('nav.compare')}</h1>
          <p>{a && b ? t('cmp.sub') : t('cmp.intro')}</p>
        </div>
      </div>

      <div className="vs">
        <CompareSlot
          slot="a"
          character={a}
          lookedUp={lookA}
          slotRef={idA}
          otherId={idB}
          characters={characters}
          onPick={(id) => pick('a', id)}
        />
        <button
          type="button"
          className="btn btn-icon vs-swap"
          aria-label={t('cmp.swap')}
          title={t('cmp.swap')}
          disabled={!a || !b}
          onClick={() => setPair(idB, idA)}
        >
          <IconSwap />
        </button>
        <CompareSlot
          slot="b"
          character={b}
          lookedUp={lookB}
          slotRef={idB}
          otherId={idA}
          characters={characters}
          onPick={(id) => pick('b', id)}
        />
      </div>

      {(lookA?.state === 'loading' && !a) || (lookB?.state === 'loading' && !b) ? (
        <PageSkeleton />
      ) : lookA?.state === 'missing' || lookB?.state === 'missing' ? (
        <div className="card empty">
          <h3>{t('cmp.needTwo')}</h3>
          <p>{t('cmp.auctionMissing', { name: (lookA?.state === 'missing' ? lookA : lookB)!.name })}</p>
        </div>
      ) : !a || !b ? (
        <div className="card empty">
          <h3>{t('cmp.needTwo')}</h3>
          <p>{t('cmp.needTwoText')}</p>
        </div>
      ) : a.id === b.id ? (
        <div className="banner">{t('cmp.different')}</div>
      ) : !catalog ? (
        <PageSkeleton />
      ) : (
        <>
          <CompareCompletion catalog={catalog} a={a} b={b} list={metric} onPick={setMetric} />
          {entryMetric(metric) === 'bestiary' && (
            <VariantGuessNote names={[...new Set([...guessedNames(catalog, a), ...guessedNames(catalog, b)])]} />
          )}

          <EntryDetailsProvider catalog={catalog} compare={[a, b]}>
            <Diff
              catalog={catalog}
              metric={metric}
              a={a}
              b={b}
              mobileCol={mobileCol}
              setMobileCol={setMobileCol}
            />
          </EntryDetailsProvider>
        </>
      )}
    </div>
  )
}

/**
 * One side of the comparison: the chosen character (or an empty slot) opening a menu with your
 * characters and the ones shared with you. Typing a name filters those and finds its Char Bazaar sale, which can be picked
 * as is (`auction:<id>`, compared without saving it). Adding or pasting from here puts the new character in this slot. Once a character is chosen,
 * it can be shared from here too.
 */
function CompareSlot({
  slot,
  character,
  lookedUp,
  slotRef,
  otherId,
  characters,
  onPick,
}: {
  slot: Slot
  character: Character | undefined
  /** Set when this slot holds a looked-up (unsaved) character, whatever state the lookup is in. */
  lookedUp: LookedUp | null
  /** What this slot and the other one hold, as refs (`local:…`, `auction:…`). */
  slotRef: string
  otherId: string
  characters: Character[]
  onPick: (id: string) => void
}) {
  const { catalog } = useCatalogState()
  const [parts] = useScoreParts()
  const [resets] = useCountResets()
  const [pasting, setPasting] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [query, setQuery] = useState('')
  const t = useT()

  const found = useBazaarSearch(catalog, query)

  const scored = useMemo(
    () => characters.map((c) => {
      const r = catalog ? completionOf(catalog, c, parts, resets) : null
      return { c, ratio: r?.ratio ?? null, exact: r?.exact ?? null }
    }),
    [catalog, characters, parts, resets],
  )
  // Typing filters the lists below; the Char Bazaar result, if any, goes on top.
  const q = normalizeName(query)
  const hit = (name: string) => !q || normalizeName(name).includes(q)
  const shown = scored.filter((x) => hit(x.c.name))
  const mine = shown.filter((x) => x.c.source.kind !== 'shared').sort((x, y) => (y.exact ?? 0) - (x.exact ?? 0))
  const friends = shown.filter((x) => x.c.source.kind === 'shared')
  const close = () => {
    setQuery('')
    // The search field's clicks don't close the menu, so click outside it.
    ;(document.activeElement as HTMLElement | null)?.blur()
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
  }
  const pickAuction = (m: BazaarMatch) => {
    onPick(auctionRef(m.auctionId))
    close()
  }
  const match = lookedUp?.state === 'found' ? lookedUp.match : null
  const ratio = character && catalog ? completionOf(catalog, character, parts, resets).ratio : null

  const addLink = (name?: string) => {
    const q = new URLSearchParams()
    if (name) q.set('name', name)
    q.set('cmp', slot)
    if (otherId) q.set('other', otherId)
    return `/add?${q}`
  }
  const item = ({ c, ratio }: { c: Character; ratio: number | null }) => (
    <button
      key={c.id}
      type="button"
      role="menuitem"
      className={`switcher-item${localRef(c.id) === slotRef ? ' active' : ''}`}
      aria-current={localRef(c.id) === slotRef || undefined}
      onClick={() => onPick(localRef(c.id))}
    >
      <Avatar catalog={catalog} character={c} />
      <span className="grow min-0">
        <span className="switcher-name">{c.name}</span>
        <span className="muted small switcher-meta">
          {localRef(c.id) === otherId ? t('cmp.otherSide') : characterMeta(c).join(' · ') || t('acct.noDetails')}
        </span>
      </span>
      {ratio != null && <b className="small">{formatCompletion(ratio)}</b>}
    </button>
  )

  return (
    <div className={`cmp-slot cmp-${slot}`}>
      <span className="field-label">{slot === 'a' ? t('cmp.charA') : t('cmp.charB')}</span>
      <div className="cmp-slot-row">
        <Menu
          trigger={(toggle) => (
            <button
              type="button"
              className={`cmp-slot-btn${character ? '' : ' is-empty'}`}
              aria-haspopup="menu"
              title={
                match
                  ? t('cmp.fromBazaar', {
                      date: fmtDate(`${match.auctionDate}T12:00:00Z`, { year: 'numeric', month: 'short', day: 'numeric' }),
                    })
                  : undefined
              }
              onClick={toggle}
            >
              {character ? (
                <>
                  <Avatar catalog={catalog} character={character} />
                  <span className="grow min-0">
                    <span className="switcher-name">{character.name}</span>
                    <span className="muted small switcher-meta">
                      {(match
                        ? [t('cmp.notSaved'), ...characterMeta(character)]
                        : [...characterMeta(character), character.source.kind === 'shared' ? t('cmp.shared') : null]
                      )
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                  {ratio != null && <b className="cmp-slot-pct">{formatCompletion(ratio)}</b>}
                </>
              ) : lookedUp && lookedUp.state !== 'found' ? (
                <>
                  <span className="avatar">{lookedUp.state === 'loading' ? <IconSearch /> : <IconAlert />}</span>
                  <span className="grow min-0">
                    <span className="switcher-name">{lookedUp.name}</span>
                    <span className="muted small switcher-meta">
                      {lookedUp.state === 'loading'
                        ? t('cmp.looking')
                        : lookedUp.state === 'missing'
                          ? t('cmp.notFound')
                          : t('cmp.lookupFailed')}
                    </span>
                  </span>
                </>
              ) : (
                <>
                  <span className="avatar">
                    <IconPlus />
                  </span>
                  <span className="grow">{t('cmp.choose')}</span>
                </>
              )}
              <IconChevronDown />
            </button>
          )}
        >
          <form
            className="cmp-search"
            role="search"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              // Enter takes the only Char Bazaar match, or the only saved character left.
              e.preventDefault()
              if (found?.state === 'found') return pickAuction(found.match)
              const only = [...mine, ...friends]
              if (q && only.length === 1) {
                onPick(localRef(only[0]!.c.id))
                close()
              }
            }}
          >
            <label className="sr-only" htmlFor={`cmp-search-${slot}`}>
              {t('cmp.lookup')}
            </label>
            <input
              id={`cmp-search-${slot}`}
              className="input"
              placeholder={t('cmp.lookup')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoComplete="off"
              autoFocus
            />
            <p className="muted small">{t('cmp.lookupHint')}</p>
          </form>
          {found && (
            <div className="switcher-pop">
              <div className="switcher-group">{t('cmp.onBazaar')}</div>
              {found.state === 'found' ? (
                <BazaarResult
                  match={found.match}
                  active={auctionRef(found.match.auctionId) === slotRef}
                  other={auctionRef(found.match.auctionId) === otherId}
                  onPick={() => pickAuction(found.match)}
                />
              ) : (
                <p className="muted small cmp-search-note" role="status">
                  {found.state === 'loading'
                    ? t('cmp.looking')
                    : found.state === 'missing'
                      ? t('cmp.notFoundName', { name: query.trim() })
                      : t('cmp.lookupFailed')}
                </p>
              )}
            </div>
          )}
          <div className="menu-sep" />
          {(mine.length > 0 || friends.length > 0) && (
            <>
              <div className="switcher-pop">
                {mine.length > 0 && <div className="switcher-group">{t('cmp.yours')}</div>}
                {mine.map(item)}
                {friends.length > 0 && <div className="switcher-group">{t('acct.sharedWithYou')}</div>}
                {friends.map(item)}
              </div>
              <div className="menu-sep" />
            </>
          )}
          {match ? (
            <Link
              to={`${addLink(match.name)}&auction=${match.auctionId}`}
              role="menuitem"
              className="menu-link"
            >
              <IconPlus /> {t('cmp.save', { name: match.name })}
            </Link>
          ) : (
            <Link to={addLink()} role="menuitem" className="menu-link">
              <IconPlus /> {t('acct.addCharacter')}
            </Link>
          )}
          <button type="button" role="menuitem" onClick={() => setPasting(true)}>
            <IconPaste /> {t('acct.pasteShared')}
          </button>
        </Menu>
        {character && (
          <button
            type="button"
            className="btn btn-icon"
            aria-label={t('share.exportName', { name: character.name })}
            title={t('share.exportName', { name: character.name })}
            onClick={() => setExporting(true)}
          >
            <IconExport />
          </button>
        )}
      </div>
      <ImportCharacterDialog
        open={pasting}
        onClose={() => setPasting(false)}
        onAdded={(c) => onPick(localRef(c.id))}
        onAuction={(id) => onPick(auctionRef(id))}
      />
      {character && <ExportCharacterDialog
          open={exporting}
          onClose={() => setExporting(false)}
          character={character}
          auctionId={match?.auctionId}
        />}
    </div>
  )
}

/** Both scores and the counted parts, side by side. */
type BazaarSearch =
  | { state: 'loading' }
  | { state: 'found'; match: BazaarMatch }
  | { state: 'missing' }
  | { state: 'error' }

/**
 * The Char Bazaar sale of the typed name (the archive is keyed by exact name), looked up once typing
 * pauses. Null until there is something to look up.
 */
function useBazaarSearch(catalog: Catalog | null, query: string): BazaarSearch | null {
  const key = normalizeName(query)
  const [result, setResult] = useState<{ key: string; value: BazaarSearch } | null>(null)
  useEffect(() => {
    if (!catalog || key.length < 2) return
    let live = true
    const timer = setTimeout(() => {
      searchBazaar(catalog, key).then(
        (match) =>
          live &&
          setResult({ key, value: match && match.auctionId > 0 ? { state: 'found', match } : { state: 'missing' } }),
        () => live && setResult({ key, value: { state: 'error' } }),
      )
    }, 300)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [catalog, key])
  if (!catalog || key.length < 2) return null
  return result?.key === key ? result.value : { state: 'loading' }
}

function BazaarResult({
  match,
  active,
  other,
  onPick,
}: {
  match: BazaarMatch
  active: boolean
  other: boolean
  onPick: () => void
}) {
  const { catalog } = useCatalogState()
  const t = useT()
  const character = useMemo(() => characterFromBazaar(match), [match])
  return (
    <button
      type="button"
      role="menuitem"
      className={`switcher-item${active ? ' active' : ''}`}
      aria-current={active || undefined}
      onClick={onPick}
    >
      <Avatar catalog={catalog} character={character} />
      <span className="grow min-0">
        <span className="switcher-name">{match.name}</span>
        <span className="muted small switcher-meta">
          {other
            ? t('cmp.otherSide')
            : [
                ...characterMeta(character),
                t('cmp.soldOn', {
                  date: fmtDate(`${match.auctionDate}T12:00:00Z`, { year: 'numeric', month: 'short', day: 'numeric' }),
                }),
              ].join(' · ')}
        </span>
      </span>
    </button>
  )
}
