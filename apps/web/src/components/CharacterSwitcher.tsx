import { useMemo, useState } from 'react'
import { Link, useMatch } from 'react-router-dom'
import { useCatalogState } from '../data/CatalogProvider'
import { useCharacters, type Character } from '../data/characters'
import { useCountResets, useScoreParts } from '../data/prefs'
import { completionOf, formatCompletion } from '../lib/completion'
import { Avatar, characterMeta } from './CharacterBits'
import { OBSERVER_PATH, useObserverStatus } from '../observer/ObserverPromo'
import { IconArrowRight, IconChevronDown, IconPaste, IconPlus, IconUser } from './icons'
import { PasteCharacterDialog } from './ShareCharacter'
import { Menu } from './ui'

/**
 * The top bar's account menu. The button shows the top character's avatar (a person icon before
 * there is one) with Tibia Observer's status dot. The menu: the account page, saved characters
 * (yours first, by score, then shared ones), Observer, and add / paste.
 */
export function CharacterSwitcher() {
  const characters = useCharacters()
  const { catalog } = useCatalogState()
  const [parts] = useScoreParts()
  const [resets] = useCountResets()
  const [pasting, setPasting] = useState(false)
  const currentId = useMatch('/c/:id')?.params.id
  const observer = useObserverStatus()

  const scored = useMemo(
    () =>
      characters.map((c) => ({
        c,
        ratio: catalog ? completionOf(catalog, c, parts, resets).ratio : null,
      })),
    [catalog, characters, parts, resets],
  )
  const mine = scored.filter((x) => x.c.source.kind !== 'shared').sort((a, b) => (b.ratio ?? 0) - (a.ratio ?? 0))
  const friends = scored.filter((x) => x.c.source.kind === 'shared')
  const face = (characters.find((c) => c.id === currentId && c.source.kind !== 'shared') ?? mine[0]?.c) || null

  const observerText =
    observer === 'linked' ? 'Observer linked' : observer === 'expired' ? 'Observer session expired' : 'Observer not linked'
  const summary = [
    characters.length ? `${characters.length} character${characters.length === 1 ? '' : 's'}` : 'No characters yet',
    observer === 'loading' ? null : observerText,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <>
      <Menu
        trigger={(toggle) => (
          <button
            type="button"
            className="btn btn-sm account-trigger"
            aria-haspopup="menu"
            aria-label={`Account: ${summary}`}
            title={summary}
            onClick={toggle}
          >
            <span className="account-face">
              {face ? (
                <Avatar catalog={catalog} character={face} small />
              ) : (
                <span className="avatar avatar-sm">
                  <IconUser />
                </span>
              )}
              {observer !== 'loading' && <span className={`account-obs account-obs-${observer}`} aria-hidden />}
            </span>
            <span className="hide-mobile">Account</span>
            <IconChevronDown />
          </button>
        )}
      >
        <Link to="/account" role="menuitem" className="menu-link account-head">
          <span className="grow" style={{ minWidth: 0 }}>
            <b>Your account</b>
            <span className="muted small switcher-meta">{summary}</span>
          </span>
          <IconArrowRight />
        </Link>
        <div className="menu-sep" />
        {characters.length > 0 && (
          <>
            <div className="switcher-pop">
              {mine.map(({ c, ratio }) => (
                <SwitcherItem key={c.id} character={c} ratio={ratio} active={c.id === currentId} />
              ))}
              {friends.length > 0 && (
                <>
                  <div className="switcher-group">Shared with you</div>
                  {friends.map(({ c, ratio }) => (
                    <SwitcherItem key={c.id} character={c} ratio={ratio} active={c.id === currentId} />
                  ))}
                </>
              )}
            </div>
            <div className="menu-sep" />
          </>
        )}
        <Link to="/add" role="menuitem" className="menu-link">
          <IconPlus /> Add character
        </Link>
        <button type="button" role="menuitem" onClick={() => setPasting(true)}>
          <IconPaste /> Paste a shared character
        </button>
        {observer !== 'loading' && (
          <Link to={OBSERVER_PATH} role="menuitem" className={`menu-link switcher-observer switcher-observer-${observer}`}>
            <span className="switcher-observer-dot">
              <span className={observer === 'linked' ? 'live-dot' : 'obs-badge-dot'} aria-hidden />
            </span>
            <span className="grow">
              {observer === 'linked' ? 'Tibia Observer linked' : observer === 'expired' ? 'Reconnect Tibia Observer' : 'Connect Tibia Observer'}
            </span>
          </Link>
        )}
      </Menu>
      <PasteCharacterDialog open={pasting} onClose={() => setPasting(false)} />
    </>
  )
}

function SwitcherItem({ character, ratio, active }: { character: Character; ratio: number | null; active: boolean }) {
  const { catalog } = useCatalogState()
  return (
    <Link
      to={`/c/${character.id}`}
      role="menuitem"
      className={`menu-link switcher-item${active ? ' active' : ''}`}
      aria-current={active ? 'page' : undefined}
    >
      <Avatar catalog={catalog} character={character} small />
      <span className="grow" style={{ minWidth: 0 }}>
        <span className="switcher-name">{character.name}</span>
        <span className="muted small switcher-meta">{characterMeta(character).join(' · ') || 'No details yet'}</span>
      </span>
      {ratio != null && <b className="small">{formatCompletion(ratio)}</b>}
    </Link>
  )
}
