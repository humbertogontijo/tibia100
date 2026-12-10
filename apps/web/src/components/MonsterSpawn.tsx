/**
 * A world-spawning monster's spawn statistics, as a section of its details (`EntryDetails`): its
 * chance today and over the next days on a world, how many days usually pass between its kills
 * (every world, last year), and how it stands on the other worlds. Without a world, only the last
 * two. Nothing for a monster the kill statistics don't track (`spawn-chances.json`).
 */
import { useMemo, useState } from 'react'
import type { SpawnChancesFile, SpawnRespawn } from '@tibia100/shared/siteData'
import { acrossWorlds, forecast, gapShares, worldChances, type SpawnChance } from '../lib/spawnChances'
import { useRecentKills, useServerDay, useSpawnChances } from '../data/spawnChances'
import { useWorlds } from '../data/worlds'
import { fmt, fmtDate, useT } from '../i18n'

export const pct = (x: number) => (x <= 0 ? '0%' : x < 0.01 ? '<1%' : x > 0.99 && x < 1 ? '>99%' : `${fmt(Math.round(x * 100))}%`)

const DAY = 86_400_000
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10)
const dateText = (d: string) => fmtDate(`${d}T12:00:00Z`, { month: 'short', day: 'numeric' })

/** `world`: the one to give today's chance on (a character's, or the one the tool picked). */
export function MonsterSpawn({ monsterKey, world }: { monsterKey: string; world?: string }) {
  const t = useT()
  const { file } = useSpawnChances()
  const today = useServerDay()
  const w = world?.trim() ?? ''
  const recent = useRecentKills(w, file)
  const chance = useMemo(
    () =>
      file && w && file.monsters[monsterKey]
        ? (worldChances(file, w, today, recent, (race) => file.races[race]).chances.find((c) => c.key === monsterKey) ?? null)
        : null,
    [file, w, today, recent, monsterKey],
  )
  const respawn = file?.monsters[monsterKey]
  if (!file || !respawn) return null

  return (
    <section>
      <h3 className="details-h">{w ? t('spawnCh.title', { world: w }) : t('spawnCh.titleAll')}</h3>
      <div className="stack gap-16 spawn-detail">
        {chance && <Today c={chance} />}
        <GapChart respawn={respawn} daysSince={chance?.daysSince ?? null} />
        {chance && <NextDays c={chance} today={today} />}
        <Worlds keyName={monsterKey} world={w} today={today} file={file} />
      </div>
    </section>
  )
}

function Today({ c }: { c: SpawnChance }) {
  const t = useT()
  const [lo, mid, hi] = c.respawn.window
  const within = useMemo(() => forecast(c, 7).at(-1)!.within, [c])
  const since =
    c.daysSince == null ? t('spawnCh.notInYear') : t('spawnCh.daysAgo', { n: c.daysSince, date: dateText(c.lastKill!) })
  return (
    <div className="spawn-stats">
      <Stat label={t('spawnCh.chance')} value={pct(c.chance)} note={t(`spawnCh.phase.${c.phase}`)} />
      <Stat label={t('spawnCh.within7')} value={pct(within)} />
      <Stat label={t('spawnCh.lastKill')} value={since} small />
      <Stat
        label={t('spawnCh.respawn')}
        value={lo === hi ? t('spawnCh.every', { n: mid }) : t('spawnCh.everyRange', { lo, hi, mid })}
        small
      />
    </div>
  )
}

function NextDays({ c, today }: { c: SpawnChance; today: string }) {
  const t = useT()
  const days = useMemo(() => forecast(c, 7), [c])
  return (
    <section className="stack gap-8">
      <h4 className="spawn-detail-h">{t('spawnCh.nextDays')}</h4>
      <table className="boost-table spawn-forecast">
        <thead>
          <tr>
            <th>{t('spawnCh.day')}</th>
            <th className="num">{t('spawnCh.thatDay')}</th>
            <th className="num">{t('spawnCh.byThen')}</th>
          </tr>
        </thead>
        <tbody>
          {days.map((d) => (
            <tr key={d.day}>
              <td>{d.day === 0 ? `${t('spawnCh.today')} · ${dateText(today)}` : dateText(addDays(today, d.day))}</td>
              <td className="num">
                <span className="spawn-meter" style={{ '--meter': `${Math.round(d.chance * 100)}%` } as React.CSSProperties} />
                {pct(d.chance)}
              </td>
              <td className="num">
                <b>{pct(d.within)}</b>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted small">{t('spawnCh.nextHint')}</p>
    </section>
  )
}

function Stat({ label, value, note, small }: { label: string; value: string; note?: string; small?: boolean }) {
  return (
    <div className="spawn-stat">
      <span className="spawn-stat-label">{label}</span>
      <span className={small ? 'spawn-stat-value small' : 'spawn-stat-value'}>{value}</span>
      {note && <span className="muted small">{note}</span>}
    </div>
  )
}

/** The share of gaps of each length, the usual window shaded and today (on a world) marked. */
function GapChart({ respawn, daysSince }: { respawn: SpawnRespawn; daysSince: number | null }) {
  const t = useT()
  const [lo, mid, hi] = respawn.window
  const span = Math.min(180, Math.max(10, Math.ceil(hi * 1.3), (daysSince ?? 0) + 2))
  const shares = useMemo(() => gapShares(respawn, span), [respawn, span])
  const top = Math.max(...shares, 0.001)
  const [hover, setHover] = useState<number | null>(null)

  const W = 600
  const H = 120
  const bw = W / span
  const gap = bw > 6 ? 2 : bw > 3 ? 1 : 0
  const x = (d: number) => ((d - 1) / span) * 100
  const ticks = [...new Set([1, lo, mid, hi, span])].filter((d) => d >= 1 && d <= span)
  const todayIn = daysSince != null && daysSince <= span

  return (
    <section className="stack gap-8">
      <h4 className="spawn-detail-h">{t('spawnCh.gapsTitle')}</h4>
      <div className="spawn-chart" onMouseLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={t('spawnCh.gapsTitle')}>
          <rect className="spawn-chart-band" x={(lo - 1) * bw} y={0} width={(hi - lo + 1) * bw} height={H} />
          {shares.map((s, i) => {
            const h = (s / top) * (H - 4)
            return (
              <g key={i} onMouseEnter={() => setHover(i + 1)}>
                <rect className="spawn-chart-hit" x={i * bw} y={0} width={bw} height={H} />
                {s > 0 && (
                  <rect
                    className={hover === i + 1 ? 'spawn-chart-bar on' : 'spawn-chart-bar'}
                    x={i * bw + gap / 2}
                    y={H - h}
                    width={Math.max(0.5, bw - gap)}
                    height={h}
                    rx={Math.min(2, (bw - gap) / 2)}
                  />
                )}
                <title>{t('spawnCh.gapBar', { n: i + 1, p: pct(s) })}</title>
              </g>
            )
          })}
          {todayIn && <line className="spawn-chart-today" x1={(daysSince - 0.5) * bw} x2={(daysSince - 0.5) * bw} y1={0} y2={H} />}
        </svg>
        {todayIn && (
          <span className="spawn-chart-today-label" style={{ left: `${x(daysSince) + 50 / span}%` }}>
            {t('spawnCh.today')}
          </span>
        )}
        <div className="spawn-chart-axis">
          {ticks.map((d) => (
            <span key={d} style={{ left: `${x(d) + 50 / span}%` }}>
              {d}
            </span>
          ))}
        </div>
      </div>
      <p className="muted small">
        {hover != null
          ? t('spawnCh.gapBar', { n: hover, p: pct(shares[hover - 1]) })
          : `${t('spawnCh.daysAxis')} · ${t('spawnCh.gapsHint', { n: fmt(respawn.n) })}`}
      </p>
    </section>
  )
}

/** How many worlds killed it in the year, and where (besides `world`) it's likeliest today. */
function Worlds({ keyName, world, today, file }: { keyName: string; world: string; today: string; file: SpawnChancesFile }) {
  const t = useT()
  const worlds = useWorlds()
  const all = useMemo(() => acrossWorlds(file, keyName, today, worlds), [file, keyName, today, worlds])
  const killed = all.filter((w) => w.chance.lastKill != null).length
  const best = all
    .filter((w) => w.world !== world && w.chance.lastKill != null)
    .sort((a, b) => b.chance.chance - a.chance.chance || a.world.localeCompare(b.world))
    .slice(0, 5)
  if (!all.length) return null
  return (
    <section className="stack gap-8">
      <h4 className="spawn-detail-h">{t(world ? 'spawnCh.worlds' : 'spawnCh.allWorlds')}</h4>
      <p className="small">{t('spawnCh.killedOn', { n: killed, total: all.length })}</p>
      {best.length > 0 && (
        <>
          <p className="muted small">{t('spawnCh.bestWorlds')}</p>
          <table className="boost-table spawn-forecast">
            <tbody>
              {best.map(({ world: w, chance: wc }) => (
                <tr key={w}>
                  <td>{w}</td>
                  <td className="small muted">{t('spawnCh.daysAgo', { n: wc.daysSince!, date: dateText(wc.lastKill!) })}</td>
                  <td className="num">
                    <b>{pct(wc.chance)}</b>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <p className="muted small">{t('spawnCh.worldsHint', { date: dateText(addDays(file.asOf, -1)) })}</p>
    </section>
  )
}
