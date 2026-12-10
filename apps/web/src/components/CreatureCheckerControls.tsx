/**
 * The creature checker's controls, shared by the Tools page and the top bar's alarm menu: the
 * server boot (world, boot time, Bewitched) and the alarm's status. They read and write the
 * site-wide settings in `data/creatureChecker`; the alarm's sound is a notification setting
 * (`NotificationSettings`).
 */
import { formatBootTime, lastServerSaveMs, parseBootTime, type ScheduledCheck } from '../lib/creatureChecks'
import { useCreatureChecker } from '../data/creatureChecker'
import { locale, useT } from '../i18n'
import { ObserverHint } from '../observer/ObserverPromo'
import { PauseButton } from './PauseButton'

export const timeFmt = {
  format: (ms: number) => new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
}
export const shortTimeFmt = {
  format: (ms: number) => new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }),
}

export function countdown(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

/** The ones with the bell on first (what you're waiting on), then the soonest. */
export function orderChecks(checks: ScheduledCheck[], alarms: ReadonlySet<string>): ScheduledCheck[] {
  return [...checks].sort((a, b) => Number(alarms.has(b.check.id)) - Number(alarms.has(a.check.id)) || a.nextMs - b.nextMs)
}

/** How many alarms are on, a button to turn them all off, and whether they are paused. */
export function AlarmStatus() {
  const c = useCreatureChecker()
  const t = useT()
  return (
    // Fixed height (a small button's) so nothing shifts when the button comes and goes.
    <div className="row gap-8 alarm-head-status">
      <span className={`alarm-status ${c.alarmOn ? 'alarm-live' : 'muted'}`} role="status">
        {c.alarmOn ? (
          <>
            <span className="live-dot" aria-hidden /> {t('tools.onFor', { n: c.alarmCount })}
          </>
        ) : c.paused ? (
          t('notif.paused')
        ) : (
          t('tools.off')
        )}
      </span>
      {c.alarmCount > 0 && (
        <>
          <button type="button" className="btn btn-sm btn-ghost" onClick={c.allAlarmsOff}>
            {t('tools.allOff')}
          </button>
          <PauseButton kind="creature" />
        </>
      )}
    </div>
  )
}

/** The server boot the checks count from: the world, the boot time, and Bewitched. */
export function ServerBootSettings() {
  const c = useCreatureChecker()
  const t = useT()
  const { update, world, worldLocked, myWorlds, allWorlds, saveData, saveLoading, boot, auto, detected, setManualBoot, now, plan } = c
  const { observerBewitched, bewitchedRun, bewitched, autoBewitched } = c
  const bootText = formatBootTime(boot)
  const bootLocal = timeFmt.format(plan.anchorMs)
  const bootHint = (() => {
    if (!auto) return t('tools.usingSet')
    if (!world) return t('tools.pickWorld')
    if (detected) return t('tools.firstSeen', { world, time: timeFmt.format(detected.toMs) })
    const currentCycle = saveData && Date.parse(saveData.serverSaveAt) === lastServerSaveMs(now)
    if (saveLoading) return t('tools.loadingBoot')
    if (currentCycle && !(world in saveData.worlds)) return t('tools.noBootWorld', { world })
    if (currentCycle) return t('tools.waiting', { world })
    return t('tools.noBoot')
  })()

  return (
    <>
      <div className="row gap-8 wrap items-end">
        <label className="field field-grow" title={worldLocked ? t('tools.worldLocked') : undefined}>
          <span className="field-label">{t('char.world')}</span>
          <select className="select" value={world} disabled={worldLocked} onChange={(e) => update({ world: e.target.value, bootMode: 'auto' })}>
            {!world && <option value="">{t('tools.chooseWorld')}</option>}
            {myWorlds.length > 0 && (
              <optgroup label={t('tools.yourChars')}>
                {myWorlds.map((w) => (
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
              {world && !myWorlds.includes(world) && !allWorlds.includes(world) && <option value={world}>{world}</option>}
            </optgroup>
          </select>
        </label>
        <label className="field field-grow">
          <span className="field-label">{t('tools.bootTime')}</span>
          <input
            className="input num"
            type="time"
            step={1}
            value={bootText}
            onChange={(e) => {
              const b = e.target.value && parseBootTime(e.target.value)
              if (b) setManualBoot(b)
            }}
          />
        </label>
      </div>
      {!auto && (
        <div className="row gap-8 wrap">
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => update({ bootMode: 'auto' })}>
            {t('tools.useDetected')}
          </button>
        </div>
      )}
      <p className="field-hint">
        {bootHint}
        {!(auto && detected) && ` ${t('tools.lastBoot', { time: bootLocal })}`}
      </p>
      <label className="toggle">
        <input type="checkbox" checked={bewitched} disabled={autoBewitched} onChange={(e) => update({ bewitched: e.target.checked })} />
        <span>
          {t('tools.bewitched')}{' '}
          <span className="muted">
            {observerBewitched
              ? t('tools.bewObserver')
              : bewitchedRun
                ? t('tools.bewSeason', {
                    end: new Intl.DateTimeFormat(locale(), { month: 'long', day: 'numeric' }).format(bewitchedRun.endMs),
                  })
                : t('tools.bewAdds')}
          </span>
        </span>
      </label>
      <ObserverHint id="checker-bewitched">{t('tools.bewHint')}</ObserverHint>
    </>
  )
}
