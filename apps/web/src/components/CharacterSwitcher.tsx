import { useMemo, useState } from 'react'
import { Link, useMatch } from 'react-router-dom'
import { useCatalogState } from '../data/CatalogProvider'
import { useCharacters, type Character } from '../data/characters'
import { useCountResets, useScoreParts } from '../data/prefs'
import { completionOf, formatCompletion } from '../lib/completion'
import { Avatar, characterMeta } from './CharacterBits'
import { IconChevronDown, IconPaste, IconPlus, IconUsers } from './icons'
import { PasteCharacterDialog } from './ShareCharacter'
import { Menu } from './ui'

/**
 * The top bar's character control: an "Add character" button until there is one, then a menu
 * of saved characters (yours first, by score, then shared ones) with add and paste at the end.
 */
export function CharacterSwitcher() {
  const characters = useCharacters()
  const { catalog } = useCatalogState()
  const [parts] = useScoreParts()
  const [resets] = useCountResets()
  const [pasting, setPasting] = useState(false)
  const currentId = useMatch('/c/:id')?.params.id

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

  if (!characters.length) {
    return (
      <Link to="/add" className="btn btn-primary btn-sm">
        Add character
      </Link>
    )
  }

  return (
    <>
      <Menu
        trigger={(toggle) => (
          <button
            type="button"
            className="btn btn-sm switcher-trigger"
            aria-haspopup="menu"
            aria-label={`My characters (${characters.length})`}
            onClick={toggle}
          >
            <IconUsers />
            <span className="hide-mobile">My characters</span>
            <span className="switcher-count">{characters.length}</span>
            <IconChevronDown />
          </button>
        )}
      >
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
        <Link to="/add" role="menuitem" className="menu-link">
          <IconPlus /> Add character
        </Link>
        <button type="button" role="menuitem" onClick={() => setPasting(true)}>
          <IconPaste /> Paste a shared character
        </button>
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
