import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { Catalog } from '../data/catalog'
import type { Character } from '../data/characters'
import { Avatar, characterMeta } from './CharacterBits'

/**
 * Shared sticky character header for both the character page (`/character`) and Today (`/today`).
 * Keeps avatar and metadata in the same layout on both pages; the account menu switches characters.
 */
export function CharacterHeader({
  catalog,
  character,
  avatarLink,
  onCustomizeAvatar,
  metaExtra,
  below,
  actions,
}: {
  catalog: Catalog | null
  character: Character
  avatarLink?: string
  onCustomizeAvatar?: () => void
  metaExtra?: ReactNode
  below?: ReactNode
  actions?: ReactNode
}) {
  const { sentinelRef, stuck } = useStickyHead()
  const meta = characterMeta(character)

  const avatar = (
    <Avatar
      catalog={catalog}
      character={character}
      large
      onCustomize={onCustomizeAvatar}
    />
  )

  return (
    <>
      <div ref={sentinelRef} aria-hidden />
      <header className={stuck ? 'char-head char-head-sticky stuck' : 'char-head char-head-sticky'}>
        {avatarLink && !onCustomizeAvatar ? (
          <Link to={avatarLink} className="char-avatar-link" aria-label={character.name}>
            {avatar}
          </Link>
        ) : (
          avatar
        )}
        <div className="grow">
          <h1>{character.name}</h1>
          {(meta.length > 0 || metaExtra) && (
            <div className="meta">
              {meta.map((m, i) => (
                <span key={m}>
                  {i > 0 && <span className="dot">· </span>}
                  {m}
                </span>
              ))}
              {metaExtra}
            </div>
          )}
          {below}
        </div>
        {actions && <div className="char-head-actions">{actions}</div>}
      </header>
    </>
  )
}

/**
 * The character header sticks under the top bar; `stuck` says when it's pinned, for the line under
 * it. It never changes size, so pinning can't move the page.
 */
function useStickyHead() {
  const sentinelRef = useRef<HTMLDivElement>(null)
  const [stuck, setStuck] = useState(false)
  useEffect(() => {
    const sentinel = sentinelRef.current
    if (!sentinel) return
    const top = document.querySelector<HTMLElement>('.topbar')?.offsetHeight ?? 0
    const io = new IntersectionObserver(
      ([e]) => setStuck(!e.isIntersecting && e.boundingClientRect.top < top),
      { rootMargin: `-${top}px 0px 0px 0px` },
    )
    io.observe(sentinel)
    return () => io.disconnect()
  }, [])
  return { sentinelRef, stuck }
}
