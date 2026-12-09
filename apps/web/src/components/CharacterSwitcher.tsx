import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useCatalogState } from '../data/CatalogProvider'
import { setActiveCharacter, useActiveCharacter, useCharacters, type Character } from '../data/characters'
import { useCountResets, useScoreParts } from '../data/prefs'
import { completionOf, formatCompletion } from '../lib/completion'
import { Avatar, characterMeta } from './CharacterBits'
import { useObserverStatus } from '../observer/ObserverPromo'
import { IconArrowRight, IconChevronDown, IconCollection, IconPaste, IconPlus, IconUser } from './icons'
import { useCollections } from '../data/collections'
import { ImportCharacterDialog } from './CharacterTransfer'
import { Menu } from './ui'
import { useT } from '../i18n'

/**
 * The top bar's account menu, and the site's one character picker. The button shows the selected
 * character (a person icon with none) with Tibia Observer's status dot. The menu: the account page,
 * "no character" and the saved characters to select (yours first, by score, then shared ones; picking
 * one keeps you on the page, which then shows it), Collections, and add / paste.
 */
export function CharacterSwitcher() {
  const characters = useCharacters()
  const { catalog } = useCatalogState()
  const [parts] = useScoreParts()
  const [resets] = useCountResets()
  const [pasting, setPasting] = useState(false)
  const active = useActiveCharacter()
  const observer = useObserverStatus()
  const collections = useCollections()
  const t = useT()

  const scored = useMemo(
    () =>
      characters.map((c) => ({
        c,
        ...(() => {
          const r = catalog ? completionOf(catalog, c, parts, resets) : null
          return { ratio: r?.ratio ?? null, exact: r?.exact ?? null }
        })(),
      })),
    [catalog, characters, parts, resets],
  )
  const mine = scored.filter((x) => x.c.source.kind !== 'shared').sort((a, b) => (b.exact ?? 0) - (a.exact ?? 0))
  const friends = scored.filter((x) => x.c.source.kind === 'shared')

  const observerText =
    observer === 'linked' ? t('acct.obsLinked') : observer === 'expired' ? t('acct.obsExpired') : t('acct.obsNotLinked')
  const summary = [
    characters.length ? t('acct.characters', { n: characters.length }) : t('acct.noCharacters'),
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
            aria-label={t('acct.ariaLabel', { summary })}
            title={summary}
            onClick={toggle}
          >
            <span className="account-face">
              {active ? (
                <Avatar catalog={catalog} character={active} small />
              ) : (
                <span className="avatar avatar-sm">
                  <IconUser />
                </span>
              )}
              {observer !== 'loading' && <span className={`account-obs account-obs-${observer}`} aria-hidden />}
            </span>
            <span className="hide-mobile account-trigger-name">{active?.name ?? t('acct.account')}</span>
            <IconChevronDown />
          </button>
        )}
      >
        <Link to="/account" role="menuitem" className="menu-link account-head">
          <span className="grow" style={{ minWidth: 0 }}>
            <b>{t('acct.yourAccount')}</b>
            <span className="muted small switcher-meta">{summary}</span>
          </span>
          <IconArrowRight />
        </Link>
        <div className="menu-sep" />
        {characters.length > 0 && (
          <>
            <div className="switcher-pop" role="group" aria-label={t('acct.selectCharacter')}>
              <button
                type="button"
                role="menuitemradio"
                aria-checked={!active}
                className={`switcher-item${!active ? ' active' : ''}`}
                onClick={() => setActiveCharacter('')}
              >
                <span className="avatar avatar-sm switcher-none">
                  <IconUser />
                </span>
                <span className="grow" style={{ minWidth: 0 }}>
                  <span className="switcher-name">{t('map.noCharacter')}</span>
                  <span className="muted small switcher-meta">{t('acct.noCharacterHint')}</span>
                </span>
              </button>
              {mine.map(({ c, ratio }) => (
                <SwitcherItem key={c.id} character={c} ratio={ratio} active={c.id === active?.id} />
              ))}
              {friends.length > 0 && (
                <>
                  <div className="switcher-group">{t('acct.sharedWithYou')}</div>
                  {friends.map(({ c, ratio }) => (
                    <SwitcherItem key={c.id} character={c} ratio={ratio} active={c.id === active?.id} />
                  ))}
                </>
              )}
            </div>
            <div className="menu-sep" />
          </>
        )}
        <Link to="/collections" role="menuitem" className="menu-link">
          <IconCollection /> <span className="grow">{t('nav.collections')}</span>
          {collections.length > 0 && <span className="muted small">{collections.length}</span>}
        </Link>
        <div className="menu-sep" />
        <Link to="/add" role="menuitem" className="menu-link">
          <IconPlus /> {t('acct.addCharacter')}
        </Link>
        <button type="button" role="menuitem" onClick={() => setPasting(true)}>
          <IconPaste /> {t('acct.pasteShared')}
        </button>
      </Menu>
      <ImportCharacterDialog open={pasting} onClose={() => setPasting(false)} />
    </>
  )
}

/** A character to select; the menu closes, and the page stays, showing it. */
function SwitcherItem({ character, ratio, active }: { character: Character; ratio: number | null; active: boolean }) {
  const { catalog } = useCatalogState()
  const t = useT()
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={active}
      className={`switcher-item${active ? ' active' : ''}`}
      onClick={() => setActiveCharacter(character.id)}
    >
      <Avatar catalog={catalog} character={character} small />
      <span className="grow" style={{ minWidth: 0 }}>
        <span className="switcher-name">{character.name}</span>
        <span className="muted small switcher-meta">{characterMeta(character).join(' · ') || t('acct.noDetails')}</span>
      </span>
      {ratio != null && <b className="small">{formatCompletion(ratio)}</b>}
    </button>
  )
}
