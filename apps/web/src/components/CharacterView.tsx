import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { isCreatureMetric, STEP_MAX, METRIC_LABEL, pointsPercentile, METRICS, type Catalog, type CreatureMetric, type Metric } from '../data/catalog'
import { achievementPoints, ownedCount, setStep, stepOf, toggleKey, withAchievementUnlocks, type Character, type ListMetric } from '../data/characters'
import { rarestOwned } from '../lib/insights'
import { Avatar, characterMeta, MetricTabs, RareTile } from './CharacterBits'
import { CategoryPanel } from './CategoryPanel'
import { IconCheck, IconEdit, IconPlus, IconShirt, IconSkull, IconTrophy } from './icons'
import { AchievementImportDialog, AddItemsDialog } from './ImportDialogs'
import { useToast } from './ui'

/**
 * Everything about one character. Editable for your own characters; read-only for shared ones.
 * `onChange` receives the full next record; the caller persists it.
 */
export function CharacterView({
  catalog,
  character: saved,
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
  const [dialog, setDialog] = useState<'achievements' | 'add' | null>(null)
  // Edits go to a draft that only reaches the saved character on Apply.
  const [draft, setDraft] = useState<Character | null>(null)
  const editing = draft != null
  const character = draft ?? saved
  const changes = useMemo(() => (draft ? countChanges(saved, draft) : 0), [saved, draft])

  useEffect(() => setDraft(null), [saved.id])
  useEffect(() => {
    if (!changes) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [changes])

  const rarest = useMemo(() => rarestOwned(catalog, character, 10), [catalog, character])
  const points = useMemo(() => achievementPoints(character, catalog), [catalog, character])
  const pointsPct = points ? pointsPercentile(catalog, points) : null
  const empty = METRICS.filter((m) => ownedCount(saved, m, catalog) === 0)

  const startEditing = () => setDraft((d) => d ?? saved)
  function apply() {
    if (draft && changes && onChange) {
      onChange(draft)
      toast(`Saved ${changes} ${changes === 1 ? 'change' : 'changes'}`, { label: 'Undo', run: () => onChange(saved) })
    }
    setDraft(null)
  }

  function commit(next: Character, message?: string) {
    setDraft(next)
    if (message) toast(message)
  }

  /** Achievements were added: also add the outfits, mounts and quest lines they prove. */
  function commitAchievements(next: Character, message: string) {
    const u = withAchievementUnlocks(catalog, next)
    const extra = [
      u.outfits ? `${u.outfits} ${u.outfits === 1 ? 'outfit' : 'outfits'}` : null,
      u.mounts ? `${u.mounts} ${u.mounts === 1 ? 'mount' : 'mounts'}` : null,
      u.quests ? `${u.quests} ${u.quests === 1 ? 'quest line' : 'quest lines'}` : null,
    ].filter(Boolean)
    commit(u.next, extra.length ? `${message}, plus ${extra.join(' and ')} they unlock` : message)
  }

  function toggle(metric: ListMetric, key: string, on: boolean) {
    // Ticking a creature means it's completed; the step pips lower it.
    if (isCreatureMetric(metric)) commit(setStep(character, metric, key, on ? STEP_MAX[metric] : null))
    else commit({ ...character, [metric]: toggleKey(character[metric], key, on) })
  }

  function changeStep(metric: CreatureMetric, key: string, step: number | null) {
    commit(setStep(character, metric, key, step))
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
    let next: Character = { ...character, [metric]: merged }
    // Picked creatures count as completed (unless already there at some step).
    if (isCreatureMetric(metric))
      for (const k of keys) if (!before.has(k)) next = setStep(next, metric, k, STEP_MAX[metric])
    const message = `Added ${merged.length - before.size} ${METRIC_LABEL[metric].toLowerCase()}`
    if (metric === 'achievement') commitAchievements(next, message)
    else commit(next, message)
  }

  const tabActions = editing ? (
    <button type="button" className="btn" onClick={() => setDialog('add')}>
      <IconPlus /> Add {METRIC_LABEL[tab].toLowerCase()}
    </button>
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
          {points > 0 && (
            <div className="char-points">
              <IconTrophy />
              <span>
                <b>{points.toLocaleString()}</b> achievement points
              </span>
              {pointsPct != null && (
                <span className="muted">
                  · more than <b className="pct">{pointsPct}%</b> of characters
                </span>
              )}
            </div>
          )}
        </div>
        <div className="char-head-actions">
          {editable &&
            (editing ? (
              <span className="editing-tag">
                <IconEdit /> Editing
              </span>
            ) : (
              <button type="button" className="btn btn-primary" onClick={startEditing}>
                <IconEdit /> Edit
              </button>
            ))}
          {headerActions}
        </div>
      </header>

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

      {editable && !editing && empty.length > 0 && (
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
                  startEditing()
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
                onClick={() => {
                  setTab('bosstiary')
                  startEditing()
                }}
              />
            )}
            {(empty.includes('outfit') || empty.includes('mount')) && (
              <Todo
                icon={<IconShirt />}
                title="Pick your outfits and mounts"
                text="Tick the sprites you own, then mark addons."
                action="Open outfits"
                onClick={() => {
                  setTab(empty.includes('outfit') ? 'outfit' : 'mount')
                  startEditing()
                }}
              />
            )}
            {empty.includes('bestiary') && (
              <Todo
                icon={<IconSkull />}
                title="Mark rare bestiary entries"
                text="No need to tick every rat. Rare creatures are listed first."
                action="Open bestiary"
                onClick={() => {
                  setTab('bestiary')
                  startEditing()
                }}
              />
            )}
          </div>
        </section>
      )}

      <MetricTabs catalog={catalog} selected={tab} onSelect={setTab} character={character} editable={editable} />

      <CategoryPanel
        key={tab}
        catalog={catalog}
        metric={tab}
        character={character}
        editable={editing}
        onToggle={(key, on) => tab !== 'outfit' && toggle(tab, key, on)}
        onOutfit={setOutfit}
        onStep={(key, step) => isCreatureMetric(tab) && changeStep(tab, key, step)}
        actions={tabActions}
      />

      {editing && (
        <div className="edit-bar" role="region" aria-label="Editing">
          <span className="grow">
            <b>Editing</b>
            <span className="muted">
              {' '}
              · {changes ? `${changes} ${changes === 1 ? 'change' : 'changes'}` : 'no changes'}
              <span className="edit-bar-detail">{changes ? ' not saved yet' : ' yet'}</span>
            </span>
          </span>
          <button type="button" className="btn btn-ghost edit-bar-import" onClick={() => setDialog('achievements')}>
            <IconTrophy /> <span>Import from Tibia.com</span>
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => setDraft(null)}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={apply}>
            <IconCheck /> Apply
          </button>
        </div>
      )}

      {editable && (
        <>
          <AchievementImportDialog
            open={dialog === 'achievements'}
            onClose={() => setDialog(null)}
            catalog={catalog}
            character={character}
            onImport={(ids, mounts) => {
              const before = new Set(character.achievement)
              const added = ids.filter((id) => !before.has(id))
              commitAchievements(
                {
                  ...character,
                  achievement: [...character.achievement, ...added],
                  mount: [...new Set([...character.mount, ...mounts])],
                },
                `Added ${added.length} ${added.length === 1 ? 'achievement' : 'achievements'}`,
              )
            }}
          />
          <AddItemsDialog
            open={dialog === 'add'}
            onClose={() => setDialog(null)}
            catalog={catalog}
            metric={tab}
            owned={new Set(tab === 'outfit' ? Object.keys(character.outfit) : character[tab])}
            onAdd={(keys) => addKeys(tab, keys)}
            character={character}
            onTibiaPage={() => {
              setTab('achievement')
              setDialog('achievements')
            }}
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

/** How many entries differ between the saved character and the draft (an addon change counts once). */
function countChanges(a: Character, b: Character): number {
  let n = 0
  for (const m of METRICS) {
    if (m === 'outfit') {
      for (const k of new Set([...Object.keys(a.outfit), ...Object.keys(b.outfit)])) if (a.outfit[k] !== b.outfit[k]) n++
      continue
    }
    const x = new Set(a[m])
    const y = new Set(b[m])
    for (const k of x) if (!y.has(k)) n++
    for (const k of y) if (!x.has(k)) n++
    if (isCreatureMetric(m)) for (const k of x) if (y.has(k) && stepOf(a, m, k) !== stepOf(b, m, k)) n++
  }
  return n
}
