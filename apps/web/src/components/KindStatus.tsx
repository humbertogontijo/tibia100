/**
 * One kind of notification's status, shared by creature checks and raids so they look and act the
 * same: `KindStatus` says how many are on (or that they're paused or off), and `KindActions` holds
 * the controls for them (pause, then clear). Put the actions on the section's title row.
 */
import type { NotificationKind } from '../data/notifications'
import { useT, type MessageKey } from '../i18n'
import { PauseButton } from './PauseButton'

const ON_FOR: Record<NotificationKind, MessageKey> = {
  creature: 'tools.onFor',
  raid: 'notif.raidOnFor',
}

export function KindStatus({
  kind,
  count,
  paused,
}: {
  kind: NotificationKind
  /** How many are on (0 when none is set, whether or not paused). */
  count: number
  paused: boolean
}) {
  const t = useT()
  const isPaused = count > 0 && paused
  const on = count > 0 && !isPaused
  return (
    <span className={`alarm-status ${on ? 'alarm-live' : 'muted'}`} role="status">
      {on ? (
        <>
          <span className="live-dot" aria-hidden /> {t(ON_FOR[kind], { n: count })}
        </>
      ) : isPaused ? (
        t('notif.paused')
      ) : (
        t('tools.off')
      )}
    </span>
  )
}

export function KindActions({ kind, count, onClear }: { kind: NotificationKind; count: number; onClear: () => void }) {
  const t = useT()
  // Fixed height (a small button's) so nothing shifts when the buttons come and go.
  return (
    <div className="row gap-8 items-center alarm-head-status">
      {count > 0 && (
        <>
          <PauseButton kind={kind} />
          <button type="button" className="btn btn-sm btn-ghost" onClick={onClear}>
            {t('notif.clear')}
          </button>
        </>
      )}
    </div>
  )
}
