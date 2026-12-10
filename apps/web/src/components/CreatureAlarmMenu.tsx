/**
 * The top bar's creature alarms: a bell that shows how many are on, and a compact summary of
 * what's active with a link to the creature checker to configure them. The alarms keep sounding
 * wherever you are (see `data/creatureChecker`).
 */
import { useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useCreatureChecker } from '../data/creatureChecker'
import { useNotifications } from '../data/notifications'
import { useT } from '../i18n'
import { useDismiss } from './ui'
import { IconBell, IconBellOff } from './icons'
import { AlarmStatus, countdown, orderChecks, timeFmt } from './CreatureCheckerControls'
import { PauseButton } from './PauseButton'

export function CreatureAlarmMenu() {
  const c = useCreatureChecker()
  const n = useNotifications()
  const t = useT()
  const locked = c.locked || n.raidLocked
  const raidChars = n.raids.filter((r) => r.mode !== 'off').length
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const panelId = useId()
  useDismiss(open, ref, () => setOpen(false))

  const active = orderChecks(c.plan.checks, c.alarms).filter(({ check }) => c.alarms.has(check.id))
  const next = active[0]
  const label = c.alarmOn ? t('alarms.buttonOn', { n: c.alarmCount }) : t('alarms.button')
  const classes = ['btn', 'btn-ghost', 'btn-sm', 'alarm-trigger']
  if (!next) classes.push('btn-icon')
  if (c.alarmOn || n.raidAlarmOn) classes.push('alarm-trigger-on')
  if (locked) classes.push('alarm-trigger-locked')

  return (
    <div className="menu alarm-menu" ref={ref}>
      <button
        type="button"
        className={classes.join(' ')}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={label}
        title={locked ? `${label} · ${t('tools.hintLocked')}` : label}
        onClick={() => setOpen((o) => !o)}
      >
        {next && <span className="alarm-next num">{countdown(next.nextMs - c.now)}</span>}
        {c.alarmOn || n.raidAlarmOn ? <IconBell /> : <IconBellOff />}
        {c.alarmCount > 1 && <span className="alarm-count num">{c.alarmCount}</span>}
      </button>
      {open && (
        <div className="alarm-pop" id={panelId} role="dialog" aria-label={t('alarms.title')}>
          <div className="alarm-pop-head">
            <b>{t('alarms.title')}</b>
            <AlarmStatus />
          </div>
          {active.length > 0 ? (
            <ul className="alarm-list num">
              {active.map(({ check, nextMs }) => (
                <li key={check.id} className="alarmed">
                  <span className="grow min-0">
                    <span className="alarm-check-name">{check.name}</span>
                    <span className="muted small alarm-check-next">{t('tools.nextAt', { time: timeFmt.format(nextMs) })}</span>
                  </span>
                  <span className="alarm-check-count">{countdown(nextMs - c.now)}</span>
                  <button
                    type="button"
                    className="btn btn-icon btn-sm bell-btn bell-on"
                    aria-pressed={true}
                    aria-label={t('tools.alarmFor', { name: check.name })}
                    title={t('tools.bellOff')}
                    onClick={() => c.toggleAlarm(check.id)}
                  >
                    <IconBell />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small m-0">
              {t('alarms.empty')}
            </p>
          )}
          {n.raidWatching && (
            <div className="row gap-8 items-center">
              <span className="small grow min-0">
                {n.raidAlarmOn ? (
                  <>
                    <span className="live-dot" aria-hidden /> {t('alarms.raidOn', { n: raidChars })}
                  </>
                ) : (
                  t('notif.paused')
                )}
              </span>
              <PauseButton kind="raid" />
            </div>
          )}
          {locked && (
            <p className="field-hint m-0">
              {t('tools.hintLocked')}
            </p>
          )}
          <Link to="/account#notifications" className="alarm-open" onClick={() => setOpen(false)}>
            {t('alarms.settings')}
          </Link>
        </div>
      )}
    </div>
  )
}
