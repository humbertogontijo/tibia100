import { useMemo, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { countPercentile, METRIC_LABEL, METRICS, type Catalog, type Metric } from '../data/catalog'
import { ownedCount, toggleKey, type Character, type ListMetric } from '../data/characters'
import { rarestOwned } from '../lib/insights'
import { Avatar, characterMeta, RareTile } from './CharacterBits'
import { CategoryPanel } from './CategoryPanel'
import { IconPaste, IconShirt, IconSkull, IconTrophy } from './icons'
import { AchievementImportDialog, PasteListDialog } from './ImportDialogs'
import { useToast } from './ui'

/**
 * Everything about one character. Editable for your own characters; read-only for shared ones.
 * `onChange` receives the full next record; the caller persists it.
 */
export function CharacterView({
  catalog,
  character,
  editable,
  onChange,
  headerActions,
  banner,
}: {
  catalog: Catalog
  character: Character
  editable: boolean
  onChange?: (next: Character) => void
  headerActions?: ReactNode
  banner?: ReactNode
}) {
  const [params, setParams] = useSearchParams()
  const tab = (METRICS.includes(params.get('tab') as Metric) ? params.get('tab') : 'achievement') as Metric
  const setTab = (m: Metric) => {
    const p = new URLSearchParams(params)
    p.set('tab', m)
    setParams(p, { replace: true })
  }
  const toast = useToast()
  const [dialog, setDialog] = useState<'achievements' | 'paste' | null>(null)

  const rarest = useMemo(() => rarestOwned(catalog, character, 10), [catalog, character])
  const empty = METRICS.filter((m) => ownedCount(character, m) === 0)

  function commit(next: Character, message?: string) {
    if (!onChange) return
    const prev = character
    onChange(next)
    if (message) toast(message, { label: 'Undo', run: () => onChange(prev) })
  }

  function toggle(metric: ListMetric, key: string, on: boolean) {
    commit({ ...character, [metric]: toggleKey(character[metric], key, on) })
  }

  function setOutfit(key: string, addons: number | null) {
    const outfit = { ...character.outfit }
    if (addons == null) delete outfit[key]
    else outfit[key] = addons
    commit({ ...character, outfit })
  }

  function addKeys(metric: Metric, keys: string[]) {
    if (metric === 'outfit') {
      const outfit = { ...character.outfit }
      let added = 0
      for (const k of keys)
        if (!(k in outfit)) {
          outfit[k] = 0
          added++
        }
      commit({ ...character, outfit }, `Added ${added} outfits`)
      return
    }
    const before = new Set(character[metric])
    const merged = [...before, ...keys.filter((k) => !before.has(k))]
    commit({ ...character, [metric]: merged }, `Added ${merged.length - before.size} ${METRIC_LABEL[metric].toLowerCase()}`)
  }

  const tabActions = editable ? (
    <>
      {tab === 'achievement' && (
        <button type="button" className="btn btn-primary" onClick={() => setDialog('achievements')}>
          <IconTrophy /> Import from Tibia.com
        </button>
      )}
      <button type="button" className="btn" onClick={() => setDialog('paste')}>
        <IconPaste /> Paste a list
      </button>
    </>
  ) : null

  return (
    <div>
      {banner}
      <header className="char-head">
        <Avatar catalog={catalog} character={character} large />
        <div className="grow">
          <h1>{character.name}</h1>
          <div className="meta">
            {characterMeta(character).map((m, i) => (
              <span key={m}>
                {i > 0 && <span className="dot">· </span>}
                {m}
              </span>
            ))}
            {character.source.kind === 'bazaar' && (
              <span className="muted">
                <span className="dot">· </span>Started from the Char Bazaar snapshot of {character.source.auctionDate}
              </span>
            )}
          </div>
        </div>
        <div className="char-head-actions">{headerActions}</div>
      </header>

      <div className="overview">
        {METRICS.map((m) => {
          const n = ownedCount(character, m)
          const p = n ? countPercentile(catalog, m, n) : null
          return (
            <button key={m} type="button" className="stat-card" aria-current={tab === m} onClick={() => setTab(m)}>
              <span className="label">{METRIC_LABEL[m]}</span>
              <span className="value">
                {n} <small>/ {catalog[m].length}</small>
              </span>
              <span className="foot">
                {p != null ? (
                  <>
                    More than <b>{p}%</b> of characters
                  </>
                ) : editable ? (
                  'Not filled in yet'
                ) : (
                  'None recorded'
                )}
              </span>
            </button>
          )
        })}
      </div>

      {rarest.length > 0 && (
        <section className="stack gap-12" style={{ marginBottom: 28 }}>
          <h2 className="section-title">Rarest things {editable ? 'you have' : 'they have'}</h2>
          <div className="rarest-strip">
            {rarest.map((r) => (
              <RareTile key={`${r.metric}:${r.entry.key}`} item={r} />
            ))}
          </div>
        </section>
      )}

      {editable && empty.length > 0 && (
        <section className="stack gap-12" style={{ marginBottom: 28 }}>
          <h2 className="section-title">Fill in the rest</h2>
          <div className="checklist-callout">
            {empty.includes('achievement') && (
              <Todo
                icon={<IconTrophy />}
                title="Import achievements"
                text="Copy them from your Tibia.com account page. Takes about a minute."
                action="Import"
                onClick={() => {
                  setTab('achievement')
                  setDialog('achievements')
                }}
              />
            )}
            {empty.includes('bosstiary') && (
              <Todo
                icon={<IconSkull />}
                title="Tick the bosses you've defeated"
                text="Sorted rarest first, so the ones that matter are at the top."
                action="Open bosstiary"
                onClick={() => setTab('bosstiary')}
              />
            )}
            {(empty.includes('outfit') || empty.includes('mount')) && (
              <Todo
                icon={<IconShirt />}
                title="Pick your outfits and mounts"
                text="Click the sprites you own, then mark addons."
                action="Open outfits"
                onClick={() => setTab(empty.includes('outfit') ? 'outfit' : 'mount')}
              />
            )}
            {empty.includes('bestiary') && (
              <Todo
                icon={<IconSkull />}
                title="Mark rare bestiary entries"
                text="No need to tick every rat. Rare creatures are listed first."
                action="Open bestiary"
                onClick={() => setTab('bestiary')}
              />
            )}
          </div>
        </section>
      )}

      <div className="tabs" role="tablist" aria-label="Categories">
        {METRICS.map((m) => (
          <button key={m} type="button" role="tab" aria-selected={tab === m} onClick={() => setTab(m)}>
            {METRIC_LABEL[m]}
            <span className="count">{ownedCount(character, m)}</span>
          </button>
        ))}
      </div>

      <CategoryPanel
        key={tab}
        catalog={catalog}
        metric={tab}
        character={character}
        editable={editable}
        onToggle={(key, on) => tab !== 'outfit' && toggle(tab, key, on)}
        onOutfit={setOutfit}
        actions={tabActions}
      />

      {editable && (
        <>
          <AchievementImportDialog
            open={dialog === 'achievements'}
            onClose={() => setDialog(null)}
            catalog={catalog}
            character={character}
            onImport={(ids, mode) => {
              const next = mode === 'replace' ? ids : [...new Set([...character.achievement, ...ids])]
              commit({ ...character, achievement: next }, `Imported ${ids.length} achievements`)
            }}
          />
          <PasteListDialog
            open={dialog === 'paste'}
            onClose={() => setDialog(null)}
            catalog={catalog}
            metric={tab}
            onImport={(keys) => addKeys(tab, keys)}
          />
        </>
      )}
    </div>
  )
}

function Todo({
  icon,
  title,
  text,
  action,
  onClick,
}: {
  icon: ReactNode
  title: string
  text: string
  action: string
  onClick: () => void
}) {
  return (
    <div className="todo">
      <span className="ico">{icon}</span>
      <div className="grow">
        <h4>{title}</h4>
        <p>{text}</p>
      </div>
      <button type="button" className="btn btn-sm" onClick={onClick}>
        {action}
      </button>
    </div>
  )
}
