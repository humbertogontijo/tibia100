/**
 * The creature checker's controls, shared by the Tools page and the top bar's alarm menu: the
 * server boot (world, boot time, Bewitched), the alarm's status, and its sound settings. They all
 * read and write the site-wide settings in `data/creatureChecker`.
 */
import { ALARM_SOUNDS, previewAlarm, type AlarmSound } from '../lib/alarm'
import { formatBootTime, lastServerSaveMs, parseBootTime, type ScheduledCheck } from '../lib/creatureChecks'
import { useCreatureChecker } from '../data/creatureChecker'
import { RAID_ALARM_MODES, type RaidAlarmMode } from '../lib/raidAlarm'
import type { MessageKey } from '../i18n'
import { locale, useT } from '../i18n'
import { ObserverHint } from '../observer/ObserverPromo'

export const LEAD_OPTIONS = [
  [0, 'tools.lead0'],
  [30, 'tools.lead30'],
  [60, 'tools.lead60'],
  [120, 'tools.lead120'],
] as const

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

/** How many alarms are on, and a button to turn them all off. */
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
        ) : (
          t('tools.off')
        )}
      </span>
      {c.alarmOn && (
        <button type="button" className="btn btn-sm btn-ghost" onClick={c.allAlarmsOff}>
          {t('tools.allOff')}
        </button>
      )}
    </div>
  )
}

/** The alarm's sound, lead, repeats and volume, with a preview. The hint says what is needed. */
export function AlarmSoundSettings() {
  const c = useCreatureChecker()
  const t = useT()
  const { prefs, update } = c
  return (
    <>
      <div className="checker-alarm-grid">
        <label className="field">
          <span className="field-label">{t('tools.sound')}</span>
          <select className="select" value={prefs.sound} onChange={(e) => update({ sound: e.target.value as AlarmSound })}>
            {Object.entries(ALARM_SOUNDS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field-label">{t('tools.when')}</span>
          <select className="select" value={prefs.lead} onChange={(e) => update({ lead: Number(e.target.value) })}>
            {LEAD_OPTIONS.map(([v, l]) => (
              <option key={v} value={v}>
                {t(l)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field-label">{t('tools.repeat')}</span>
          <select className="select" value={prefs.repeats} onChange={(e) => update({ repeats: Number(e.target.value) })}>
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n === 1 ? t('tools.once') : t('tools.times', { n })}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field-label num">{t('tools.volume', { n: prefs.volume })}</span>
          <input
            type="range"
            min={0}
            max={100}
            value={prefs.volume}
            onChange={(e) => update({ volume: Number(e.target.value) })}
          />
        </label>
      </div>
      <div className="checker-alarm-foot">
        <p className="field-hint">
          {!c.alarmOn ? t('tools.hintOff') : c.locked ? t('tools.hintLocked') : t('tools.hintOn')}
        </p>
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => previewAlarm(c.settings)}>
          {t('tools.preview')}
        </button>
      </div>
    </>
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

const RAID_MODE_LABEL: Record<RaidAlarmMode, MessageKey> = {
  off: 'tools.raidOff',
  missing: 'tools.raidMissing',
  all: 'tools.raidAll',
}

/**
 * The raid alarm: which raids on the world sound (Observer reports them), and the ones on now
 * with what each may bring. Uses the creature alarm's sound settings.
 */
export function RaidAlarmSettings() {
  const c = useCreatureChecker()
  const t = useT()
  const { world } = c
  const name = c.raidCharacterName
  return (
    <>
      <label className="field">
        <span className="field-label">{t('tools.raidWhich')}</span>
        <select
          className="select"
          value={c.prefs.raidAlarm}
          disabled={!c.observerLinked}
          onChange={(e) => c.setRaidAlarm(e.target.value as RaidAlarmMode)}
        >
          {RAID_ALARM_MODES.map((m) => (
            <option key={m} value={m}>
              {m === 'missing' && name ? t('tools.raidMissingName', { name }) : t(RAID_MODE_LABEL[m])}
            </option>
          ))}
        </select>
      </label>
      <ObserverHint id="checker-raids">{t('tools.raidLink')}</ObserverHint>
      {c.observerLinked && world && !c.raidsWatched && <p className="field-hint">{t('tools.raidUnwatched', { world })}</p>}
      {c.observerLinked && world && (
        <ul className="raid-alarm-list">
          {c.raids.length === 0 && <li className="muted small">{t('tools.raidNone', { world })}</li>}
          {c.raids.map(({ item, offers, missing }) => (
            <li key={item.key} className={missing ? 'has' : undefined}>
              <span className="grow min-0">
                <b>{item.detail || item.title}</b>{' '}
                <span className="muted small">
                  {item.startsAt ? t('world.starts', { time: shortTimeFmt.format(Date.parse(item.startsAt)) }) : item.title}
                </span>
                {offers.length > 0 && (
                  <span className="small raid-alarm-offers">
                    {offers
                      .filter((o) => !o.owned)
                      .map((o) => o.name)
                      .join(', ') || t('world.allHave', { n: offers.length })}
                  </span>
                )}
              </span>
              {missing > 0 && <span className="raid-alarm-gain num">+{missing}</span>}
            </li>
          ))}
        </ul>
      )}
      <p className="field-hint">
        {c.raidAlarmOn ? (c.locked ? t('tools.hintLocked') : t('tools.raidHintOn', { world })) : t('tools.raidHintOff')}
      </p>
    </>
  )
}
