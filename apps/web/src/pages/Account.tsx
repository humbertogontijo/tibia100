/**
 * The visitor's "account": everything that is theirs on tibia100, kept in this browser. Their
 * saved characters, and Tibia Observer, which watches those characters' worlds. With Observer
 * linked, the characters on the Tibia account that aren't on tibia100 yet can be added from here.
 */
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { getResource, type CharacterData } from '@tibia100/tibia-observer'
import { CharacterCard } from '../components/CharacterBits'
import { IconPlus } from '../components/icons'
import { useCatalogState } from '../data/CatalogProvider'
import { useCharacters } from '../data/characters'
import { observerSend, onObserverChange } from '../observer/engine'
import { ObserverApp } from '../observer/ObserverApp'
import { ObserverPromo, useObserverStatus } from '../observer/ObserverPromo'
import { useT } from '../i18n'

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** Characters on the linked Tibia account(s); empty until Observer is linked. */
function useObserverCharacters(linked: boolean): CharacterData[] {
  const [list, setList] = useState<CharacterData[]>([])
  useEffect(() => {
    if (!linked) {
      setList([])
      return
    }
    let alive = true
    getResource(observerSend, 'characters').then(
      (c) => alive && setList(c ?? []),
      () => {},
    )
    return () => {
      alive = false
    }
  }, [linked])
  return list
}

export function AccountPage() {
  const { catalog } = useCatalogState()
  const characters = useCharacters()
  const status = useObserverStatus()
  const fromObserver = useObserverCharacters(status === 'linked')
  const mine = characters.filter((c) => c.source.kind !== 'shared')
  const notAdded = useMemo(
    () =>
      fromObserver
        .filter((o) => !characters.some((c) => sameName(c.name, o.name)))
        .sort((a, b) => b.level - a.level),
    [fromObserver, characters],
  )
  const t = useT()
  const onAccount = useMemo(() => new Set(fromObserver.map((o) => o.name.toLowerCase())), [fromObserver])

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>{t('acct.yourAccount')}</h1>
          <p>{t('account.sub')}</p>
        </div>
      </div>

      <section className="stack gap-12" aria-labelledby="account-chars">
        <div className="row between wrap gap-8">
          <h2 id="account-chars" className="section-title">
            {t('account.characters')}
          </h2>
          <Link to="/add" className="btn btn-sm">
            <IconPlus /> {t('acct.addCharacter')}
          </Link>
        </div>
        {mine.length === 0 && notAdded.length === 0 && (
          <p className="muted">{t('account.none')}</p>
        )}
        {mine.length > 0 && (
          <div className="char-grid">
            {mine.map((c) => (
              <div key={c.id} className="account-char">
                <CharacterCard catalog={catalog} character={c} />
                {onAccount.has(c.name.toLowerCase()) && (
                  <span className="account-char-flag" title={t('account.flag')}>
                    <span className="live-dot" aria-hidden /> Observer
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
        {notAdded.length > 0 && (
          <div className="card card-pad stack gap-8">
            <div>
              <b>{t('account.notAdded')}</b>
              <p className="muted small">{t('account.notAddedSub')}</p>
            </div>
            <ul className="obs-list">
              {notAdded.map((o) => (
                <li key={o.characterId} className="obs-row">
                  <div className="grow" style={{ minWidth: 0 }}>
                    <b>{o.name}</b>
                    <div className="muted small">
                      {t('plan.level', { level: o.level })} · {String(o.vocation).replace(/([a-z])([A-Z])/g, '$1 $2')} · {o.world}
                    </div>
                  </div>
                  <Link to={`/add?name=${encodeURIComponent(o.name)}`} className="btn btn-sm">
                    <IconPlus /> {t('imp.add')}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section className="home-section stack gap-12" aria-labelledby="account-observer">
        <h2 id="account-observer" className="section-title">
          Tibia Observer
        </h2>
        {status !== 'linked' && status !== 'loading' && <ObserverPromo compact />}
        <ObserverApp send={observerSend} surface="site" listen={onObserverChange} />
      </section>
    </div>
  )
}
