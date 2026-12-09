/**
 * Boss chances: every boss that spawns in the world, with the chance it is killed today on the
 * picked world, when it was last killed there and how often it usually comes back (see
 * `lib/bossChances.ts`). With a character on that world, its bosstiary progress too.
 *
 * A sortable list, as everywhere else on the site: the player picks what to go for.
 */
import { useEffect, useMemo, useState } from 'react'
import { normalizeLookup, STEP_LABEL, STEP_MAX, type Catalog } from '../data/catalog'
import { useCharacters, type Character } from '../data/characters'
import { useBossChances, useWorkerKills } from '../data/bossChances'
import { worldChances, type BossChance } from '../lib/bossChances'
import { lastServerSaveMs, serverParts } from '../lib/creatureChecks'
import { bossStep } from '../lib/progress'
import { SortControl } from './ListControls'
import { CreatureArt } from './LookSprite'
import { fmt, fmtDate, useT } from '../i18n'

type Sort = 'chance' | 'since' | 'respawn' | 'name'
type Prefs = { world: string; sort: Sort; dir: 'asc' | 'desc'; hideDone: boolean }

const PREFS_KEY = 'ttf.bossChances.v1'
const DEFAULT_PREFS: Prefs = { world: '', sort: 'chance', dir: 'desc', hideDone: false }
/** Each sort's natural direction. */
const SORT_DIR: Record<Sort, 'asc' | 'desc'> = { chance: 'desc', since: 'desc', respawn: 'asc', name: 'asc' }

function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    if (raw) return { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<Prefs>) }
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

const pct = (x: number) => (x <= 0 ? '0%' : x < 0.01 ? '<1%' : `${fmt(Math.round(x * 100))}%`)

/** `character`: the one picked on the Tools page; its world is the one shown (else the world below). */
export function BossChances({ catalog, character }: { catalog: Catalog; character: Character | null }) {
  const t = useT()
  const { file, failed } = useBossChances()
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

  const result = useMemo(
    () => (file && world ? worldChances(file, world, today, worker, (name) => catalog.byName.bosstiary.get(normalizeLookup(name))) : null),
    [file, world, today, worker, catalog],
  )

  const rows = useMemo(() => {
    if (!result) return []
    const name = (c: BossChance) => catalog.index.bosstiary.get(c.key)?.name ?? c.key
    const done = (c: BossChance) => !!character && (bossStep(character, c.key) ?? -1) >= STEP_MAX.bosstiary
    const list = result.chances.filter((c) => !(prefs.hideDone && done(c)))
    const by: Record<Sort, (a: BossChance, b: BossChance) => number> = {
      chance: (a, b) => a.chance - b.chance,
      since: (a, b) => (a.daysSince ?? Infinity) - (b.daysSince ?? Infinity),
      respawn: (a, b) => a.respawn.window[1] - b.respawn.window[1],
      name: (a, b) => name(a).localeCompare(name(b)),
    }
    const sign = prefs.dir === 'asc' ? 1 : -1
    return list.sort((a, b) => sign * by[prefs.sort](a, b) || name(a).localeCompare(name(b)))
  }, [result, catalog, character, prefs.hideDone, prefs.sort, prefs.dir])

  if (failed) return <p className="muted">{t('bossCh.failed')}</p>
  if (!file) return <p className="muted">{t('common.loading')}</p>

  const dateText = (d: string) => fmtDate(`${d}T12:00:00Z`, { month: 'short', day: 'numeric' })
  const sinceText = (c: BossChance) =>
    c.daysSince == null ? t('bossCh.notInYear') : t('bossCh.daysAgo', { n: c.daysSince, date: dateText(c.lastKill!) })
  const sorts: { value: Sort; label: string }[] = [
    { value: 'chance', label: t('bossCh.sortChance') },
    { value: 'since', label: t('bossCh.sortSince') },
    { value: 'respawn', label: t('bossCh.sortRespawn') },
    { value: 'name', label: t('bossCh.sortName') },
  ]

  return (
    <section className="card card-pad stack gap-12 boss-chances">
      <p className="muted small">{t('bossCh.intro')}</p>
      <div className="row gap-8 wrap" style={{ alignItems: 'flex-end' }}>
        <label className="field" style={{ flex: '1 1 140px' }}>
          <span className="field-label">{t('char.world')}</span>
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
      <div className="row gap-8 wrap" style={{ alignItems: 'center' }}>
        <SortControl
          value={prefs.sort}
          options={sorts}
          primary={3}
          onChange={(sort) => update({ sort, dir: SORT_DIR[sort] })}
          dir={prefs.dir}
          onFlip={() => update({ dir: prefs.dir === 'asc' ? 'desc' : 'asc' })}
        />
        {character && (
          <label className="row gap-4 small">
            <input type="checkbox" checked={prefs.hideDone} onChange={(e) => update({ hideDone: e.target.checked })} />
            {t('bossCh.hideDone')}
          </label>
        )}
      </div>
      <table className="boost-table boss-table">
        <thead>
          <tr>
            <th>{t('boostHist.boss')}</th>
            <th className="num">{t('bossCh.chance')}</th>
            <th>{t('bossCh.lastKill')}</th>
            <th>{t('bossCh.respawn')}</th>
            {character && <th>{character.name}</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => {
            const entry = catalog.index.bosstiary.get(c.key)
            const step = character ? bossStep(character, c.key) : null
            const [lo, mid, hi] = c.respawn.window
            return (
              <tr key={c.key} className={`boss-${c.phase}`}>
                <td>
                  <span className="boost-cell">
                    <span className="plan-sprite small-sprite">{entry ? <CreatureArt metric="bosstiary" entry={entry} /> : null}</span>
                    {entry?.name ?? c.key}
                  </span>
                </td>
                <td className="num">
                  <b>{pct(c.chance)}</b>
                </td>
                <td className="small">
                  {sinceText(c)}
                  {c.phase === 'late' && <span className="muted"> · {t('bossCh.late')}</span>}
                </td>
                <td className="small muted" title={t('bossCh.respawnHint', { n: fmt(c.respawn.n) })}>
                  {lo === hi ? t('bossCh.every', { n: mid }) : t('bossCh.everyRange', { lo, hi, mid })}
                </td>
                {character && <td className="small">{step == null ? t('hunt.notStarted') : STEP_LABEL.bosstiary[step]}</td>}
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="muted small">
        {t('bossCh.asOf', { date: dateText(result!.asOf) })}{' '}
        <a href="https://github.com/tibiamaps/tibia-kill-stats" target="_blank" rel="noreferrer">
          tibiamaps/tibia-kill-stats
        </a>
      </p>
    </section>
  )
}
