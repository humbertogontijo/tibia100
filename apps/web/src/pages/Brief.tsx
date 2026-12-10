/**
 * Today (`/today`, the daily brief, for the character selected in the account menu): one page a player opens each day (or whenever a raid might be
 * on) to see how their character's world is going. Today's boosted monster and boss (the same on
 * every world), the character's daily status on Observer, the Dream Scar boss and Tibiadrome
 * rotation, events on now and next (the whole calendar a click away), the world changes with most
 * still to get (all of them a click away), what's on its world now, and its raids (always
 * shown, so players know where they'd appear).
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { reportFor, trainingEstimate, worldActivity, type CharacterData, type OfflineTrainingData, type WorldActivity } from '@tibia100/tibia-observer'
import { CharacterHeader } from '../components/CharacterHeader'
import { EntryDetailsProvider } from '../components/EntryDetails'
import { BoostedHistoryLink } from '../components/BoostedHistory'
import { BoostedToday } from '../components/Planner'
import { EventCalendarLink, EventsToday } from '../components/EventCalendar'
import { Traders } from '../components/map/Traders'
import { Rotations } from '../components/Rotations'
import { WorldChangesLink, WorldChangesToday } from '../components/WorldChanges'
import { IconAlert, IconArrowRight, IconCheck, IconGift, IconSun } from '../components/icons'
import type { Catalog } from '../data/catalog'
import { useCatalogState } from '../data/CatalogProvider'
import { useActiveCharacter, useCharacters, type Character } from '../data/characters'
import { CHARACTER_PATH, CharacterLink } from '../components/OpenCharacter'
import { raidLabel } from '../lib/observerLinks'
import { readActivityLog } from '../observer/engine'
import { ObserverHint } from '../observer/ObserverPromo'
import { useObserverCharacters } from '../observer/useObserverCharacters'
import { useObserverLive } from '../observer/useObserver'
import { WorldNow } from '../observer/WorldNow'
import { fmtDate, locale, useT } from '../i18n'
import { PageSkeleton } from './Character'

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** Your own characters, most recently updated first: the ones a brief can be for. */
export function useBriefCharacters(): Character[] {
  const characters = useCharacters()
  return useMemo(
    () => characters.filter((c) => c.source.kind !== 'shared').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [characters],
  )
}

/** The selected character, when it is one of yours (a brief is for your own). */
export function useBriefCharacter(): Character | null {
  const active = useActiveCharacter()
  return active && active.source.kind !== 'shared' ? active : null
}

export function BriefPage() {
  const list = useBriefCharacters()
  const character = useBriefCharacter()
  const { catalog } = useCatalogState()
  const t = useT()
  if (!list.length || !character) {
    return (
      <div className="card coll-empty">
        <span className="coll-empty-icon">
          <IconSun />
        </span>
        <h3>{t('brief.title')}</h3>
        <p className="muted">{list.length ? t('brief.pickOwn') : t('brief.noCharacters')}</p>
        {!list.length && (
          <Link to="/add" className="btn btn-primary">
            {t('acct.addCharacter')}
          </Link>
        )}
      </div>
    )
  }
  if (!catalog) return <PageSkeleton />
  return (
    <EntryDetailsProvider catalog={catalog} character={character}>
      <Brief key={character.id} catalog={catalog} character={character} />
    </EntryDetailsProvider>
  )
}

export type BriefSummary = {
  linked: boolean
  world: string
  now: WorldActivity[]
  watched: boolean
  onObserver: CharacterData | undefined
  /** The newest offline training report for this character (see `training.ts`), if one is its. */
  training: OfflineTrainingData | null
  /** Observer keeps a training rule for this character, but its vocation is shared with another one. */
  trainingShared: boolean
}

/** What the brief says about a character, for the page and the landing page's preview. */
export function useBriefSummary(character: Character): BriefSummary {
  const live = useObserverLive()
  const observerChars = useObserverCharacters(live.linked)
  const onObserver = observerChars.find((o) => sameName(o.name, character.name))
  const world = character.world.trim()
  // Raids from earlier today (Observer keeps them) aren't news any more.
  const now = useMemo(() => worldActivity(live.all, world).filter((a) => !a.ended), [live.all, world])
  const watched = live.state?.watch.worlds.some((w) => sameName(w.world, world)) ?? false
  // Reports name a vocation only: they're this character's when no other tracked one shares it.
  const trackedNames = live.state?.watch.training ?? []
  const tracked = observerChars.filter((o) => trackedNames.some((n) => sameName(n, o.name))).map((o) => String(o.vocation))
  const isTracked = !!onObserver && trackedNames.some((n) => sameName(n, onObserver.name))
  const training = isTracked ? reportFor(live.state?.training ?? [], String(onObserver.vocation), tracked) : null
  const trainingShared = isTracked && tracked.filter((v) => v.toLowerCase() === String(onObserver.vocation).toLowerCase()).length > 1
  return { linked: live.linked, world, now, watched, onObserver, training, trainingShared }
}

/**
 * The landing page's look at today for one of your characters: the date, its daily reward and
 * what's on its world now. The character's name and look sit beside it (see `HomeCharacter`).
 */
export function BriefToday({ catalog, character }: { catalog: Catalog; character: Character }) {
  const t = useT()
  const s = useBriefSummary(character)
  const today = fmtDate(new Date().toISOString(), { weekday: 'long', month: 'long', day: 'numeric' })
  return (
    <CharacterLink id={character.id} to="/today" className="home-char-today">
      <span className="grow">
        <span className="brief-eyebrow">
          <IconSun /> {t('brief.title')} · {today}
        </span>
        {s.world && <span className="muted small">{s.world}</span>}
        {s.onObserver ? (
          <DailyReward collected={s.onObserver.isDailyRewardCollected} />
        ) : (
          !s.linked && <span className="muted small">{t('brief.previewUnlinked')}</span>
        )}
        {s.linked && !s.now.length && <span className="muted small">{t('brief.sumQuiet')}</span>}
        {s.now.length > 0 && (
          <span className="brief-preview-now">
            {s.now.slice(0, 3).map((a) => (
              <span key={a.key} className={`tag tag-outline${a.kind === 'raid' ? ' tag-danger' : a.kind === 'miniWorldChange' ? ' tag-accent' : ''}`}>
                {a.kind === 'raid' ? raidLabel(catalog, a) : a.title}
              </span>
            ))}
            {s.now.length > 3 && <span className="muted small">+{s.now.length - 3}</span>}
          </span>
        )}
      </span>
      <span className="brief-preview-go">
        {t('brief.open')} <IconArrowRight />
      </span>
    </CharacterLink>
  )
}

function Brief({ catalog, character }: { catalog: Catalog; character: Character }) {
  const t = useT()
  const { linked, world, now, watched, onObserver, training, trainingShared } = useBriefSummary(character)
  const today = fmtDate(new Date().toISOString(), { weekday: 'long', month: 'long', day: 'numeric' })
  const others = now.some((a) => a.kind !== 'raid')

  return (
    <div>
      <CharacterHeader
        catalog={catalog}
        character={character}
        avatarLink={CHARACTER_PATH}
        below={
          <span className="brief-eyebrow brief-date">
            <IconSun /> {today}
          </span>
        }
      />

      <div className="brief">
        {onObserver && <StatusStrip c={onObserver} training={training} trainingShared={trainingShared} />}

      <BriefSection
        title={t('boosted.today')}
        aside={<BoostedHistoryLink catalog={catalog} />}
      >
        <BoostedToday catalog={catalog} character={character} historyLink={false} />
      </BriefSection>

      <BriefSection title={t('rot.title')}>
        <Rotations catalog={catalog} character={character} />
      </BriefSection>

      <BriefSection title={t('events.title')} aside={<EventCalendarLink catalog={catalog} character={character} />}>
        <EventsToday catalog={catalog} character={character} />
      </BriefSection>

      {catalog.wc?.length > 0 && (
        <BriefSection title={t('wc.title')} aside={<WorldChangesLink catalog={catalog} character={character} />}>
          <WorldChangesToday catalog={catalog} character={character} />
        </BriefSection>
      )}

      <BriefSection title={t('map.tradersTitle')}>
        <Traders world={world} />
      </BriefSection>

      {!world ? (
        <p className="muted">{t('brief.noWorld')}</p>
      ) : !linked ? (
        <ObserverHint id="brief">{t('world.hint', { world, name: character.name })}</ObserverHint>
      ) : (
        <>
          {!watched && (
            <div className="banner brief-banner">
              <IconAlert />
              <span>{t('brief.notWatched', { world })}</span>
            </div>
          )}
          {others ? (
            <WorldNow catalog={catalog} character={character} kinds={['miniWorldChange', 'event']} />
          ) : (
            <section className="card brief-quiet">
              <span className="live-dot" aria-hidden />
              <div>
                <b>{t('world.nowOn', { world })}</b>
                <p className="muted small">{t('brief.quiet')}</p>
              </div>
            </section>
          )}
          <WorldNow
            catalog={catalog}
            character={character}
            kinds={['raid']}
            title={t('brief.raidsOn', { world })}
            empty={<NoRaid world={world} />}
          />
        </>
      )}
      </div>
    </div>
  )
}

/** No raid on: say this is where one would show, and when the last one was (from our own log). */
function NoRaid({ world }: { world: string }) {
  const t = useT()
  const live = useObserverLive()
  // The log changes with every poll that `live` re-renders us for.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const last = useMemo(() => readActivityLog().filter((e) => e.kind === 'raid' && sameName(e.world, world)).sort((a, b) => b.lastSeen.localeCompare(a.lastSeen))[0], [live.at, world])
  return (
    <p className="muted small">
      {t('brief.noRaid', { world })}
      {last && (
        <>
          {' '}
          {t('brief.lastRaid', {
            name: last.detail || last.title,
            when: new Date(last.startsAt ?? last.firstSeen).toLocaleString(locale(), { weekday: 'short', hour: '2-digit', minute: '2-digit' }),
          })}
        </>
      )}
    </p>
  )
}

/** Whether today's daily reward is still waiting, from Observer. */
function DailyReward({ collected }: { collected: boolean }) {
  const t = useT()
  return (
    <span className={collected ? 'brief-daily done' : 'brief-daily'}>
      <IconGift />
      {collected ? t('brief.dailyDone') : t('brief.sumDaily')}
    </span>
  )
}

function BriefSection({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="brief-section">
      <div className="brief-section-head">
        <h2 className="section-title">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  )
}

/** Re-render every minute (for estimates that move with the clock). */
function useMinute(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(id)
  }, [])
  return now
}

const hm = (seconds: number) => {
  const m = Math.round(seconds / 60)
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`
}

function StatusStrip({
  c,
  training,
  trainingShared,
}: {
  c: { isOnline: boolean; isDailyRewardCollected: boolean; isStaminaFull: boolean; isOnlineTrainingActive: boolean }
  training: OfflineTrainingData | null
  trainingShared: boolean
}) {
  const t = useT()
  const nowMs = useMinute()
  const clock = (ms: number) => new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
  const est = training ? trainingEstimate(training, nowMs) : null
  const trainingTile = est
    ? {
        on: est.filling,
        good: true,
        label: t('obs.training'),
        value: t('brief.trainingStored', { time: hm(est.stored) }),
        note: est.doneAt
          ? t(est.filling ? 'brief.trainingFullAt' : 'brief.trainingEmptyAt', { time: clock(est.doneAt) })
          : t(est.filling ? 'brief.trainingFull' : 'brief.trainingEmpty'),
        title: t('brief.trainingAbout', {
          time: new Date(est.reportedAt).toLocaleString(locale(), { weekday: 'short', hour: '2-digit', minute: '2-digit' }),
        }),
      }
    : {
        on: c.isOnlineTrainingActive,
        good: true,
        label: t('obs.training'),
        value: c.isOnlineTrainingActive ? t('brief.active') : t('brief.off'),
        note: trainingShared ? t('brief.trainingShared') : undefined,
        title: undefined,
      }
  const tiles: { on: boolean; good: boolean; label: string; value: string; note?: string; title?: string }[] = [
    { on: c.isOnline, good: true, label: t('brief.status'), value: c.isOnline ? t('obs.online') : t('brief.offline') },
    {
      on: c.isDailyRewardCollected,
      good: c.isDailyRewardCollected,
      label: t('brief.daily'),
      value: c.isDailyRewardCollected ? t('brief.collected') : t('brief.waiting'),
    },
    { on: c.isStaminaFull, good: c.isStaminaFull, label: t('brief.stamina'), value: c.isStaminaFull ? t('brief.full') : t('brief.regen') },
    trainingTile,
  ]
  return (
    <section className="brief-status" aria-label={t('brief.statusTitle')}>
      {tiles.map((x) => (
        <div key={x.label} className={`brief-stat${x.on ? ' on' : ''}${x.good ? '' : ' todo'}`} title={x.title}>
          <span className="brief-stat-label">{x.label}</span>
          <b>
            {x.on && x.good && <IconCheck />}
            {!x.good && <IconAlert />}
            {x.value}
          </b>
          {x.note && <span className="brief-stat-note">{x.note}</span>}
        </div>
      ))}
    </section>
  )
}
