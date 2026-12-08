/**
 * The daily brief (`/today`, `?char=` picks the character): one page a player opens each day (or whenever a raid might be
 * on) to see how their character's world is going. Today's boosted creature and boss (the same on
 * every world), the character's daily status on Observer, what's on its world now, its raids (always
 * shown, so players know where they'd appear), and how its collections stand.
 */
import { useEffect, useMemo, type ReactNode } from 'react'
import { Link, Navigate, useParams, useSearchParams, type SetURLSearchParams } from 'react-router-dom'
import { worldActivity, type CharacterData, type WorldActivity } from '@tibia100/tibia-observer'
import { Avatar, characterMeta } from '../components/CharacterBits'
import { EntryDetailsProvider } from '../components/EntryDetails'
import { BoostedToday } from '../components/Planner'
import { Traders } from '../components/map/Traders'
import { CharacterCollections } from '../components/CharacterCollections'
import { IconAlert, IconArrowRight, IconCheck, IconChevronDown, IconGift, IconSun } from '../components/icons'
import { Menu } from '../components/ui'
import type { Catalog } from '../data/catalog'
import { useCatalogState } from '../data/CatalogProvider'
import { useCharacters, type Character } from '../data/characters'
import { readActivityLog } from '../observer/engine'
import { ObserverHint } from '../observer/ObserverPromo'
import { useObserverCharacters } from '../observer/useObserverCharacters'
import { useObserverLive } from '../observer/useObserver'
import { WorldNow } from '../observer/WorldNow'
import { fmtDate, locale, useT } from '../i18n'
import { PageSkeleton } from './Character'

const CHAR_KEY = 'tibia100.brief.char'
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** Remembers the character the brief was last opened on. */
function useRememberCharacter(id: string) {
  useEffect(() => {
    try {
      localStorage.setItem(CHAR_KEY, id)
    } catch {
      /* storage blocked */
    }
  }, [id])
}

/** Your own characters, most recently updated first: the ones a brief can be for. */
export function useBriefCharacters(): Character[] {
  const characters = useCharacters()
  return useMemo(
    () => characters.filter((c) => c.source.kind !== 'shared').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [characters],
  )
}

/** The character the brief opens on: the last one looked at, else the most recently updated. */
export function defaultBriefCharacter(list: Character[]): Character | undefined {
  let id: string | null = null
  try {
    id = localStorage.getItem(CHAR_KEY)
  } catch {
    /* storage blocked */
  }
  return list.find((c) => c.id === id) ?? list[0]
}

/** Old address `/c/:id/today`. */
export function OldBriefRedirect() {
  const { id } = useParams()
  return <Navigate to={`/today?char=${id ?? ''}`} replace />
}

export function BriefPage() {
  const [params, setParams] = useSearchParams()
  const list = useBriefCharacters()
  const { catalog } = useCatalogState()
  const t = useT()
  const character = list.find((c) => c.id === params.get('char')) ?? defaultBriefCharacter(list)
  if (!list.length) {
    return (
      <div className="card coll-empty">
        <span className="coll-empty-icon">
          <IconSun />
        </span>
        <h3>{t('brief.title')}</h3>
        <p className="muted">{t('brief.noCharacters')}</p>
        <Link to="/add" className="btn btn-primary">
          {t('acct.addCharacter')}
        </Link>
      </div>
    )
  }
  if (!catalog || !character) return <PageSkeleton />
  return (
    <EntryDetailsProvider catalog={catalog} character={character}>
      <div className="page-head brief-head">
        <div>
          <h1>{t('brief.title')}</h1>
          <p>{t('brief.sub')}</p>
        </div>
      </div>
      <Brief key={character.id} catalog={catalog} character={character} list={list} setParams={setParams} />
    </EntryDetailsProvider>
  )
}

export type BriefSummary = {
  linked: boolean
  world: string
  now: WorldActivity[]
  watched: boolean
  onObserver: CharacterData | undefined
}

/** What the brief says about a character, for the page and the landing page's preview. */
export function useBriefSummary(character: Character): BriefSummary {
  const live = useObserverLive()
  const onObserver = useObserverCharacters(live.linked).find((o) => sameName(o.name, character.name))
  const world = character.world.trim()
  const now = useMemo(() => worldActivity(live.all, world), [live.all, world])
  const watched = live.state?.watch.worlds.some((w) => sameName(w.world, world)) ?? false
  return { linked: live.linked, world, now, watched, onObserver }
}

/** The landing page's look at today: the summary for your character, and a way in. */
export function BriefPreview({ catalog }: { catalog: Catalog }) {
  const list = useBriefCharacters()
  const character = defaultBriefCharacter(list)
  if (!character) return null
  return <Preview catalog={catalog} character={character} />
}

function Preview({ catalog, character }: { catalog: Catalog; character: Character }) {
  const t = useT()
  const s = useBriefSummary(character)
  const today = fmtDate(new Date().toISOString(), { weekday: 'long', month: 'long', day: 'numeric' })
  return (
    <Link to={`/today?char=${character.id}`} className="card brief-preview">
      <Avatar catalog={catalog} character={character} />
      <span className="grow">
        <span className="brief-eyebrow">
          <IconSun /> {t('brief.title')} · {today}
        </span>
        <b className="brief-preview-name">
          {s.world ? t('brief.previewTitle', { name: character.name, world: s.world }) : character.name}
        </b>
        {s.onObserver ? (
          <DailyReward collected={s.onObserver.isDailyRewardCollected} />
        ) : (
          !s.linked && <span className="muted small">{t('brief.previewUnlinked')}</span>
        )}
        {s.linked && !s.now.length && <span className="muted small">{t('brief.sumQuiet')}</span>}
        {s.now.length > 0 && (
          <span className="brief-preview-now">
            {s.now.slice(0, 3).map((a) => (
              <span key={a.key} className={`brief-preview-item kind-${a.kind}`}>
                {a.kind === 'raid' ? a.detail || a.title : a.title}
              </span>
            ))}
            {s.now.length > 3 && <span className="muted small">+{s.now.length - 3}</span>}
          </span>
        )}
      </span>
      <span className="brief-preview-go">
        <span className="hide-mobile">{t('brief.open')}</span> <IconArrowRight />
      </span>
    </Link>
  )
}

function Brief({ catalog, character, list, setParams }: { catalog: Catalog; character: Character; list: Character[]; setParams: SetURLSearchParams }) {
  const t = useT()
  useRememberCharacter(character.id)
  const { linked, world, now, watched, onObserver } = useBriefSummary(character)
  const today = fmtDate(new Date().toISOString(), { weekday: 'long', month: 'long', day: 'numeric' })
  const others = now.some((a) => a.kind !== 'raid')

  return (
    <div className="brief">
      <header className="card brief-hero">
        <Link to={`/c/${character.id}`} className="brief-avatar" aria-label={character.name}>
          <Avatar catalog={catalog} character={character} large />
        </Link>
        <div className="grow">
          <span className="brief-eyebrow">
            <IconSun /> {t('brief.title')} · {today}
          </span>
          {list.length > 1 ? (
            <Menu
              trigger={(toggle) => (
                <button type="button" className="brief-name brief-pick" onClick={toggle} aria-haspopup="menu" title={t('brief.switch')}>
                  {character.name}
                  <IconChevronDown />
                </button>
              )}
            >
              {list.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={c.id === character.id}
                  className="brief-pick-opt"
                  onClick={() => setParams({ char: c.id }, { replace: true })}
                >
                  <Avatar catalog={catalog} character={c} small />
                  <span className="grow">
                    <b>{c.name}</b>
                    <span className="muted small">{characterMeta(c).join(' · ')}</span>
                  </span>
                  {c.id === character.id && <IconCheck />}
                </button>
              ))}
            </Menu>
          ) : (
            <h2 className="brief-name">
              <Link to={`/c/${character.id}`}>{character.name}</Link>
            </h2>
          )}
          <div className="muted small">{characterMeta(character).join(' · ')}</div>
        </div>
      </header>

      {onObserver && <StatusStrip c={onObserver} />}

      <BriefSection
        title={t('boosted.today')}
        aside={
          <Link to="/tools/boosted" className="linkish small">
            {t('boostHist.link')}
          </Link>
        }
      >
        <BoostedToday catalog={catalog} character={character} historyLink={false} />
      </BriefSection>

      <BriefSection title={t('map.tradersTitle')}>
        <Traders world={world} characterId={character.id} />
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

      <CharacterCollections catalog={catalog} character={character} max={4} />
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

function StatusStrip({ c }: { c: { isOnline: boolean; isDailyRewardCollected: boolean; isStaminaFull: boolean; isOnlineTrainingActive: boolean } }) {
  const t = useT()
  const tiles: { on: boolean; good: boolean; label: string; value: string }[] = [
    { on: c.isOnline, good: true, label: t('brief.status'), value: c.isOnline ? t('obs.online') : t('brief.offline') },
    {
      on: c.isDailyRewardCollected,
      good: c.isDailyRewardCollected,
      label: t('brief.daily'),
      value: c.isDailyRewardCollected ? t('brief.collected') : t('brief.waiting'),
    },
    { on: c.isStaminaFull, good: c.isStaminaFull, label: t('brief.stamina'), value: c.isStaminaFull ? t('brief.full') : t('brief.regen') },
    { on: c.isOnlineTrainingActive, good: true, label: t('obs.training'), value: c.isOnlineTrainingActive ? t('brief.active') : t('brief.off') },
  ]
  return (
    <section className="brief-status" aria-label={t('brief.statusTitle')}>
      {tiles.map((x) => (
        <div key={x.label} className={`brief-stat${x.on ? ' on' : ''}${x.good ? '' : ' todo'}`}>
          <span className="brief-stat-label">{x.label}</span>
          <b>
            {x.on && x.good && <IconCheck />}
            {!x.good && <IconAlert />}
            {x.value}
          </b>
        </div>
      ))}
    </section>
  )
}
