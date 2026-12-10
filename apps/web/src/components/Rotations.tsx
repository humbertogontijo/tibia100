/**
 * Today's rotations, for Today (`/today`): the Dream Scar boss on the character's world and the
 * Tibiadrome rotation, both worked out from the date (`lib/rotations`), so they need no data. Each
 * card counts what its activity still offers the character, the same way events do; the count
 * opens the list of it in one panel under both cards (as What's on now does), so the cards keep
 * one height.
 *
 * What each offers (TibiaWiki, checked 2026-12-10):
 * - Dream Scar: its champions and The Nightmare Beast (all fought there), the two court achievements
 *   for 20 champion kills and Dream Catcher for the Beast. The arena has no bestiary monsters.
 * - Tibiadrome: the drome-point rewards we track, the Phant mount (with its achievement) and the
 *   Lion of War outfit. Its art is the first of those still missing, then a Demon Trophy.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { normalizeLookup, STEP_LABEL, type Catalog, type MountEntry, type OutfitEntry } from '../data/catalog'
import type { Character } from '../data/characters'
import type { Offer } from '../lib/observerLinks'
import { bossPlan } from '../lib/planner'
import { assetUrl } from '../lib/paths'
import { DREAM_SCAR_BOSSES, dreamScarBoss, dreamScarOffset, dromeRotation, type DreamScarDay } from '../lib/rotations'
import { useDreamScarOffset } from '../data/dreamScar'
import { OfferGrid } from '../observer/WorldNow'
import { listedOffers } from './EventCalendar'
import { openRowProps } from './EntryDetails'
import { CategoryIcon } from './CategoryIcon'
import { IconCheck, IconChevronDown } from './icons'
import { IconInfo } from './icons'
import { Popover } from './Popover'
import { MonsterArt, MountArt, OutfitArt } from './LookSprite'
import { MonsterMapLink } from './map/MapDialog'
import { OfferCount } from './OfferCount'
import { locale, useT } from '../i18n'

const DAY_MS = 86_400_000

const IZCANDAR = 'Izcandar the Banished'
/** Izcandar becomes one of these when he dies on the arena's summer or winter side. */
const IZCANDAR_FORMS = ['Izcandar Champion of Summer', 'Izcandar Champion of Winter']
const DREAM_SCAR = {
  bosstiary: ['Plagueroot', 'Malofur Mangrinder', 'Maxxenius', 'Alptramun', IZCANDAR, ...IZCANDAR_FORMS, 'The Nightmare Beast'],
  achievement: ['Champion of Summer', 'Champion of Winter', 'Dream Catcher'],
}
const DROME = { mount: ['Phant'], achievement: ['Phantastic!'], outfit: ['Lion of War'] }
const DEMON_TROPHY = assetUrl('images/demon-trophy.png')

type Names = Partial<Record<'bosstiary' | 'achievement' | 'mount' | 'outfit', string[]>>

/** Names to catalog keys; a name the catalog doesn't have is left out. */
function keysOf(catalog: Catalog, names: Names): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  for (const [metric, list] of Object.entries(names) as [keyof Names, string[]][])
    out[metric] = list.map((n) => catalog.byName[metric].get(normalizeLookup(n))).filter((k): k is string => !!k)
  return out
}

/** The time now, updated at each server save, when both rotations may turn over. */
function useServerDayNow(): number {
  const [now, setNow] = useState(() => Date.now())
  const next = dreamScarBoss('', now).nextMs
  useEffect(() => {
    const id = window.setTimeout(() => setNow(Date.now()), Math.max(1000, next - Date.now() + 1000))
    return () => window.clearTimeout(id)
  }, [next])
  return now
}

type Card = Omit<CardProps, 'open' | 'onToggle'> & { key: string }

export function Rotations({ catalog, character }: { catalog: Catalog; character: Character }) {
  const t = useT()
  const now = useServerDayNow()
  const cards = [useDreamScarCard(catalog, character, now), useDromeCard(catalog, character, now)]
  const [shown, setShown] = useState<string | null>(null)
  const open = cards.find((c) => c.key === shown)
  return (
    <section className="rotations" aria-label={t('rot.title')}>
      <div className="rotations-cards">
        {cards.map(({ key, ...card }) => (
          <RotationCard key={key} {...card} open={key === shown} onToggle={() => setShown((k) => (k === key ? null : key))} />
        ))}
      </div>
      {open && (
        <div className="world-now-panel">
          <OfferGrid catalog={catalog} offers={open.offers} name={character.name} label={t('rot.offersOf', { name: open.offersOf, n: open.offers.length })} />
        </div>
      )}
    </section>
  )
}

function useDreamScarCard(catalog: Catalog, character: Character, now: number): Card {
  const t = useT()
  const world = character.world.trim()
  const [playerOffset, setOffset] = useDreamScarOffset(world)
  const scar = dreamScarBoss(world, now, playerOffset)
  const nextBoss = dreamScarBoss(world, scar.nextMs, playerOffset).boss
  const keyOf = (name: string) => catalog.byName.bosstiary.get(normalizeLookup(name))
  const bossKey = keyOf(scar.boss)
  const boss = bossKey ? catalog.index.bosstiary.get(bossKey) : undefined
  const offers = useMemo(() => listedOffers(catalog, keysOf(catalog, DREAM_SCAR), character), [catalog, character])
  // Whether the character still needs today's boss: on Izcandar's day, any of his three forms.
  const need = useMemo(() => {
    const today = [scar.boss, ...(scar.boss === IZCANDAR ? IZCANDAR_FORMS : [])].map(keyOf)
    const plan = bossPlan(catalog, character)
    return today.map((k) => plan.find((i) => i.key === k)).find((i) => !!i)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalog, character, scar.boss])
  const status = !boss
    ? null
    : need
      ? t(need.key === boss.key ? 'rot.dreamScarNeed' : 'rot.dreamScarNeedForm', {
          name: need.name,
          n: need.gain,
          step: STEP_LABEL.bosstiary[need.to ?? 1]!,
        })
      : t('rot.dreamScarDone')
  return {
    key: 'dream-scar',
    art: boss ? <MonsterArt metric="bosstiary" entry={boss} /> : null,
    eyebrow: world ? t('rot.dreamScarOn', { world }) : t('rot.dreamScar'),
    tip: world ? <DreamScarTip world={world} scar={scar} now={now} setOffset={setOffset} /> : undefined,
    title: scar.boss,
    offersOf: t('rot.dreamScarTitle'),
    offers,
    action: boss && <MonsterMapLink monster={boss.key} />,
    children: (
      <>
        {status && <Status metric={need ? 'bosstiary' : null}>{status}</Status>}
        <span className="muted small">{t('rot.dreamScarNext', { boss: nextBoss })}</span>
      </>
    ),
  }
}

function useDromeCard(catalog: Catalog, character: Character, now: number): Card {
  const t = useT()
  const drome = dromeRotation(now)
  const offers = useMemo(() => listedOffers(catalog, keysOf(catalog, DROME), character), [catalog, character])
  const days = Math.max(1, Math.ceil((drome.endMs - now) / DAY_MS))
  const ends = new Date(drome.endMs).toLocaleDateString(locale(), { weekday: 'short', month: 'short', day: 'numeric' })
  // The first reward still missing: the mount, then the outfit (with all its addons).
  const missing = (metric: 'mount' | 'outfit') => offers.find((o) => o.metric === metric && !o.owned)
  const mount = missing('mount')
  const outfit = missing('outfit')
  const reward = mount ?? outfit
  const art = mount ? (
    <MountArt mount={catalog.index.mount.get(mount.key) as MountEntry} />
  ) : outfit ? (
    <OutfitArt outfit={catalog.index.outfit.get(outfit.key) as OutfitEntry} sex={character.sex} addons={3} />
  ) : (
    <img src={DEMON_TROPHY} alt={t('rot.dromeTrophy')} />
  )
  return {
    key: 'drome',
    art,
    eyebrow: t('rot.drome'),
    title: t('rot.dromeRotation', { n: drome.number }),
    offersOf: t('rot.drome'),
    offers,
    children: (
      <>
        <Status metric={reward?.metric ?? null}>{reward ? t('rot.dromeNextReward', { name: reward.name }) : t('rot.dromeAllRewards')}</Status>
        <span className="muted small">{t('rot.dromeEnds', { date: ends, n: days })}</span>
      </>
    ),
  }
}

type CardProps = {
  art: ReactNode
  eyebrow: string
  /** Beside the eyebrow (the Dream Scar's "i", to correct its turn). */
  tip?: ReactNode
  title: string
  /** What the panel's label calls it ("Dream Scar"). */
  offersOf: string
  offers: Offer[]
  /** Under the text (a map link). */
  action?: ReactNode
  children?: ReactNode
  open: boolean
  onToggle: () => void
}

/**
 * The Dream Scar's "i": where its turn comes from, and the bosses to pick from when the player
 * sees another one on their world. The pick is kept for that world in this browser.
 */
function DreamScarTip({
  world,
  scar,
  now,
  setOffset,
}: {
  world: string
  scar: DreamScarDay
  now: number
  setOffset: (offset: number | null) => void
}) {
  const t = useT()
  const source =
    scar.source === 'player'
      ? t('rot.scarTipPlayer', { world })
      : scar.source === 'guess'
        ? t('rot.scarTipGuess', { world })
        : t('rot.scarTipWiki', { world })
  return (
    // Clicks in here aren't the card's.
    <span className={`rotation-tip${scar.source === 'guess' ? ' guess' : ''}`} onClick={(e) => e.stopPropagation()}>
      <Popover className="info-tip" buttonClass="info-tip-btn" label={t('rot.scarTipLabel')} button={<IconInfo />}>
        {(close) => (
          <>
            <p>{source}</p>
            <p>{t('rot.scarTipDrift')}</p>
            <div className="rotation-tip-bosses">
              {DREAM_SCAR_BOSSES.map((b) => (
                <button
                  key={b}
                  type="button"
                  className="chip"
                  aria-pressed={b === scar.boss}
                  onClick={() => {
                    setOffset(dreamScarOffset(b, now))
                    close()
                  }}
                >
                  {b}
                </button>
              ))}
            </div>
            {scar.source === 'player' && (
              <button
                type="button"
                className="linkish small"
                onClick={() => {
                  setOffset(null)
                  close()
                }}
              >
                {t('rot.scarTipReset')}
              </button>
            )}
          </>
        )}
      </Popover>
    </span>
  )
}

/**
 * Whether the character still has something to get here, in the offer counter's colours: the
 * category of what's missing in its orange, or a check in green when there's nothing left.
 */
function Status({ metric, children }: { metric: Offer['metric'] | null; children: ReactNode }) {
  return (
    <span className={`small rotation-status${metric ? '' : ' done'}`}>
      {metric ? <CategoryIcon category={metric} /> : <IconCheck />}
      {children}
    </span>
  )
}

/**
 * A rotation's card: its art, what's on, and the counter of what it offers the character. The
 * whole card opens the list of it under the cards (its own buttons, the map link and the "i",
 * do their own thing).
 */
function RotationCard({ art, eyebrow, tip, title, offers, action, children, open, onToggle }: CardProps) {
  const t = useT()
  const openable = offers.length > 0
  return (
    <div
      className={`card rotation-card${open ? ' open' : ''}`}
      {...openRowProps(openable ? onToggle : null)}
      aria-expanded={openable ? open : undefined}
      aria-label={openable ? `${title} · ${t('rot.offers')}` : undefined}
    >
      <span className="plan-sprite">{art}</span>
      <div className="grow rotation-text">
        <span className="eyebrow rotation-eyebrow">
          {eyebrow}
          {tip}
        </span>
        <b>{title}</b>
        {children}
        {action}
      </div>
      {openable && (
        <span className="rotation-toggle">
          <OfferCount offers={offers} />
          <span className="event-chev" aria-hidden>
            <IconChevronDown />
          </span>
        </span>
      )}
    </div>
  )
}
