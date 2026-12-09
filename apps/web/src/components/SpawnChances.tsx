/**
 * Spawn chances: every boss and rare creature that spawns in the world, with the chance it is killed today on the
 * picked world, when it was last killed there and how often it usually comes back (see
 * `lib/spawnChances.ts`). With a character on that world, its bosstiary progress too.
 *
 * A sortable list, as everywhere else on the site: the player picks what to go for.
 */
import { useEffect, useMemo, useState } from 'react'
import type { Catalog } from '../data/catalog'
import { hasComplete, useCharacters, type Character } from '../data/characters'
import { LIST_SCOPE, PREFS_KEY, useSpawnChances, useWorkerKills } from '../data/spawnChances'
import { worldChances, type SpawnChance } from '../lib/spawnChances'
import { lastServerSaveMs, serverParts } from '../lib/creatureChecks'
import { ListBar } from './ListControls'
import { useListView } from './useListView'
import { CreatureArt } from './LookSprite'
import { SpawnChanceDialog, creatureMetric, pct, progressOf } from './SpawnChanceDialog'
import { StepBar } from './ui'
import { fmt, fmtDate, useT } from '../i18n'

type Sort = 'chance' | 'since' | 'respawn' | 'name'
/** The world picked (the sort is kept with every other list's, by `useListView`). */
type Prefs = { world: string }

const DEFAULT_PREFS: Prefs = { world: '' }

function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    if (raw) return { world: (JSON.parse(raw) as Partial<Prefs>).world ?? '' }
  } catch {
    /* storage unavailable */
  }
  return DEFAULT_PREFS
}

function savePrefs(p: Prefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(p))
  } catch {
    /* storage unavailable */
  }
}

/** The server day (it starts at server save) of an instant, `YYYY-MM-DD`. */
function serverDay(ms: number): string {
  const p = serverParts(lastServerSaveMs(ms))
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`
}

/** `character`: the one picked on the Tools page; its world is the one shown (else the world below). */
export function SpawnChances({ catalog, character }: { catalog: Catalog; character: Character | null }) {
  const t = useT()
  const { file, failed } = useSpawnChances()
  const characters = useCharacters()
  const [prefs, setPrefs] = useState(loadPrefs)
  const update = (p: Partial<Prefs>) =>
    setPrefs((prev) => {
      const next = { ...prev, ...p }
      savePrefs(next)
      return next
    })

  const myWorlds = useMemo(() => [...new Set(characters.map((c) => c.world.trim()).filter(Boolean))].sort(), [characters])
  const allWorlds = useMemo(() => Object.keys(file?.lastKill ?? {}).sort(), [file])
  const charWorld = character?.world.trim() ?? ''
  const world = charWorld || prefs.world || myWorlds.find((w) => allWorlds.includes(w)) || allWorlds[0] || ''
  const worker = useWorkerKills(world)

  // The server day rolls over at server save; re-render then.
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(id)
  }, [])
  const today = serverDay(now)

  const result = useMemo(() => (file && world ? worldChances(file, world, today, worker, (race) => file.races[race]) : null), [file, world, today, worker])

  const name = (c: SpawnChance) => file?.names[c.key] ?? c.key
  const byName = (a: SpawnChance, b: SpawnChance) => name(a).localeCompare(name(b))
  const list = useListView<SpawnChance, Sort>(result?.chances ?? [], {
    scope: LIST_SCOPE,
    sorts: {
      chance: { label: t('spawnCh.sortChance'), dir: 'desc', compare: (a, b) => a.chance - b.chance },
      since: { label: t('spawnCh.sortSince'), dir: 'desc', compare: (a, b) => (a.daysSince ?? Infinity) - (b.daysSince ?? Infinity) },
      respawn: { label: t('spawnCh.sortRespawn'), dir: 'asc', compare: (a, b) => a.respawn.window[1] - b.respawn.window[1] },
      name: { label: t('spawnCh.sortName'), dir: 'asc', compare: byName },
    },
    defaultSort: 'chance',
    // Every sort is a button, so there is no "More" dropdown.
    primary: 4,
    tieBreak: byName,
    search: name,
    filters: {
      ...(character && {
        hideDone: {
          kind: 'check' as const,
          label: t('spawnCh.hideDone'),
          // Done: a boss at Mastery, a rare creature's bestiary entry complete.
          match: (c: SpawnChance) => {
            const metric = creatureMetric(catalog, c.key)
            return !metric || !hasComplete(character, metric, c.key)
          },
        },
      }),
    },
  })
  const rows = list.items
  // The boss opened in the statistics dialog (kept by key, so it follows the day and world rolling over).
  const [openKey, setOpenKey] = useState<string | null>(null)
  const opened = openKey ? (result?.chances.find((c) => c.key === openKey) ?? null) : null

  if (failed) return <p className="muted">{t('spawnCh.failed')}</p>
  if (!file) return <p className="muted">{t('common.loading')}</p>

  const dateText = (d: string) => fmtDate(`${d}T12:00:00Z`, { month: 'short', day: 'numeric' })
  const sinceText = (c: SpawnChance) =>
    c.daysSince == null ? t('spawnCh.notInYear') : t('spawnCh.daysAgo', { n: c.daysSince, date: dateText(c.lastKill!) })

  return (
    <section className="card card-pad stack gap-12 spawn-chances">
      <p className="muted small">{t('spawnCh.intro')}</p>
      <div className="row gap-8 wrap">
        <label className="filter-select" title={charWorld ? t('tools.worldLocked') : undefined}>
          <span>{t('char.world')}</span>
          <select className="select" value={world} disabled={!!charWorld} onChange={(e) => update({ world: e.target.value })}>
            {charWorld && !allWorlds.includes(charWorld) && <option value={charWorld}>{charWorld}</option>}
            {myWorlds.some((w) => allWorlds.includes(w)) && (
              <optgroup label={t('tools.yourChars')}>
                {myWorlds
                  .filter((w) => allWorlds.includes(w))
                  .map((w) => (
                    <option key={w} value={w}>
                      {w}
                    </option>
                  ))}
              </optgroup>
            )}
            <optgroup label={t('tools.allWorlds')}>
              {allWorlds
                .filter((w) => !myWorlds.includes(w))
                .map((w) => (
                  <option key={w} value={w}>
                    {w}
                  </option>
                ))}
            </optgroup>
          </select>
        </label>
      </div>
      <ListBar
        list={list}
        search={{ label: t('spawnCh.search', { n: result?.chances.length ?? 0 }), placeholder: t('spawnCh.search', { n: result?.chances.length ?? 0 }) }}
        count={(n) => t('spawnCh.bossesN', { n })}
      />
      <table className="boost-table spawn-table">
        <thead>
          <tr>
            <th>{t('spawnCh.creature')}</th>
            <th className="num">{t('spawnCh.chance')}</th>
            <th>{t('spawnCh.lastKill')}</th>
            <th>{t('spawnCh.respawn')}</th>
            {character && <th>{t('ui.progress')}</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => {
            // A bosstiary creature has its bosstiary sprite; a rare bestiary one its bestiary sprite.
            const boss = catalog.index.bosstiary.get(c.key)
            const entry = boss ?? catalog.index.bestiary.get(c.key)
            const [lo, mid, hi] = c.respawn.window
            return (
              <tr key={c.key} className={`spawn-${c.phase} spawn-row`} onClick={() => setOpenKey(c.key)}>
                <td>
                  <span className="boost-cell">
                    <span className="plan-sprite small-sprite">
                      {/* World spawns neither cyclopedia lists still have a look, under their own key. */}
                      <CreatureArt metric={boss || !entry ? 'bosstiary' : 'bestiary'} entry={entry ?? { key: c.key, name: name(c) }} />
                    </span>
                    <button type="button" className="spawn-name" aria-label={t('spawnCh.open', { name: name(c) })}>
                      {name(c)}
                    </button>
                  </span>
                </td>
                <td className="num">
                  <b>{pct(c.chance)}</b>
                </td>
                <td className="small">
                  {sinceText(c)}
                  {c.phase === 'late' && <span className="muted"> · {t('spawnCh.late')}</span>}
                </td>
                <td className="small muted" title={t('spawnCh.respawnHint', { n: fmt(c.respawn.n) })}>
                  {lo === hi ? t('spawnCh.every', { n: mid }) : t('spawnCh.everyRange', { lo, hi, mid })}
                </td>
                {character && (
                  <td className="spawn-progress-cell">
                    <ProgressCell catalog={catalog} character={character} creatureKey={c.key} />
                  </td>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
      <SpawnChanceDialog
        chance={opened}
        name={opened ? name(opened) : ''}
        world={world}
        today={today}
        file={file}
        catalog={catalog}
        character={character}
        onClose={() => setOpenKey(null)}
      />
      {!rows.length && <p className="muted small">{t('filter.nothingMatches')}</p>}
      <p className="muted small">
        {t('spawnCh.asOf', { date: dateText(result!.asOf) })}{' '}
        <span>tibiamaps/tibia-kill-stats</span>
      </p>
    </section>
  )
}

/** The character's step on a creature, in its row. */
function ProgressCell({ catalog, character, creatureKey }: { catalog: Catalog; character: Character; creatureKey: string }) {
  const t = useT()
  const p = progressOf(catalog, character, creatureKey)
  if (!p) return null
  if (p.listed && p.step == null) return <span className="step-unknown">{t('spawnCh.stepUnknown')}</span>
  return <StepBar metric={p.metric} step={p.step} />
}
