import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { CharacterView } from '../components/CharacterView'
import { IconCompare, IconPlus } from '../components/icons'
import { useCatalogState } from '../data/CatalogProvider'
import { auctionRef } from '../data/lookedUp'
import { characterFromBazaar, findAuction, type BazaarMatch } from '../data/lookup'
import { PageSkeleton } from './Character'
import { VariantGuessNote } from '../components/VariantPicker'
import { guessedNames } from '../lib/variants'
import { fmtDate, useT } from '../i18n'

type Status =
  | { state: 'loading' }
  | { state: 'found'; value: BazaarMatch }
  | { state: 'missing' }
  | { state: 'error'; message: string }

/**
 * Read-only view of one Char Bazaar auction snapshot.
 * Same layout as a saved character, without edit / share / delete.
 */
export function SnapshotPage() {
  // `/snapshot/auction#<id>`.
  const auctionId = Number(useLocation().hash.slice(1))
  const valid = Number.isInteger(auctionId) && auctionId > 0
  const { catalog } = useCatalogState()
  const [status, setStatus] = useState<Status>({ state: 'loading' })
  const t = useT()

  useEffect(() => {
    if (!valid || !catalog) return
    let live = true
    setStatus({ state: 'loading' })
    findAuction(catalog, auctionId).then(
      (m) => live && setStatus(m ? { state: 'found', value: m } : { state: 'missing' }),
      (e: unknown) =>
        live && setStatus({ state: 'error', message: e instanceof Error ? e.message : String(e) }),
    )
    return () => {
      live = false
    }
  }, [auctionId, valid, catalog])

  if (!valid) {
    return (
      <div className="empty card">
        <h3>{t('snap.missingId')}</h3>
        <p>{t('snap.missingIdText')}</p>
        <Link to="/" className="btn mt-16">
          {t('char.goHome')}
        </Link>
      </div>
    )
  }

  if (!catalog || status.state === 'loading') return <PageSkeleton />

  if (status.state === 'missing' || status.state === 'error') {
    return (
      <div className="empty card">
        <h3>{status.state === 'missing' ? t('snap.notFound') : t('snap.loadError')}</h3>
        <p>
          {status.state === 'missing'
            ? t('snap.noEntry', { id: String(auctionId) })
            : status.message}
        </p>
        <Link to="/" className="btn mt-16">
          {t('char.goHome')}
        </Link>
      </div>
    )
  }

  const match = status.value
  const character = characterFromBazaar(match)
  const date = formatDate(match.auctionDate)

  return (
    <CharacterView
      catalog={catalog}
      character={character}
      editable={false}
      banner={
        <div className="banner mb-20">
          <span className="grow">
            {t('snap.banner', { name: match.name, date, id: String(match.auctionId) })}
            <VariantGuessNote names={guessedNames(catalog, character)} />
          </span>
          <Link to={`/compare?b=${auctionRef(match.auctionId)}`} className="btn btn-sm">
            <IconCompare /> {t('char.compareMine')}
          </Link>
          <Link
            to={`/add?name=${encodeURIComponent(match.name)}&auction=${match.auctionId}`}
            className="btn btn-sm btn-primary"
          >
            <IconPlus /> {t('snap.fork')}
          </Link>
        </div>
      }
    />
  )
}

function formatDate(iso: string): string {
  return fmtDate(`${iso}T12:00:00Z`, { year: 'numeric', month: 'short', day: 'numeric' })
}
