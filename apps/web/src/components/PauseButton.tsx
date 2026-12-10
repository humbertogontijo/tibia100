/** Pause or resume one kind of notification (creature checks or raids). */
import { useNotifications, type NotificationKind } from '../data/notifications'
import { useT } from '../i18n'

export function PauseButton({ kind }: { kind: NotificationKind }) {
  const n = useNotifications()
  const t = useT()
  const paused = n.prefs.paused[kind]
  return (
    <button type="button" className="btn btn-sm btn-ghost" onClick={() => n.setPaused(kind, !paused)}>
      {paused ? t('notif.resume') : t('notif.pause')}
    </button>
  )
}
