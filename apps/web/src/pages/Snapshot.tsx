import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { CharacterView } from '../components/CharacterView'
import { IconPlus } from '../components/icons'
import { useCatalogState } from '../data/CatalogProvider'
import { characterFromBazaar, findAuction, type BazaarMatch } from '../data/lookup'
import { PageSkeleton } from './Character'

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
  const { auctionId: raw } = useParams()
  const auctionId = Number(raw)
  const valid = Number.isInteger(auctionId) && auctionId > 0
  const { catalog } = useCatalogState()
  const [status, setStatus] = useState<Status>({ state: 'loading' })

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
        <h3>Missing auction id</h3>
        <p>Open a snapshot from a character that was forked from the Char Bazaar archive.</p>
        <Link to="/" className="btn" style={{ marginTop: 14 }}>
          Go home
        </Link>
      </div>
    )
  }

  if (!catalog || status.state === 'loading') return <PageSkeleton />

  if (status.state === 'missing' || status.state === 'error') {
    return (
      <div className="empty card">
        <h3>{status.state === 'missing' ? 'Snapshot not found' : 'Could not load snapshot'}</h3>
        <p>
          {status.state === 'missing'
            ? `No Char Bazaar archive entry for auction #${auctionId}.`
            : status.message}
        </p>
        <Link to="/" className="btn" style={{ marginTop: 14 }}>
          Go home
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
        <div className="banner" style={{ marginBottom: 20 }}>
          <span className="grow">
            Read-only Char Bazaar snapshot of {match.name} from {date} (auction #{match.auctionId}). Fork it to track
            progress on your own copy.
          </span>
          <Link
            to={`/add?name=${encodeURIComponent(match.name)}&auction=${match.auctionId}`}
            className="btn btn-sm btn-primary"
          >
            <IconPlus /> Fork as character
          </Link>
        </div>
      }
    />
  )
}

function formatDate(iso: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}
