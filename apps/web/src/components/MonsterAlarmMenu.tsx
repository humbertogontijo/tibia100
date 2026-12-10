/**
 * The top bar's notifications: a bell that shows how many monster alarms are on and how many
 * notifications are unread, and a compact summary: what sounded lately (each one opens Today for a
 * character on its world), the monster alarms and the raid alarms, with a link to their settings.
 * The alarms keep sounding wherever you are (see `data/monsterChecker`, `data/notifications`).
 */
import { useId, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMonsterChecker } from '../data/monsterChecker'
import { setActiveCharacter, useActiveCharacter, useCharacters } from '../data/characters'
import { useNotifications } from '../data/notifications'
import type { NotificationEntry } from '../lib/notificationLog'
import { relTime } from '../observer/WorldNow'
import { useT } from '../i18n'
import { useDismiss } from './ui'
import { IconBell, IconBellOff } from './icons'
import { countdown, orderChecks, timeFmt } from './MonsterCheckerControls'
import { KindActions, KindStatus } from './KindStatus'
import { RAID_MODE_LABEL } from './NotificationSettings'

export function MonsterAlarmMenu() {
  const c = useMonsterChecker()
  const n = useNotifications()
  const t = useT()
  const locked = c.locked || n.raidLocked
  const raidsOn = n.raids.filter((r) => r.mode !== 'off')
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const panelId = useId()
  useDismiss(open, ref, () => setOpen(false))

  const active = orderChecks(c.plan.checks, c.alarms).filter(({ check }) => c.alarms.has(check.id))
  const next = active[0]
  const alarmsLabel = c.alarmOn ? t('alarms.buttonOn', { n: c.alarmCount }) : t('alarms.button')
  const label = n.unread ? `${alarmsLabel} · ${t('notif.unread', { n: n.unread })}` : alarmsLabel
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
        {n.unread > 0 && <span className="alarm-unread num">{n.unread}</span>}
      </button>
      {open && (
        <div className="alarm-pop" id={panelId} role="dialog" aria-label={t('notif.title')}>
          <b className="alarm-pop-title">{t('notif.title')}</b>
          {n.history.length > 0 && <History now={c.now} onOpen={() => setOpen(false)} />}
          <section className="alarm-pop-section" aria-label={t('notif.monsterTitle')}>
            <div className="alarm-pop-head">
              <h4 className="alarm-pop-sub">{t('notif.monsterTitle')}</h4>
              <KindActions kind="creature" count={c.alarmCount} onClear={c.allAlarmsOff} />
            </div>
            <KindStatus kind="creature" count={c.alarmCount} paused={c.paused} />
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
          </section>
          {n.raidWatching && (
            <section className="alarm-pop-section" aria-label={t('notif.raidTitle')}>
              <div className="alarm-pop-head">
                <h4 className="alarm-pop-sub">{t('notif.raidTitle')}</h4>
                <KindActions kind="raid" count={raidsOn.length} onClear={n.clearRaidAlarms} />
              </div>
              <KindStatus kind="raid" count={raidsOn.length} paused={n.raidPaused} />
              <ul className="alarm-list num">
                {raidsOn.map((r) => (
                  <li key={r.character.id} className="alarmed">
                    <span className="grow min-0">
                      <span className="alarm-check-name">{r.character.name}</span>
                      <span className="muted small alarm-check-next">
                        {r.world} · {t(RAID_MODE_LABEL[r.mode])}
                      </span>
                    </span>
                    <button
                      type="button"
                      className="btn btn-icon btn-sm bell-btn bell-on"
                      aria-pressed={true}
                      aria-label={t('tools.alarmFor', { name: r.character.name })}
                      title={t('tools.bellOff')}
                      onClick={() => n.setRaidAlarm(r.character.id, 'off')}
                    >
                      <IconBell />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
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

const HISTORY_SHOWN = 8

/** What sounded lately, newest first; selecting one opens Today for a character on its world. */
function History({ now, onOpen }: { now: number; onOpen: () => void }) {
  const n = useNotifications()
  const t = useT()
  const characters = useCharacters()
  const active = useActiveCharacter()
  const navigate = useNavigate()
  const [all, setAll] = useState(false)
  const shown = all ? n.history : n.history.slice(0, HISTORY_SHOWN)
  const sameWorld = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
  const open = (e: NotificationEntry) => {
    n.markRead([e.key])
    if (!active || !sameWorld(active.world, e.world)) {
      const pick =
        characters.find((c) => e.characters.includes(c.id)) ??
        characters.find((c) => c.source.kind !== 'shared' && sameWorld(c.world, e.world))
      if (pick) setActiveCharacter(pick.id)
    }
    onOpen()
    navigate('/today')
  }
  return (
    <section className="alarm-pop-section" aria-label={t('notif.recent')}>
      <div className="alarm-pop-head">
        <h4 className="alarm-pop-sub">{t('notif.recent')}</h4>
        <span className="row gap-4">
          {n.unread > 0 && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => n.markRead()}>
              {t('notif.markAllRead')}
            </button>
          )}
          <button type="button" className="btn btn-ghost btn-sm" onClick={n.clearHistory}>
            {t('notif.clear')}
          </button>
        </span>
      </div>
      <ul className="alarm-list alarm-history">
        {shown.map((e) => {
          const where = [e.area, e.subarea].filter(Boolean).join(' · ')
          const who = e.characters
            .map((id) => characters.find((c) => c.id === id)?.name)
            .filter(Boolean)
            .join(', ')
          const start = e.start ? Date.parse(e.start) : NaN
          const sub = [
            e.name ? where : '',
            e.world,
            who,
            Number.isFinite(start) ? t(start > now ? 'notif.startsRel' : 'notif.startedRel', { rel: relTime(start, now) }) : '',
            e.silent ? t('notif.paused') : '',
          ]
            .filter(Boolean)
            .join(' · ')
          return (
            <li key={e.key} className={e.read ? undefined : 'unread'}>
              <button type="button" onClick={() => open(e)}>
                <span className="alarm-history-dot" aria-label={e.read ? undefined : t('notif.new')} />
                <span className="grow min-0">
                  <span className="alarm-check-name">{e.name || where || t('notif.raidOn', { world: e.world })}</span>
                  <span className="muted small alarm-check-next">{sub}</span>
                </span>
                <span className="muted small alarm-history-at" title={new Date(e.at).toLocaleString()}>
                  {relTime(e.at, now)}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      {!all && n.history.length > HISTORY_SHOWN && (
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAll(true)}>
          {t('notif.showAll', { n: n.history.length })}
        </button>
      )}
    </section>
  )
}
