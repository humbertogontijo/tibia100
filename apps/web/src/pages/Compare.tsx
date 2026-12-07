import { useEffect, useMemo, useState } from 'react'
import type { CharacterData } from '@tibia100/tibia-observer'
import { Link, useSearchParams } from 'react-router-dom'
import { Avatar, characterMeta } from '../components/CharacterBits'
import { CompletionRadar } from '../components/Completion'
import { IconAlert, IconChevronDown, IconPaste, IconPlus, IconSearch, IconShare, IconSwap } from '../components/icons'
import { PasteCharacterDialog, ShareDialog } from '../components/ShareCharacter'
import { Menu, RarityCell, Segmented, TierBadge } from '../components/ui'
import { holderPct, METRIC_LABEL, METRICS, type AnyEntry, type Catalog, type Metric } from '../data/catalog'
import { useCatalogState } from '../data/CatalogProvider'
import { ownedCount, useCharacters, type Character } from '../data/characters'
import { auctionRef, formatRef, localRef, nameRef, parseRef, useLookedUp, type CompareRef, type LookedUp } from '../data/lookedUp'
import { completionOf, formatCompletion, PART_LABEL, PARTS } from '../lib/completion'
import { useCountResets, useScoreParts } from '../data/prefs'
import { byRarity, outfitPct, ownedSet } from '../lib/insights'
import { tierOf } from '../lib/rarity'
import { useObserverStatus } from '../observer/ObserverPromo'
import { useObserverCharacters } from '../observer/useObserverCharacters'
import { PageSkeleton } from './Character'
import { fmt, fmtDate, useLang, useT } from '../i18n'

type Item = { entry: AnyEntry; pct: number | null }
const COLUMN_LIMIT = 60

type Slot = 'a' | 'b'

const sameName = (x: string, y: string) => x.trim().toLowerCase() === y.trim().toLowerCase()

export function ComparePage() {
  const characters = useCharacters()
  const { catalog } = useCatalogState()
  const [params, setParams] = useSearchParams()
  const [metric, setMetric] = useState<Metric>('achievement')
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
  // A name search becomes the auction it found, so the link stays on that sale.
  const canonical = (side: 'a' | 'b', id: string, look: LookedUp | null) => {
    if (!params.has(side)) return null
    return look?.state === 'found' && look.match.auctionId > 0 ? auctionRef(look.match.auctionId) : id
  }
  const wantA = canonical('a', idA, lookA)
  const wantB = canonical('b', idB, lookB)
  useEffect(() => {
    if ((wantA ?? null) === params.get('a') && (wantB ?? null) === params.get('b')) return
    const next = new URLSearchParams()
    if (wantA) next.set('a', wantA)
    if (wantB) next.set('b', wantB)
    setParams(next, { replace: true })
  }, [wantA, wantB, params, setParams])
  // Picking the character that is already on the other side swaps the two.
  const pick = (slot: Slot, id: string) => {
    if (slot === 'a') setPair(id, id === idB ? idA : idB)
    else setPair(id === idA ? idB : idA, id)
  }
  // A name search uses the saved character of that name if there is one, else the Char Bazaar.
  const lookUp = (slot: Slot, name: string) => {
    const saved = characters.find((c) => sameName(c.name, name))
    pick(slot, saved ? localRef(saved.id) : nameRef(name))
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
          onLookUp={(name) => lookUp('a', name)}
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
          onLookUp={(name) => lookUp('b', name)}
        />
      </div>

      {(lookA?.state === 'loading' && !a) || (lookB?.state === 'loading' && !b) ? (
        <PageSkeleton />
      ) : lookA?.state === 'missing' || lookB?.state === 'missing' ? (
        <div className="card empty">
          <h3>{t('cmp.needTwo')}</h3>
          <p>{t('cmp.notFoundText', { name: (lookA?.state === 'missing' ? lookA : lookB)!.name })}</p>
          <Link
            to={`/add?${new URLSearchParams({
              name: (lookA?.state === 'missing' ? lookA : lookB)!.name,
              cmp: lookA?.state === 'missing' ? 'a' : 'b',
              ...((lookA?.state === 'missing' ? idB : idA) ? { other: lookA?.state === 'missing' ? idB : idA } : {}),
            })}`}
            className="btn btn-primary"
            style={{ marginTop: 14 }}
          >
            <IconPlus /> {t('acct.addCharacter')}
          </Link>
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
          <CompareCompletion catalog={catalog} a={a} b={b} />
          <div className="card card-pad" style={{ marginBottom: 24 }}>
            <div className="score">
              {METRICS.map((m) => (
                <ScoreRow key={m} catalog={catalog} metric={m} a={a} b={b} active={metric === m} onClick={() => setMetric(m)} />
              ))}
            </div>
          </div>

          <Diff
            catalog={catalog}
            metric={metric}
            a={a}
            b={b}
            mobileCol={mobileCol}
            setMobileCol={setMobileCol}
          />
        </>
      )}
    </div>
  )
}

/**
 * One side of the comparison: the chosen character (or an empty slot) opening a menu with a name
 * search (any character sold on the Char Bazaar, compared without saving it), your characters, the
 * ones shared with you, and, with Observer linked, the ones on your Tibia account that aren't added
 * yet. Adding or pasting from here puts the new character in this slot. Once a character is chosen,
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
  onLookUp,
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
  onLookUp: (name: string) => void
}) {
  const { catalog } = useCatalogState()
  const [parts] = useScoreParts()
  const [resets] = useCountResets()
  const [pasting, setPasting] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [query, setQuery] = useState('')
  const t = useT()

  const scored = useMemo(
    () => characters.map((c) => ({ c, ratio: catalog ? completionOf(catalog, c, parts, resets).ratio : null })),
    [catalog, characters, parts, resets],
  )
  const mine = scored.filter((x) => x.c.source.kind !== 'shared').sort((x, y) => (y.ratio ?? 0) - (x.ratio ?? 0))
  const friends = scored.filter((x) => x.c.source.kind === 'shared')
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
    <div className="cmp-slot">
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
              e.preventDefault()
              const name = query.trim()
              if (!name) return
              setQuery('')
              onLookUp(name)
              // Close the menu: the form's clicks don't, so blur and click outside it.
              ;(document.activeElement as HTMLElement | null)?.blur()
              document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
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
            <button type="submit" className="btn btn-icon" aria-label={t('cmp.lookupGo')} disabled={!query.trim()}>
              <IconSearch />
            </button>
            <p className="muted small">{t('cmp.lookupHint')}</p>
          </form>
          <div className="menu-sep" />
          {(mine.length > 0 || friends.length > 0 || notAdded.length > 0) && (
            <>
              <div className="switcher-pop">
                {mine.length > 0 && <div className="switcher-group">{t('cmp.yours')}</div>}
                {mine.map(item)}
                {friends.length > 0 && <div className="switcher-group">{t('acct.sharedWithYou')}</div>}
                {friends.map(item)}
                {notAdded.length > 0 && <div className="switcher-group">{t('cmp.onAccount')}</div>}
                {notAdded.map((o) => (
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
            aria-label={t('share.shareName', { name: character.name })}
            title={t('share.shareName', { name: character.name })}
            onClick={() => setSharing(true)}
          >
            <IconShare />
          </button>
        )}
      </div>
      <PasteCharacterDialog open={pasting} onClose={() => setPasting(false)} onAdded={(c) => onPick(localRef(c.id))} />
      {character && <ShareDialog open={sharing} onClose={() => setSharing(false)} character={character} />}
    </div>
  )
}

/** Both scores and the counted parts, side by side. */
function CompareCompletion({ catalog, a, b }: { catalog: Catalog; a: Character; b: Character }) {
  const [parts] = useScoreParts()
  const [resets] = useCountResets()
  useLang()
  const ca = completionOf(catalog, a, parts, resets)
  const cb = completionOf(catalog, b, parts, resets)
  const pct = (c: typeof ca, k: (typeof PARTS)[number]) => (c.max[k] ? Math.floor((1000 * c.have[k]) / c.max[k]) / 10 : 0)
  return (
    <div className="card card-pad compare-completion" style={{ marginBottom: 16 }}>
      {[
        [a, ca],
        [b, cb],
      ].map(([c, comp], i) => {
        const ch = c as Character
        const cc = comp as typeof ca
        const other = i === 0 ? cb : ca
        return (
          <div key={ch.id} className={`cc-side${i === 1 ? ' cc-right' : ''}`}>
            <CompletionRadar completion={cc} size={72} />
            <div>
              <div className="muted small">{ch.name}</div>
              <div className={`cc-pct${cc.ratio > other.ratio ? ' lead' : ''}`}>{formatCompletion(cc.ratio)}</div>
            </div>
          </div>
        )
      })}
      <div className="cc-parts">
        {PARTS.filter((k) => parts.includes(k)).map((k) => {
          const x = pct(ca, k)
          const y = pct(cb, k)
          return (
            <div key={k} className="cc-part">
              <span className={x > y ? 'lead' : undefined}>{fmt(x)}%</span>
              <span className="muted">{PART_LABEL[k]}</span>
              <span className={y > x ? 'lead' : undefined}>{fmt(y)}%</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function ScoreRow({
  catalog,
  metric,
  a,
  b,
  active,
  onClick,
}: {
  catalog: Catalog
  metric: Metric
  a: Character
  b: Character
  active: boolean
  onClick: () => void
}) {
  const na = ownedCount(a, metric, catalog)
  const nb = ownedCount(b, metric, catalog)
  // Bars show real progress: each side against everything in the category, not against the leader.
  const total = (catalog[metric] as AnyEntry[]).length
  const share = (n: number) => (total ? Math.min(100, (100 * n) / total) : 0)
  const pct = (n: number) => `${fmt(Math.floor(share(n) * 10) / 10)}%`
  const t = useT()
  useLang()
  return (
    <div className="score-row" role="button" tabIndex={0} aria-current={active} onClick={onClick} onKeyDown={(e) => e.key === 'Enter' && onClick()}>
      <span className={`score-val${na > nb ? ' win' : ''}`}>
        <b>{fmt(na)}</b>
        <small>{pct(na)}</small>
      </span>
      <div className="score-bar left">
        <span style={{ width: `${share(na)}%` }} />
      </div>
      <span className="score-label">
        {METRIC_LABEL[metric]}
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
  metric: Metric
  a: Character
  b: Character
  mobileCol: 'a' | 'both' | 'b'
  setMobileCol: (v: 'a' | 'both' | 'b') => void
}) {
  const { onlyA, both, onlyB } = useMemo(() => {
    const sa = ownedSet(a, metric)
    const sb = ownedSet(b, metric)
    const index = catalog.index[metric] as Map<string, AnyEntry>
    const item = (key: string, addons?: number): Item | null => {
      const entry = index.get(key)
      if (!entry) return null
      const pct =
        metric === 'outfit' ? outfitPct(catalog, entry as never, addons) : holderPct(catalog, metric, entry)
      return { entry, pct }
    }
    const build = (keys: string[], src?: Character) =>
      keys
        .map((k) => item(k, metric === 'outfit' && src ? src.outfit[k] : undefined))
        .filter((x): x is Item => x != null)
        .sort(byRarity)
    return {
      onlyA: build([...sa].filter((k) => !sb.has(k)), a),
      both: build([...sa].filter((k) => sb.has(k))),
      onlyB: build([...sb].filter((k) => !sa.has(k)), b),
    }
  }, [catalog, metric, a, b])

  const t = useT()
  const cols = [
    { id: 'a' as const, title: t('cmp.only', { name: a.name }), items: onlyA },
    { id: 'both' as const, title: t('cmp.bothHave'), items: both },
    { id: 'b' as const, title: t('cmp.only', { name: b.name }), items: onlyB },
  ]

  return (
    <section>
      <div className="row between wrap gap-12" style={{ marginBottom: 14 }}>
        <h2 className="section-title">{METRIC_LABEL[metric]}</h2>
        <div className="show-mobile-only">
          <Segmented
            label={t('cmp.column')}
            value={mobileCol}
            onChange={setMobileCol}
            options={cols.map((c) => ({ value: c.id, label: `${c.id === 'both' ? t('cmp.both') : c.id.toUpperCase()} · ${c.items.length}` }))}
          />
        </div>
      </div>
      <div className="venn">
        {cols.map((c) => (
          <Column key={c.id} title={c.title} items={c.items} hiddenOnMobile={mobileCol !== c.id} />
        ))}
      </div>
    </section>
  )
}

function Column({ title, items, hiddenOnMobile }: { title: string; items: Item[]; hiddenOnMobile: boolean }) {
  const [all, setAll] = useState(false)
  const shown = all ? items : items.slice(0, COLUMN_LIMIT)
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
          shown.map(({ entry, pct }) => {
            const tier = tierOf(pct)
            return (
              <div key={entry.key} className={`entry readonly tier-${tier}`}>
                <div className="title" style={{ minWidth: 0 }}>
                  <span className="nm">{entry.name}</span>
                  {tier !== 'common' && <TierBadge tier={tier} />}
                </div>
                <RarityCell pct={pct} />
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
