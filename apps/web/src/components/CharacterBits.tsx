import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { METRIC_LABEL, type Catalog } from '../data/catalog'
import type { Character } from '../data/characters'
import { AXES, AXIS_LABEL, axisShare, completionOf } from '../lib/completion'
import { useCountResets, useScoreParts } from '../data/prefs'
import { rarestOwned, type Owned } from '../lib/insights'
import { formatPct, tierOf } from '../lib/rarity'
import { outfitSprite } from '../lib/sprites'
import { ScoreBadge } from './Completion'
import { useOpenEntry } from './EntryDetails'
import { CheckButton, Dialog, Sprite, TierBadge } from './ui'

/** The character's look: their rarest owned outfit, else a monogram. */
export function Avatar({
  catalog,
  character,
  large,
  small,
}: {
  catalog: Catalog | null
  character: Character
  large?: boolean
  small?: boolean
}) {
  let src: string | null = null
  if (catalog) {
    const best = Object.entries(character.outfit)
      .map(([k, a]) => ({ o: catalog.index.outfit.get(k), a }))
      .filter((x) => x.o && x.o.holders != null)
      .sort((x, y) => x.o!.holders! - y.o!.holders!)[0]
    if (best?.o) {
      const look = character.sex === 'female' ? (best.o.female ?? best.o.male) : (best.o.male ?? best.o.female)
      src = outfitSprite(look, best.a)
    }
  }
  return (
    <span className={large ? 'avatar avatar-lg' : small ? 'avatar avatar-sm' : 'avatar'}>
      <Sprite src={src} alt={character.name} />
    </span>
  )
}

export function characterMeta(c: Character): string[] {
  return [c.level != null ? `Level ${c.level}` : null, c.vocation || null, c.world || null].filter(
    (x): x is string => Boolean(x),
  )
}

export function CharacterCard({ catalog, character }: { catalog: Catalog | null; character: Character }) {
  const [parts] = useScoreParts()
  const [resets] = useCountResets()
  const completion = catalog ? completionOf(catalog, character, parts, resets) : null
  return (
    <Link to={`/c/${character.id}`} className="card char-card">
      <div className="head">
        <Avatar catalog={catalog} character={character} />
        <div className="grow">
          <h3>{character.name}</h3>
          <div className="meta">{characterMeta(character).join(' · ') || 'No details yet'}</div>
        </div>
        {character.source.kind === 'shared' && <span className="badge tier-common">Friend</span>}
      </div>
      {completion && (
        <>
          <ScoreBadge completion={completion} />
          <div className="stats">
            {AXES.map((a) => {
              const f = axisShare(completion, a)
              return f == null ? null : (
                <div className="mini-stat" key={a}>
                  <div className="v">{Math.floor(100 * f)}%</div>
                  <div className="l">{AXIS_LABEL[a]}</div>
                </div>
              )
            })}
          </div>
        </>
      )}
      {completion && completion.ratio === 0 && (
        <span className="muted small">Fill in your bestiary, bosses, achievements and collection to see your score →</span>
      )}
    </Link>
  )
}

export function RareTile({ item, sub }: { item: Owned; sub?: string }) {
  const tier = tierOf(item.pct)
  return (
    <div className={`rare-tile tier-${tier}`}>
      <div className="grow">
        <div className="name" title={item.entry.name}>
          {item.entry.name}
        </div>
        <div className="sub">
          {sub ?? METRIC_LABEL[item.metric]} · {item.pct == null ? 'none seen' : formatPct(item.pct)}
        </div>
      </div>
      <TierBadge tier={tier} />
    </div>
  )
}

const SHOWCASE_MAX = 3
const PICK_FROM = 30
const showcaseId = (o: Owned) => `${o.metric}:${o.entry.key}`

/**
 * The character's showcase next to their name: the rare things they picked, or their rarest ones.
 * With `onPick`, a "Change" button opens a picker over their rarest things.
 */
export function Showcase({
  catalog,
  character,
  onPick,
}: {
  catalog: Catalog
  character: Character
  onPick?: (ids: string[] | undefined) => void
}) {
  const rarest = useMemo(() => rarestOwned(catalog, character, PICK_FROM), [catalog, character])
  const byId = useMemo(() => new Map(rarest.map((o) => [showcaseId(o), o])), [rarest])
  // Picks the character no longer has (or that fell out of the rarest) are skipped.
  const picked = (character.showcase ?? []).map((id) => byId.get(id)).filter((o): o is Owned => o != null)
  const shown = picked.length ? picked : rarest.slice(0, SHOWCASE_MAX)
  const [open, setOpen] = useState(false)
  const openEntry = useOpenEntry()
  const [choice, setChoice] = useState<string[]>([])

  if (!rarest.length) return null
  return (
    <div className="showcase">
      {shown.map((o) => (
        <button
          type="button"
          key={showcaseId(o)}
          onClick={() => openEntry?.({ metric: o.metric, key: o.entry.key })}
          className={`showcase-badge tier-${tierOf(o.pct)}`}
          title={`${METRIC_LABEL[o.metric]} · ${o.pct == null ? 'none seen on the Char Bazaar' : `${formatPct(o.pct)} of characters`}`}
        >
          <b>{o.entry.name}</b>
          <small>{o.pct == null ? 'none seen' : formatPct(o.pct)}</small>
        </button>
      ))}
      {onPick && (
        <button
          type="button"
          className="linkish small"
          onClick={() => {
            setChoice(shown.map(showcaseId))
            setOpen(true)
          }}
        >
          Change
        </button>
      )}
      {onPick && (
        <Dialog
          open={open}
          onClose={() => setOpen(false)}
          title="Show off"
          subtitle={`Pick up to ${SHOWCASE_MAX} of your rarest things to show next to your name.`}
          footer={
            <>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  onPick(undefined)
                  setOpen(false)
                }}
              >
                Use my rarest
              </button>
              <span className="grow" />
              <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!choice.length}
                onClick={() => {
                  onPick(choice)
                  setOpen(false)
                }}
              >
                Save
              </button>
            </>
          }
        >
          <ul className="plan-list card">
            {rarest.map((o) => {
              const id = showcaseId(o)
              const on = choice.includes(id)
              return (
                <li key={id} className="plan-row">
                  <CheckButton
                    on={on}
                    label={o.entry.name}
                    onToggle={() =>
                      setChoice((c) => (on ? c.filter((x) => x !== id) : c.length < SHOWCASE_MAX ? [...c, id] : c))
                    }
                  />
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="plan-name">
                      <b>{o.entry.name}</b>
                      <TierBadge pct={o.pct} />
                    </div>
                    <div className="plan-meta">
                      {METRIC_LABEL[o.metric]} · {o.pct == null ? 'none seen' : `${formatPct(o.pct)} of characters`}
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
          <p className="muted small" style={{ marginTop: 8 }}>
            {choice.length} of {SHOWCASE_MAX} picked{choice.length >= SHOWCASE_MAX ? '. Untick one to pick another.' : '.'}
          </p>
        </Dialog>
      )}
    </div>
  )
}
