import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { characterMeta } from '../components/CharacterBits'
import { CompletionRadar } from '../components/Completion'
import { IconPlus, IconSwap } from '../components/icons'
import { PasteCharacterButton, ShareCharacterButton } from '../components/ShareCharacter'
import { RarityCell, Segmented, TierBadge } from '../components/ui'
import { holderPct, METRIC_LABEL, METRICS, type AnyEntry, type Catalog, type Metric } from '../data/catalog'
import { useCatalogState } from '../data/CatalogProvider'
import { ownedCount, useCharacters, type Character } from '../data/characters'
import { completionOf, formatCompletion, PART_LABEL, PARTS } from '../lib/completion'
import { useCountResets, useScoreParts } from '../data/prefs'
import { byRarity, outfitPct, ownedSet } from '../lib/insights'
import { tierOf } from '../lib/rarity'
import { PageSkeleton } from './Character'
import { fmt, useLang, useT } from '../i18n'

type Item = { entry: AnyEntry; pct: number | null }
const COLUMN_LIMIT = 60

export function ComparePage() {
  const characters = useCharacters()
  const { catalog } = useCatalogState()
  const [params, setParams] = useSearchParams()
  const [metric, setMetric] = useState<Metric>('achievement')
  const [mobileCol, setMobileCol] = useState<'a' | 'both' | 'b'>('a')
  const t = useT()

  const idA = params.get('a') ?? characters[0]?.id ?? ''
  const idB = params.get('b') ?? characters.find((c) => c.id !== idA)?.id ?? ''
  const a = characters.find((c) => c.id === idA)
  const b = characters.find((c) => c.id === idB)

  const setPair = (na: string, nb: string) => setParams({ a: na, b: nb }, { replace: true })

  if (characters.length < 2) {
    return (
      <div>
        <div className="page-head">
          <div>
            <h1>{t('nav.compare')}</h1>
            <p>{t('cmp.intro')}</p>
          </div>
        </div>
        <div className="card empty">
          <h3>{t('cmp.needTwo')}</h3>
          <p>
            {t('cmp.needTwoText')}
            {characters.length === 1 && ` ${t('cmp.soFar', { name: characters[0]!.name })}`}
          </p>
          <div className="row gap-8 wrap" style={{ marginTop: 14, justifyContent: 'center' }}>
            <Link to="/add" className="btn btn-primary">
              <IconPlus /> {t('acct.addCharacter')}
            </Link>
            <PasteCharacterButton
              onAdded={(c) => characters.length === 1 && setPair(characters[0]!.id, c.id)}
            />
            {characters.length === 1 && <ShareCharacterButton characters={characters} />}
          </div>
        </div>
      </div>
    )
  }
  if (!catalog) return <PageSkeleton />

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>{t('nav.compare')}</h1>
          <p>{t('cmp.sub')}</p>
        </div>
        <div className="row gap-8">
          <ShareCharacterButton characters={characters} />
          <PasteCharacterButton label={t('src.paste')} onAdded={(c) => setPair(c.id === idA ? idB : idA, c.id)} />
        </div>
      </div>

      <div className="vs">
        <Picker
          label={t('cmp.charA')}
          value={idA}
          characters={characters}
          onChange={(v) => setPair(v, idB)}
        />
        <button type="button" className="btn btn-icon vs-swap" aria-label={t('cmp.swap')} onClick={() => setPair(idB, idA)}>
          <IconSwap />
        </button>
        <Picker
          label={t('cmp.charB')}
          value={idB}
          characters={characters}
          onChange={(v) => setPair(idA, v)}
        />
      </div>

      {a && b && a.id === b.id && <div className="banner">{t('cmp.different')}</div>}

      {a && b && a.id !== b.id && (
        <>
          <CompareCompletion catalog={catalog} a={a} b={b} />
          <div className="card card-pad" style={{ marginBottom: 24 }}>
            <div className="row between" style={{ marginBottom: 10 }}>
              <div>
                <b>{a.name}</b>
                <div className="muted small">{characterMeta(a).join(' · ')}</div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <b>{b.name}</b>
                <div className="muted small">{characterMeta(b).join(' · ')}</div>
              </div>
            </div>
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

function Picker({
  label,
  value,
  characters,
  onChange,
}: {
  label: string
  value: string
  characters: Character[]
  onChange: (id: string) => void
}) {
  const t = useT()
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <select className="select" value={value} onChange={(e) => onChange(e.target.value)}>
        {characters.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
            {c.source.kind === 'shared' ? ` ${t('share.sharedParen')}` : ''}
          </option>
        ))}
      </select>
    </label>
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
  const max = Math.max(na, nb, 1)
  useLang()
  return (
    <div className="score-row" role="button" tabIndex={0} aria-current={active} onClick={onClick} onKeyDown={(e) => e.key === 'Enter' && onClick()}>
      <span className={`score-val${na > nb ? ' win' : ''}`}>{na}</span>
      <div className="score-bar left">
        <span style={{ width: `${(100 * na) / max}%` }} />
      </div>
      <span className="score-label">{METRIC_LABEL[metric]}</span>
      <div className="score-bar right">
        <span style={{ width: `${(100 * nb) / max}%` }} />
      </div>
      <span className={`score-val${nb > na ? ' win' : ''}`} style={{ textAlign: 'right' }}>
        {nb}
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
