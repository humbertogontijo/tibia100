/**
 * "Now on <world>": raids, mini world changes and events Observer reports for a character's world,
 * each with the things this character is still missing that it's a chance at. Shows only while
 * something is going on and the extension is linked.
 */
import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { worldActivity, type WorldActivity } from '@tibia100/tibia-observer'
import { METRIC_SINGULAR, type Catalog } from '../data/catalog'
import type { Character } from '../data/characters'
import { relatedEntries } from '../lib/observerLinks'
import { useOpenEntry } from '../components/EntryDetails'
import { useObserverLive } from './useObserver'

const KIND_LABEL: Record<WorldActivity['kind'], string> = {
  raid: 'Raid',
  miniWorldChange: 'Mini world change',
  event: 'Event',
}
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' })

export function WorldNow({ catalog, character }: { catalog: Catalog; character: Character }) {
  const { linked, all, state } = useObserverLive()
  const open = useOpenEntry()
  const world = character.world.trim()
  const items = useMemo(
    () =>
      worldActivity(all, world).map((item) => ({ item, related: relatedEntries(catalog, item, character) })),
    [all, world, catalog, character],
  )
  if (!linked || !world) return null
  const unwatched = state?.watch.skipped.mwc.some((w) => w.toLowerCase() === world.toLowerCase())
  if (!items.length && !unwatched) return null

  return (
    <section className="card card-pad stack gap-12 world-now" aria-label={`Now on ${world}`}>
      <div className="row gap-8">
        <h2 className="section-title grow">
          <span className="live-dot" aria-hidden /> Now on {world}
        </h2>
        <Link to="/tools/observer" className="btn btn-sm btn-ghost">
          Observer
        </Link>
      </div>
      {unwatched && (
        <p className="field-hint">
          Mini world changes on {world} aren't watched: the Observer account has no free rule slot. Free one under Observer →
          Advanced → Rules.
        </p>
      )}
      {items.length > 0 && (
        <ul className="world-now-list">
          {items.map(({ item, related }) => (
            <li key={item.key}>
              <div>
                <span className="muted small">{KIND_LABEL[item.kind]} · </span>
                <b>{item.title}</b>
                {item.detail && <span className="muted"> · {item.detail}</span>}
                {item.startsAt && <span className="muted"> · starts {timeFmt.format(new Date(item.startsAt))}</span>}
              </div>
              {related.length > 0 && (
                <div className="chips world-now-related">
                  <span className="muted small">Still missing:</span>
                  {related.map((r) => (
                    <button
                      key={`${r.metric}:${r.key}`}
                      type="button"
                      className="chip"
                      title={`${METRIC_SINGULAR[r.metric]}: ${r.name}`}
                      onClick={() => open?.({ metric: r.metric, key: r.key })}
                    >
                      {r.name}
                    </button>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
