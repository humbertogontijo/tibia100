import { useEffect, useMemo, useState } from 'react'
import type { CharacterData } from '@tibia100/tibia-observer'
import { Link, useSearchParams } from 'react-router-dom'
import { Avatar, characterMeta } from '../components/CharacterBits'
import { CompletionRadar } from '../components/Completion'
import { IconAlert, IconChevronDown, IconPaste, IconPlus, IconSearch, IconExport, IconSwap } from '../components/icons'
import { EntryDetailsProvider, openRowProps, useOpenEntry } from '../components/EntryDetails'
import { ImportCharacterDialog, ExportCharacterDialog } from '../components/CharacterTransfer'
import { Menu, RarityCell, Segmented } from '../components/ui'
import { EntryArt, Slot } from '../components/Slot'
import {
  holderPct,
  isCreatureMetric,
  STEP_MAX,
  METRIC_LABEL,
  type AnyEntry,
  type Catalog,
  type Metric,
  type OutfitEntry,
  type TitleEntry,
  type BestiaryEntry,
  titlePct,
  animusPct,
  echoPct,
} from '../data/catalog'
import { useCatalogState } from '../data/CatalogProvider'
import { useCharacters, type Character } from '../data/characters'
import { auctionRef, formatRef, localRef, parseRef, searchBazaar, useLookedUp, type CompareRef, type LookedUp } from '../data/lookedUp'
import { characterFromBazaar, normalizeName, type BazaarMatch } from '../data/lookup'
import { completionOf, formatCompletion, PART_LABEL, PARTS, type PartKey } from '../lib/completion'
import { hasEcho } from '../lib/progress'
import { ownedTitles } from '../lib/titles'
import { PART_METRIC } from '../components/PartTabs'
import { useCountResets, useScoreParts } from '../data/prefs'
import { byRarity, outfitComplete, outfitPct, ownedSet } from '../lib/insights'
import { tierOf } from '../lib/rarity'
import { useObserverStatus } from '../observer/ObserverPromo'
import { useObserverCharacters } from '../observer/useObserverCharacters'
import { PageSkeleton } from './Character'
import { fmt, fmtDate, useLang, useT } from '../i18n'

/** The lists the comparison can show: a catalog metric, the character titles, or the bestiary's
 * Echo Wardens and Animus Masteries. */
type ListKind = Metric | 'title' | 'echo' | 'animus'

/** Lists held or not, with nothing in between to show as in progress. */
const isBinaryList = (l: ListKind): l is 'title' | 'echo' | 'animus' => l === 'title' || l === 'echo' || l === 'animus'
/** The catalog list behind a list's entries (Echo Wardens and Animus Masteries are creatures). */
const entryMetric = (l: ListKind): Metric | 'title' => (l === 'echo' || l === 'animus' ? 'bestiary' : l)
/** A list's heading. */
const listLabel = (l: ListKind): string =>
  l === 'title' ? PART_LABEL.titles : l === 'echo' ? PART_LABEL.echo : l === 'animus' ? PART_LABEL.animus : METRIC_LABEL[l]

type Item = { entry: AnyEntry | TitleEntry; pct: number | null; addons?: number }

/** Where a character stands on an entry: finished, started (an outfit without every addon, a
 * creature short of its last step, an active quest), or nothing of it. */
type Progress = 'done' | 'started' | 'none'

/** What the comparison lists: who has each entry, who has it in progress, or what neither has. */
type View = 'have' | 'started' | 'nobody'

function progressOf(c: Character, metric: Metric, entry: AnyEntry): Progress {
  if (metric === 'outfit') {
    const addons = c.outfit[entry.key]
    if (addons == null) return 'none'
    return outfitComplete(entry as OutfitEntry, addons) ? 'done' : 'started'
  }
  if (isCreatureMetric(metric)) {
    if (!c[metric].includes(entry.key)) return (c.kills?.[metric]?.[entry.key] ?? 0) > 0 ? 'started' : 'none'
    return c.steps?.[metric]?.[entry.key] === STEP_MAX[metric] ? 'done' : 'started'
  }
  if (c[metric].includes(entry.key)) return 'done'
  return metric === 'quest' && (c.questActive ?? []).includes(entry.key) ? 'started' : 'none'
}

const COLUMN_LIMIT = 60
const COMPARE_SLOT = 52

type Slot = 'a' | 'b'

const sameName = (x: string, y: string) => x.trim().toLowerCase() === y.trim().toLowerCase()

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
  const idA = known(params.get('a')) ?? (ordered[0] ? localRef(ordered[0].id) : '')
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
  const onAccount = useObserverCharacters(useObserverStatus() === 'linked')
  const notAdded = useMemo(
    () =>
      onAccount.filter((o) => !characters.some((c) => sameName(c.name, o.name))).sort((x, y) => y.level - x.level),
    [onAccount, characters],
  )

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
          notAdded={notAdded}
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
          notAdded={notAdded}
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
 * characters, the ones shared with you and, with Observer linked, the ones on your Tibia account that
 * aren't added yet. Typing a name filters those and finds its Char Bazaar sale, which can be picked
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
  notAdded,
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
  /** Characters on the linked Tibia account that aren't saved here yet. */
  notAdded: CharacterData[]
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
  const account = notAdded.filter((o) => hit(o.name))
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
      <Avatar catalog={catalog} character={c} small />
      <span className="grow" style={{ minWidth: 0 }}>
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
                  <span className="grow" style={{ minWidth: 0 }}>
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
                  <span className="grow" style={{ minWidth: 0 }}>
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
              if (q && only.length === 1 && !account.length) {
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
          {(mine.length > 0 || friends.length > 0 || account.length > 0) && (
            <>
              <div className="switcher-pop">
                {mine.length > 0 && <div className="switcher-group">{t('cmp.yours')}</div>}
                {mine.map(item)}
                {friends.length > 0 && <div className="switcher-group">{t('acct.sharedWithYou')}</div>}
                {friends.map(item)}
                {account.length > 0 && <div className="switcher-group">{t('cmp.onAccount')}</div>}
                {account.map((o) => (
                  <Link key={o.characterId} to={addLink(o.name)} role="menuitem" className="menu-link switcher-item">
                    <span className="avatar avatar-sm">
                      <IconPlus />
                    </span>
                    <span className="grow" style={{ minWidth: 0 }}>
                      <span className="switcher-name">{o.name}</span>
                      <span className="muted small switcher-meta">
                        {t('plan.level', { level: o.level })} · {o.world}
                      </span>
                    </span>
                    <span className="small muted">{t('imp.add')}</span>
                  </Link>
                ))}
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
      <Avatar catalog={catalog} character={character} small />
      <span className="grow" style={{ minWidth: 0 }}>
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

/** The list a category's row opens. */
function listOfPart(k: PartKey): ListKind {
  return k === 'titles' ? 'title' : k === 'echo' ? 'echo' : k === 'animus' ? 'animus' : PART_METRIC[k]!
}

/**
 * The pair's scores (radar and overall percent each) over one row per category the visitor counts:
 * each side's finished entries against the category's total, as the score counts them. Picking a
 * row shows its list below.
 */
function CompareCompletion({
  catalog,
  a,
  b,
  list,
  onPick,
}: {
  catalog: Catalog
  a: Character
  b: Character
  list: ListKind
  onPick: (list: ListKind) => void
}) {
  const [parts] = useScoreParts()
  const [resets] = useCountResets()
  useLang()
  const ca = completionOf(catalog, a, parts, resets)
  const cb = completionOf(catalog, b, parts, resets)
  // Counted categories by the list they open (one each), in display order.
  const groups = new Map<ListKind, PartKey[]>()
  for (const k of PARTS.filter((k) => parts.includes(k))) {
    const l = listOfPart(k)
    groups.set(l, [...(groups.get(l) ?? []), k])
  }
  return (
    <div className="card card-pad compare-completion" style={{ marginBottom: 24 }}>
      {[
        [a, ca],
        [b, cb],
      ].map(([c, comp], i) => {
        const ch = c as Character
        const cc = comp as typeof ca
        const other = i === 0 ? cb : ca
        return (
          <div key={ch.id} className={`cc-side cmp-${i === 0 ? 'a' : 'b'}${i === 1 ? ' cc-right' : ''}`}>
            <CompletionRadar completion={cc} size={72} />
            <div>
              <div className="muted small">{ch.name}</div>
              <div className={`cc-pct${cc.exact > other.exact ? ' lead' : ''}`}>{formatCompletion(cc.ratio)}</div>
            </div>
          </div>
        )
      })}
      <div className="score cc-parts">
        {[...groups].map(([l, ks]) => (
          <div
            key={l}
            className="score-group"
            role="button"
            tabIndex={0}
            aria-current={list === l}
            onClick={() => onPick(l)}
            onKeyDown={(e) => e.key === 'Enter' && onPick(l)}
          >
            {ks.map((k) => (
              <ScoreRow key={k} label={PART_LABEL[k]} total={ca.max[k]} na={ca.have[k]} nb={cb.have[k]} />
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

/** One category: each side's count and share of its total, with bars that grow outward. */
function ScoreRow({ label, total, na, nb }: { label: string; total: number; na: number; nb: number }) {
  // Bars show real progress: each side against everything in the category, not against the leader.
  const share = (n: number) => (total ? Math.min(100, (100 * n) / total) : 0)
  const pct = (n: number) => `${fmt(Math.floor(share(n) * 10) / 10)}%`
  const t = useT()
  useLang()
  return (
    <div className="score-row">
      <span className={`score-val${na > nb ? ' win' : ''}`}>
        <b>{fmt(na)}</b>
        <small>{pct(na)}</small>
      </span>
      <div className="score-bar left">
        <span style={{ width: `${share(na)}%` }} />
      </div>
      <span className="score-label">
        {label}
        <small>{t('cmp.ofTotal', { n: fmt(total) })}</small>
      </span>
      <div className="score-bar right">
        <span style={{ width: `${share(nb)}%` }} />
      </div>
      <span className={`score-val right${nb > na ? ' win' : ''}`}>
        <b>{fmt(nb)}</b>
        <small>{pct(nb)}</small>
      </span>
    </div>
  )
}

function Diff({
  catalog,
  metric,
  a,
  b,
  mobileCol,
  setMobileCol,
}: {
  catalog: Catalog
  metric: ListKind
  a: Character
  b: Character
  mobileCol: 'a' | 'both' | 'b'
  setMobileCol: (v: 'a' | 'both' | 'b') => void
}) {
  // What each side holds, as the score counts it: titles ticked or proven by the character's data,
  // Echo Wardens of creatures that can have one, Animus Masteries of catalog creatures.
  const owned = useMemo(() => {
    const of = (c: Character): Set<string> => {
      if (metric === 'title') return ownedTitles(catalog, c)
      if (metric === 'echo') {
        return new Set(
          (c.echo ?? []).filter((k) => {
            const e = catalog.index.bestiary.get(k)
            return e != null && hasEcho(e)
          }),
        )
      }
      if (metric === 'animus') return new Set((c.animus ?? []).filter((k) => catalog.index.bestiary.has(k)))
      return ownedSet(c, metric)
    }
    return [of(a), of(b)]
  }, [catalog, metric, a, b])
  const pctOf = useMemo(
    () => (entry: AnyEntry | TitleEntry, addons?: number) =>
      metric === 'title'
        ? titlePct(catalog, entry as TitleEntry)
        : metric === 'animus'
          ? animusPct(catalog, entry as BestiaryEntry)
          : metric === 'echo'
            ? echoPct(catalog, entry as BestiaryEntry)
            : metric === 'outfit'
          ? outfitPct(catalog, entry as never, addons)
          : holderPct(catalog, metric, entry as AnyEntry),
    [catalog, metric],
  )
  const rarity = metric !== 'echo' || !!catalog.echoPopulation
  const views = useMemo(() => {
    const [sa, sb] = owned as [Set<string>, Set<string>]
    const entries = (
      metric === 'title'
        ? catalog.title
        : metric === 'echo'
          ? catalog.bestiary.filter(hasEcho)
          : catalog[entryMetric(metric) as Metric]
    ) as (AnyEntry | TitleEntry)[]
    const outfitAddons = (c: Character, key: string) => (metric === 'outfit' ? c.outfit[key] : undefined)
    const item = (entry: AnyEntry | TitleEntry, addons?: number): Item => ({
      entry,
      pct: pctOf(entry, addons),
      ...(addons != null ? { addons } : {}),
    })
    const progress = (c: Character, set: Set<string>, entry: AnyEntry | TitleEntry): Progress =>
      isBinaryList(metric) ? (set.has(entry.key) ? 'done' : 'none') : progressOf(c, metric, entry as AnyEntry)
    const out = {
      have: { a: [] as Item[], both: [] as Item[], b: [] as Item[] },
      started: { a: [] as Item[], both: [] as Item[], b: [] as Item[] },
      nobody: [] as Item[],
    }
    for (const entry of entries) {
      const k = entry.key
      const [inA, inB] = [sa.has(k), sb.has(k)]
      // Shared outfits: the bar shows the addons both characters have.
      if (inA && inB) out.have.both.push(item(entry, metric === 'outfit' ? (outfitAddons(a, k) ?? 0) & (outfitAddons(b, k) ?? 0) : undefined))
      else if (inA) out.have.a.push(item(entry, outfitAddons(a, k)))
      else if (inB) out.have.b.push(item(entry, outfitAddons(b, k)))
      const [pa, pb] = [progress(a, sa, entry), progress(b, sb, entry)]
      if (pa === 'started' && pb === 'started') out.started.both.push(item(entry))
      else if (pa === 'started') out.started.a.push(item(entry, outfitAddons(a, k)))
      else if (pb === 'started') out.started.b.push(item(entry, outfitAddons(b, k)))
      if (pa === 'none' && pb === 'none' && !inA && !inB) out.nobody.push(item(entry))
    }
    for (const group of [out.have, out.started]) for (const list of Object.values(group)) list.sort(byRarity)
    out.nobody.sort(byRarity)
    return out
  }, [catalog, metric, a, b, owned, pctOf])

  const [view, setView] = useState<View>('have')
  // Titles, Echo Wardens and Animus Masteries are held or not: nothing to show in progress.
  const shown: View = isBinaryList(metric) && view === 'started' ? 'have' : view
  const t = useT()
  const sides = shown === 'nobody' ? null : views[shown]
  const cols = sides
    ? shown === 'have'
      ? [
          { id: 'a' as const, title: t('cmp.only', { name: a.name }), items: sides.a },
          { id: 'both' as const, title: t('cmp.bothHave'), items: sides.both },
          { id: 'b' as const, title: t('cmp.only', { name: b.name }), items: sides.b },
        ]
      : [
          { id: 'a' as const, title: t('cmp.onlyStarted', { name: a.name }), items: sides.a },
          { id: 'both' as const, title: t('cmp.bothStarted'), items: sides.both },
          { id: 'b' as const, title: t('cmp.onlyStarted', { name: b.name }), items: sides.b },
        ]
    : null
  const count = (v: Exclude<View, 'nobody'>) => views[v].a.length + views[v].both.length + views[v].b.length

  return (
    <section>
      <div className="row between wrap gap-12" style={{ marginBottom: 14 }}>
        <h2 className="section-title">{listLabel(metric)}</h2>
        <Segmented
          label={t('cmp.group')}
          value={shown}
          onChange={setView}
          options={[
            { value: 'have' as const, label: `${t('cmp.view.have')} · ${count('have')}` },
            ...(isBinaryList(metric)
              ? []
              : [{ value: 'started' as const, label: `${t('cmp.view.started')} · ${count('started')}` }]),
            { value: 'nobody' as const, label: `${t('cmp.view.nobody')} · ${views.nobody.length}` },
          ]}
        />
        <div className="show-mobile-only" hidden={!cols}>
          <Segmented
            label={t('cmp.column')}
            value={mobileCol}
            onChange={setMobileCol}
            options={(cols ?? []).map((c) => ({
              value: c.id,
              label: `${c.id === 'both' ? t('cmp.both') : c.id.toUpperCase()} · ${c.items.length}`,
            }))}
          />
        </div>
      </div>
      {cols ? (
        <div className="venn">
          {cols.map((c) => (
            <Column
              key={c.id}
              metric={metric}
              title={c.title}
              items={c.items}
              hiddenOnMobile={mobileCol !== c.id}
              rarity={rarity}
            />
          ))}
        </div>
      ) : (
        <div className="venn venn-one">
          <Column metric={metric} title={t('cmp.neitherTitle')} items={views.nobody} hiddenOnMobile={false} rarity={rarity} />
        </div>
      )}
    </section>
  )
}

/** Two halves under an outfit: left = addon 1, right = addon 2. */
function AddonBar({ addons }: { addons: number }) {
  const t = useT()
  return (
    <span
      className="cmp-addon-bar"
      role="img"
      aria-label={
        addons === 3
          ? t('cmp.addonsBoth')
          : addons === 0
            ? t('cmp.addonsNone')
            : t('cmp.addonN', { n: addons === 1 ? 1 : 2 })
      }
    >
      <span className={(addons & 1) ? 'on' : undefined} />
      <span className={(addons & 2) ? 'on' : undefined} />
    </span>
  )
}

function Column({
  metric,
  title,
  items,
  hiddenOnMobile,
  rarity,
}: {
  metric: ListKind
  title: string
  items: Item[]
  hiddenOnMobile: boolean
  /** Whether the catalog has shares for this list (Echo Wardens only once auctions record them). */
  rarity: boolean
}) {
  const [all, setAll] = useState(false)
  const openEntry = useOpenEntry()
  const shown = all ? items : items.slice(0, COLUMN_LIMIT)
  // Echo Wardens and Animus Masteries are creatures: drawn and opened as bestiary entries.
  const base = entryMetric(metric)
  const t = useT()
  return (
    <div className={`venn-col${hiddenOnMobile ? ' hide-on-mobile' : ''}`}>
      <h3>
        {title} <span>{items.length}</span>
      </h3>
      <div className="list">
        {items.length === 0 ? (
          <div className="empty small">{t('cmp.nothing')}</div>
        ) : (
          shown.map(({ entry, pct, addons }) => {
            const tier = tierOf(pct)
            const outfit = metric === 'outfit' ? (entry as OutfitEntry) : null
            const showAddons = outfit != null && outfit.addonRule !== 'none' && addons != null
            return (
              <div
                key={entry.key}
                className={`entry readonly tier-${tier}${metric === 'outfit' ? ' cmp-outfit' : ''}`}
                {...openRowProps(openEntry && base !== 'title' ? () => openEntry({ metric: base, key: entry.key }) : null)}
              >
                <div className="title" style={{ minWidth: 0 }}>
                  <span className="cmp-art">
                    <Slot tier={tier} size={COMPARE_SLOT}>
                      <EntryArt
                        metric={base}
                        entry={entry}
                        addons={outfit ? (addons ?? 0) : undefined}
                      />
                    </Slot>
                    {showAddons && <AddonBar addons={addons} />}
                  </span>
                  <span className="nm">{entry.name}</span>
                </div>
                {rarity && <RarityCell pct={pct} />}
              </div>
            )
          })
        )}
        {items.length > shown.length && (
          <div className="list-more">
            <button type="button" className="btn btn-sm" onClick={() => setAll(true)}>
              {t('imp.showAll', { n: items.length })}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
