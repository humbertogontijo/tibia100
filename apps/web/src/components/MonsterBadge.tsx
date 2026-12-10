/**
 * The Cyclopedia's corner marks on a bestiary monster's slot: Animus Mastery (top left) and Echo
 * Warden (top right). The bestiary list's rows and the details sheet's art both pin them.
 */
import { assetUrl } from '../lib/paths'

/** The marks themselves (20×20, from the game client). */
export const BADGE_ANIMUS = assetUrl('images/indicator_soulcore.png')
export const BADGE_ECHO = assetUrl('images/indicator_charmpoints.png')

/** One corner mark: a toggle while editing, else shown only when on. */
export function MonsterBadge({
  field,
  on,
  src,
  tip,
  onExtra,
}: {
  field: 'echo' | 'animus'
  on: boolean
  src: string
  tip: string
  onExtra?: (field: 'echo' | 'animus', on: boolean) => void
}) {
  const img = <img src={src} width={20} height={20} alt="" />
  if (onExtra)
    return (
      <button
        type="button"
        className={`slot-badge slot-badge-${field}`}
        aria-pressed={on}
        aria-label={tip}
        title={tip}
        onClick={(e) => {
          e.stopPropagation()
          onExtra(field, !on)
        }}
        onKeyDown={(e) => e.stopPropagation()}
      >
        {img}
      </button>
    )
  if (!on) return null
  return (
    <span className={`slot-badge slot-badge-${field}`} role="img" aria-label={tip} title={tip}>
      {img}
    </span>
  )
}
