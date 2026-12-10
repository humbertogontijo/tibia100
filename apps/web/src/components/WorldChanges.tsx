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
import { locale, useT } from '../i18n'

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

/** A world change's tile: today's guide answer when someone read it, else its place. */
function useTiles(rows: Row[], said: Record<string, GuideReport>): PlainTile[] {
  const t = useT()
  return useMemo(
    () =>
      rows.map(({ change, offers }) => {
        const g = said[change.name]
        return {
          key: change.key,
          title: change.name,
          line: g ? `“${g.says[0]}”` : change.location,
          pin: !g,
          offers,
          about: (
            <>
              <p className="world-now-about">
                {[change.location, change.keyword ? t('wc.ask', { keyword: change.keyword }) : t('wc.noGuide')].join(' · ')}
              </p>
              {g && (
                <p className="world-now-about">
                  <GuideSaid report={g} />
                </p>
              )}
            </>
          ),
        }
      }),
    [rows, said, t],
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
        <ReadFoot character={character} kind="guide">
          {tiles.length ? <ReadNote character={character} said={said} /> : t('wc.noneToday')}
        </ReadFoot>
      )}
    </section>
  )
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
    <div className="stack gap-8">
      <TileGrid catalog={catalog} tiles={tiles} name={character?.name ?? t('events.you')} />
      <ReadNote character={character} said={said} para />
    </div>
  )
}

/** How much of the world's day was read from the game; nothing until someone did. */
function ReadNote({ character, said, para }: { character: Character | null; said: Record<string, GuideReport>; para?: boolean }) {
  const t = useT()
  const world = character?.world.trim()
  const read = Object.values(said)
  const last = read.reduce<string | null>((a, g) => (!a || g.at > a ? g.at : a), null)
  if (!world || !last) return null
  const text = t('wc.readToday', { n: read.length, world, time: new Date(last).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) })
  return para ? <p className="world-now-note muted">{text}</p> : <>{text}</>
}
