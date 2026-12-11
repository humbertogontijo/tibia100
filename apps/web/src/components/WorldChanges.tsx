/**
 * The world changes (the big ones, `catalog.wc`): where each happens and what it offers the
 * character, as tiles like the mini world changes'. Nothing reports their state, so each says what
 * to ask a Guide NPC, and what a guide answered today when a player read it from the game
 * (`WorldReport.tsx`). Today (`/today`) shows only the ones a guide answered about today; the whole
 * list is a click away (`WorldChangesLink`).
 */
import { useMemo, useState } from 'react'
import type { WorldChangeEntry } from '@tibia100/shared/siteData'
import type { GuideReport } from '@tibia100/shared/worldStatus'
import type { Catalog } from '../data/catalog'
import type { Character } from '../data/characters'
import type { Offer } from '../lib/observerLinks'
import { TileGrid, type PlainTile } from '../observer/WorldNow'
import { listedOffers } from './EventCalendar'
import { GuideSaid, ReadFoot, useGuideToday } from './WorldReport'
import { Dialog } from './ui'
import { useT } from '../i18n'

type Row = { change: WorldChangeEntry; offers: Offer[]; missing: number }

/** Every world change with its offers, the ones with most missing first. */
function useRows(catalog: Catalog, character: Character | null): Row[] {
  return useMemo(
    () =>
      (catalog.wc ?? [])
        .map((change) => {
          const offers = listedOffers(catalog, change, character)
          return { change, offers, missing: offers.filter((o) => !o.owned).length }
        })
        .sort((a, b) => b.missing - a.missing || b.offers.length - a.offers.length || a.change.name.localeCompare(b.change.name)),
    [catalog, character],
  )
}

/** A world change's tile: its place, and today's guide answer when expanded. */
function useTiles(rows: Row[], said: Record<string, GuideReport>): PlainTile[] {
  return useMemo(
    () =>
      rows.map(({ change, offers }) => {
        const g = said[change.name]
        return {
          key: change.key,
          title: change.name,
          line: change.location,
          pin: true,
          offers,
          about: g && (
            <p className="world-now-about">
              <GuideSaid report={g} />
            </p>
          ),
        }
      }),
    [rows, said],
  )
}

/**
 * Today's look: like Today's mini world changes, only what is known today, so only the world changes
 * a guide answered about (read from the game, or shared); the whole list is "All world changes".
 */
export function WorldChangesToday({ catalog, character }: { catalog: Catalog; character: Character | null }) {
  const t = useT()
  const said = useGuideToday(character?.world.trim() ?? '')
  const all = useRows(catalog, character)
  const rows = useMemo(() => all.filter((r) => said[r.change.name]), [all, said])
  const tiles = useTiles(rows, said)
  return (
    <section className="card world-now">
      {tiles.length > 0 && <TileGrid catalog={catalog} tiles={tiles} name={character?.name ?? t('events.you')} />}
      {character && (
        <ReadFoot character={character}>
          {!tiles.length && t('wc.noneTodayShared', { world: character.world.trim() })}
        </ReadFoot>
      )}
    </section>
  )
}

/** Tiles for the world changes `said` answers (a preview of someone's share): Today's look. */
export function GuideTiles({ catalog, character, said }: { catalog: Catalog; character: Character | null; said: Record<string, GuideReport> }) {
  const t = useT()
  const all = useRows(catalog, character)
  const rows = useMemo(() => all.filter((r) => said[r.change.name]), [all, said])
  const tiles = useTiles(rows, said)
  if (!tiles.length) return null
  return <TileGrid catalog={catalog} tiles={tiles} name={character?.name ?? t('events.you')} />
}

/** "All world changes": the whole list in a dialog. */
export function WorldChangesLink({ catalog, character, className = 'linkish small' }: { catalog: Catalog; character: Character | null; className?: string }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        {t('wc.all')}
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={t('wc.title')} subtitle={t('wc.allSub')} wide>
        {open && <WorldChanges catalog={catalog} character={character} />}
      </Dialog>
    </>
  )
}

export function WorldChanges({ catalog, character }: { catalog: Catalog; character: Character | null }) {
  const t = useT()
  const said = useGuideToday(character?.world.trim() ?? '')
  const tiles = useTiles(useRows(catalog, character), said)
  return (
    <TileGrid catalog={catalog} tiles={tiles} name={character?.name ?? t('events.you')} />
  )
}
