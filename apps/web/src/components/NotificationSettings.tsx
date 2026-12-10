/**
 * Notification settings (the account page): each kind of notification with its own sound.
 * Creature checks are global; raids are set per character. Reads and writes `data/notifications`.
 */
import { Link } from 'react-router-dom'
import { ALARM_SOUNDS, previewAlarm, type AlarmSound } from '../lib/alarm'
import { useCreatureChecker } from '../data/creatureChecker'
import { useNotifications, type CharacterRaids, type NotificationKind } from '../data/notifications'
import { RAID_ALARM_MODES, type RaidAlarmMode } from '../lib/raidAlarm'
import { useT, type MessageKey } from '../i18n'
import { ObserverHint } from '../observer/ObserverPromo'
import { AlarmStatus, shortTimeFmt } from './CreatureCheckerControls'
import { OfferCount } from './OfferCount'
import { PauseButton } from './PauseButton'

export const LEAD_OPTIONS = [
  [0, 'tools.lead0'],
  [30, 'tools.lead30'],
  [60, 'tools.lead60'],
  [120, 'tools.lead120'],
] as const

const RAID_MODE_LABEL: Record<RaidAlarmMode, MessageKey> = {
  off: 'tools.raidOff',
  missing: 'notif.raidMissing',
  all: 'tools.raidAll',
}

/** One kind's sound, repeats and volume (and, for creature checks, how early), with a preview. */
function SoundFields({ kind }: { kind: NotificationKind }) {
  const n = useNotifications()
  const t = useT()
  const s = n.prefs.sounds[kind]
  const set = (patch: Partial<typeof s>) => n.setSound(kind, patch)
  return (
    <div className="checker-alarm-grid">
      <label className="field">
        <span className="field-label">{t('tools.sound')}</span>
        <select className="select" value={s.sound} onChange={(e) => set({ sound: e.target.value as AlarmSound })}>
          {Object.entries(ALARM_SOUNDS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      {kind === 'creature' && (
        <label className="field">
          <span className="field-label">{t('tools.when')}</span>
          <select className="select" value={n.prefs.creatureLead} onChange={(e) => n.setCreatureLead(Number(e.target.value))}>
            {LEAD_OPTIONS.map(([v, l]) => (
              <option key={v} value={v}>
                {t(l)}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="field">
        <span className="field-label">{t('tools.repeat')}</span>
        <select className="select" value={s.repeats} onChange={(e) => set({ repeats: Number(e.target.value) })}>
          {[1, 2, 3, 4, 5].map((r) => (
            <option key={r} value={r}>
              {r === 1 ? t('tools.once') : t('tools.times', { n: r })}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span className="field-label num">{t('tools.volume', { n: s.volume })}</span>
        <input type="range" min={0} max={100} value={s.volume} onChange={(e) => set({ volume: Number(e.target.value) })} />
      </label>
      <div className="row items-end">
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => previewAlarm(s)}>
          {t('tools.preview')}
        </button>
      </div>
    </div>
  )
}

/** Creature checks: global, sounding before each check of a creature with its bell on. */
export function CreatureNotifications() {
  const c = useCreatureChecker()
  const t = useT()
  return (
    <section className="card card-pad stack gap-12">
      <div className="checker-alarm-head">
        <div className="row gap-8 items-center">
          <h3 className="section-title">{t('notif.creatureTitle')}</h3>
          <span className="tag tag-outline">{t('notif.global')}</span>
        </div>
        <AlarmStatus />
      </div>
      <SoundFields kind="creature" />
      <p className="field-hint m-0">
        {c.paused
          ? t('notif.creaturePaused')
          : !c.alarmOn
            ? t('tools.hintOff')
            : c.locked
              ? t('tools.hintLocked')
              : t('tools.hintOn')}{' '}
        <Link to="/tools/creature-checker">{t('alarms.open')}</Link>
      </p>
    </section>
  )
}

/** Raids: one sound, and per character which raids on its world sound. */
export function RaidNotifications() {
  const n = useNotifications()
  const t = useT()
  const on = n.raids.filter((r) => r.mode !== 'off').length
  return (
    <section className="card card-pad stack gap-12">
      <div className="checker-alarm-head">
        <div className="row gap-8 items-center">
          <h3 className="section-title">{t('notif.raidTitle')}</h3>
          <span className="tag tag-outline">{t('notif.perChar')}</span>
        </div>
        <div className="row gap-8 items-center">
          <span className={`alarm-status ${n.raidAlarmOn ? 'alarm-live' : 'muted'}`} role="status">
            {n.raidAlarmOn ? (
              <>
                <span className="live-dot" aria-hidden /> {t('notif.raidOnFor', { n: on })}
              </>
            ) : n.raidPaused ? (
              t('notif.paused')
            ) : (
              t('tools.off')
            )}
          </span>
          {n.raidWatching && <PauseButton kind="raid" />}
        </div>
      </div>
      <SoundFields kind="raid" />
      <ObserverHint id="checker-raids">{t('tools.raidLink')}</ObserverHint>
      {n.raids.length === 0 ? (
        <p className="muted small m-0">{t('notif.noChars')}</p>
      ) : (
        <ul className="notif-chars">
          {n.raids.map((r) => (
            <CharacterRaidRow key={r.character.id} r={r} linked={n.observerLinked} onMode={(m) => n.setRaidAlarm(r.character.id, m)} />
          ))}
        </ul>
      )}
      <p className="field-hint m-0">
        {n.raidLocked ? t('tools.hintLocked') : `${t('notif.raidOnce')} ${t('tools.raidHintOff')}`}
      </p>
    </section>
  )
}

function CharacterRaidRow({ r, linked, onMode }: { r: CharacterRaids; linked: boolean; onMode: (m: RaidAlarmMode) => void }) {
  const t = useT()
  return (
    <li className="stack gap-8">
      <div className="row gap-8 wrap items-center">
        <span className="grow min-0">
          <b>{r.character.name}</b> <span className="muted small">{r.world}</span>
        </span>
        <select
          className="select select-sm"
          aria-label={t('notif.raidFor', { name: r.character.name })}
          value={r.mode}
          disabled={!linked}
          onChange={(e) => onMode(e.target.value as RaidAlarmMode)}
        >
          {RAID_ALARM_MODES.map((m) => (
            <option key={m} value={m}>
              {t(RAID_MODE_LABEL[m])}
            </option>
          ))}
        </select>
      </div>
      {linked && !r.watched && <p className="field-hint m-0">{t('tools.raidUnwatched', { world: r.world })}</p>}
      {linked && r.raids.length > 0 && (
        <ul className="raid-alarm-list">
          {r.raids.map(({ item, offers, missing, name }) => (
            <li key={item.key} className={missing ? 'has' : undefined}>
              <span className="grow min-0">
                <b>{name || item.detail || item.title}</b>{' '}
                <span className="muted small">
                  {item.startsAt ? t('world.starts', { time: shortTimeFmt.format(Date.parse(item.startsAt)) }) : item.title}
                </span>
              </span>
              <OfferCount offers={offers} guess={!name} />
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}
