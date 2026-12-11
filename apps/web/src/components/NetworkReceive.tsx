/**
 * Network → Receive on Today: what other players shared on the network about the character's
 * world today, by player (never the player's own key: what they send isn't received back): who shared (name, verified, followed), how much of each kind (guide
 * answers; their Observer's mini world changes, raids and events), and a preview. It searches as it
 * opens. The list's order is the one Today uses: where players differ, the first wins.
 *
 * On top: how receiving works (Manual or Automatic, switched right there), then search: by name,
 * and asking the relays again.
 *
 * - By hand (the default): the player picks whose share to add to Today (`data/imported.ts`) and
 *   can clear what they added.
 * - Automatic: it all shows on Today by itself; the tab only lists it. Clearing then means
 *   switching back to by hand (muting an author is on their name).
 */
import { useEffect, useMemo, useState } from 'react'
import { importedCount, useImported } from '../data/imported'
import { clearShared, importShared, searchSharers, setAutoPull } from '../nostr/hooks'
import { useNostrSettings } from '../nostr/settings'
import type { Sharer } from '../nostr/shared'
import { SharerList, type SharerOffer } from './SharerList'
import { IconInfo, IconNetwork, IconSearch, IconX } from './icons'
import { Segmented, useToast } from './ui'
import { useT } from '../i18n'

type Search = { state: 'busy' } | { state: 'done'; sharers: Sharer[] }

/** The Receive tab: whose share to add to Today, or (automatic) who Today already shows. */
export function ReceiveTab({ world, onClose }: { world: string; onClose: () => void }) {
  const t = useT()
  const toast = useToast()
  const { autoPull } = useNostrSettings()
  const imported = useImported()
  const addedCount = importedCount(imported, world)
  // Players whose share is already added here (by their stamp).
  const added = useMemo(() => {
    const k = world.trim().toLowerCase()
    const keys = [
      ...Object.values(imported.guide[k] ?? {}).map((g) => g.from.pubkey),
      ...imported.miniWorldChanges.filter((m) => m.world.trim().toLowerCase() === k).map((m) => m.sharedBy?.pubkey),
      ...imported.raidAnnouncements.filter((r) => r.worldName.trim().toLowerCase() === k).map((r) => r.sharedBy?.pubkey),
      ...imported.events.map((e) => e.sharedBy?.pubkey),
    ]
    return new Set(keys.filter((x): x is string => !!x))
  }, [imported, world])
  const [search, setSearch] = useState<Search>({ state: 'busy' })
  const run = () => {
    setSearch({ state: 'busy' })
    searchSharers(world).then(
      (sharers) => setSearch({ state: 'done', sharers }),
      () => setSearch({ state: 'done', sharers: [] }),
    )
  }
  useEffect(() => {
    run()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on open
  }, [])
  const sharers = search.state === 'done' ? search.sharers : null

  const setMode = (mode: 'hand' | 'auto') => {
    if ((mode === 'auto') === autoPull) return
    if (mode === 'auto') {
      if (!window.confirm(t('st.autoConfirm'))) return
      setAutoPull(true)
      toast(t('st.autoOnToast'))
    } else setAutoPull(false)
  }
  const [query, setQuery] = useState('')
  // How the mode works and how players are ordered: kept in the ⓘ, not on the page.
  const info = `${t(autoPull ? 'st.subAuto' : 'st.subManual')}\n\n${t(autoPull ? 'st.orderAuto' : 'st.orderManual')}`
  // Best first in the list, so it's added last: where picked players differ, it wins.
  const add = (picked: SharerOffer[]) => {
    for (const s of [...picked].reverse()) {
      importShared(world, { guide: s.guide, miniWorldChanges: s.miniWorldChanges, raidAnnouncements: s.raidAnnouncements, events: s.events }, s.from)
    }
    toast(t('st.added'))
    onClose()
  }

  const clear = !autoPull && addedCount > 0 && (
    <button type="button" className="btn btn-ghost" onClick={() => clearShared(world)}>
      <IconX /> {t('st.clear', { n: addedCount })}
    </button>
  )

  return (
    <div className="receive">
      <div className="receive-mode">
        <Segmented
          label={t('st.mode')}
          value={autoPull ? 'auto' : 'hand'}
          onChange={setMode}
          options={[
            { value: 'hand', label: t('st.modeHand') },
            { value: 'auto', label: t('st.modeAuto') },
          ]}
        />
        <span className="receive-info muted" title={info} aria-label={info} role="img">
          <IconInfo />
        </span>
      </div>
      {/* Search: asks the relays again, and shows only the players whose name matches. */}
      <form
        className="receive-bar"
        role="search"
        onSubmit={(e) => {
          e.preventDefault()
          run()
        }}
      >
        <label className="search grow">
          <IconSearch />
          <span className="sr-only">{t('sr.search')}</span>
          <input className="input" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('sr.search')} />
        </label>
        <button type="submit" className="btn" disabled={search.state === 'busy'} title={t('st.againTitle')}>
          {t('st.again')}
        </button>
      </form>

      {search.state === 'busy' && (
        <div className="receive-empty" aria-busy="true">
          <IconNetwork />
          <p className="muted m-0">{t('st.searching')}</p>
        </div>
      )}

      {sharers && !sharers.length && (
        <div className="receive-empty">
          <IconNetwork />
          <p className="m-0">
            <b>{t('st.none', { world })}</b>
          </p>
          <p className="muted small m-0">{t('st.noneHint')}</p>
          {clear && <div>{clear}</div>}
        </div>
      )}

      {sharers && sharers.length > 0 && (
        <SharerList world={world} sharers={sharers} added={added} onAdd={autoPull ? undefined : add} addLabel={t('st.add')} extraActions={clear || undefined} query={query} />
      )}
    </div>
  )
}
