import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { Catalog } from '../data/catalog'
import type { Character } from '../data/characters'
import { useT } from '../i18n'
import { Avatar, characterMeta } from './CharacterBits'
import { IconCheck, IconChevronDown, IconPlus } from './icons'
import { Menu } from './ui'

/**
 * Shared sticky character header for both the character page (`/c/:id`) and daily brief (`/today`).
 * Keeps avatar, character switcher, and metadata in the same layout on both pages.
 */
export function CharacterHeader({
  catalog,
  character,
  characters,
  onSelectCharacter,
  avatarLink,
  onCustomizeAvatar,
  metaExtra,
  below,
  actions,
}: {
  catalog: Catalog | null
  character: Character
  characters?: Character[]
  onSelectCharacter?: (character: Character) => void
  avatarLink?: string
  onCustomizeAvatar?: () => void
  metaExtra?: ReactNode
  below?: ReactNode
  actions?: ReactNode
}) {
  const t = useT()
  const { sentinelRef, stuck } = useStickyHead()
  const canSwitch = Boolean(characters && characters.length > 0 && onSelectCharacter)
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
          {canSwitch ? (
            <div className="char-pick-menu">
              <Menu
                trigger={(toggle) => (
                  <button
                    type="button"
                    className="char-pick"
                    onClick={toggle}
                    aria-haspopup="menu"
                    title={t('brief.switch')}
                  >
                    <span className="char-pick-name">{character.name}</span>
                    <IconChevronDown />
                  </button>
                )}
              >
                {characters!.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={c.id === character.id}
                    className="brief-pick-opt"
                    onClick={() => onSelectCharacter!(c)}
                  >
                    <Avatar catalog={catalog} character={c} small />
                    <span className="grow">
                      <b>{c.name}</b>
                      <span className="muted small">{characterMeta(c).join(' · ')}</span>
                    </span>
                    {c.id === character.id && <IconCheck />}
                  </button>
                ))}
                <div className="menu-sep" />
                <Link to="/add" role="menuitem" className="menu-link">
                  <IconPlus /> {t('acct.addCharacter')}
                </Link>
              </Menu>
            </div>
          ) : avatarLink ? (
            <h1>
              <Link to={avatarLink}>{character.name}</Link>
            </h1>
          ) : (
            <h1>{character.name}</h1>
          )}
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
