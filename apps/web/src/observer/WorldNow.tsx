/**
 * "Now on <world>": raids, mini world changes and events Observer reports for a character's world,
 * each with the things this character is still missing that it's a chance at. Shows only while
 * something is going on and Observer is linked; until then, a hint to link it.
 */
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { worldActivity, type WorldActivity } from '@tibia100/tibia-observer'
import { METRIC_SINGULAR, type Catalog } from '../data/catalog'
import type { Character } from '../data/characters'
import { relatedEntries } from '../lib/observerLinks'
import { useOpenEntry } from '../components/EntryDetails'
import { ObserverHint, OBSERVER_PATH } from './ObserverPromo'
import { useObserverLive } from './useObserver'

const KINDS: [WorldActivity['kind'], string][] = [
  ['raid', 'Raids'],
  ['miniWorldChange', 'Mini world changes'],
  ['event', 'Events'],
]
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' })

export function WorldNow({ catalog, character }: { catalog: Catalog; character: Character }) {
  const { linked, all, state } = useObserverLive()
  const open = useOpenEntry()
  const [shown, setShown] = useState<string | null>(null)
  const world = character.world.trim()
  const items = useMemo(
    () =>
      worldActivity(all, world).map((item) => ({ item, related: relatedEntries(catalog, item, character, 3) })),
    [all, world, catalog, character],
  )
  if (!world) return null
  if (!linked) {
    return (
      <ObserverHint id="world-now">
        See raids, mini world changes and events on {world} here, with what {character.name} is still missing from them.
      </ObserverHint>
    )
  }
  const unwatched = state?.watch.skipped.mwc.some((w) => w.toLowerCase() === world.toLowerCase())
  if (!items.length && !unwatched) return null
  const detail = items.find((x) => x.item.key === shown)?.item

  return (
    <section className="card world-now" aria-label={`Now on ${world}`}>
      <div className="world-now-head">
        <span className="live-dot" aria-hidden />
        <b className="grow">Now on {world}</b>
        <Link to={OBSERVER_PATH} className="btn btn-sm btn-ghost">
          Observer
        </Link>
      </div>
      {KINDS.map(([kind, label]) => {
        const group = items.filter((x) => x.item.kind === kind)
        if (!group.length) return null
        return (
          <div key={kind} className="world-now-row">
            <span className="world-now-kind">{label}</span>
            <div className="world-now-items">
              {group.map(({ item, related }) => (
                <span key={item.key} className="world-now-item">
                  <button
                    type="button"
                    className="chip"
                    aria-pressed={shown === item.key}
                    aria-expanded={shown === item.key}
                    title={[item.detail, item.startsAt && `Starts ${timeFmt.format(new Date(item.startsAt))}`].filter(Boolean).join(' · ')}
                    onClick={() => setShown((k) => (k === item.key ? null : item.key))}
                  >
                    {kind === 'raid' ? item.detail || item.title : item.title}
                    {item.startsAt && <span className="muted"> {timeFmt.format(new Date(item.startsAt))}</span>}
                  </button>
                  {related.map((r) => (
                    <button
                      key={`${r.metric}:${r.key}`}
                      type="button"
                      className="world-now-missing"
                      title={`Still missing (${METRIC_SINGULAR[r.metric]}): ${r.name}`}
                      onClick={() => open?.({ metric: r.metric, key: r.key })}
                    >
                      {r.name}
                    </button>
                  ))}
                </span>
              ))}
            </div>
          </div>
        )
      })}
      {detail && (
        <p className="world-now-detail">
          <b>{detail.title}</b>
          {detail.detail && <> · {detail.detail}</>}
          {detail.startsAt && <> · starts {timeFmt.format(new Date(detail.startsAt))}</>}
        </p>
      )}
      {unwatched && (
        <p className="world-now-detail muted">
          Mini world changes on {world} aren't watched: no free Observer rule slot. Free one under Observer → Advanced → Rules.
        </p>
      )}
    </section>
  )
}
