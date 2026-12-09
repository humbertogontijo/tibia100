import { useMemo, useState } from 'react'
import { CharacterLink } from './OpenCharacter'
import { METRIC_LABEL, type Catalog } from '../data/catalog'
import type { Character } from '../data/characters'
import { AXES, AXIS_LABEL, axisShare, completionOf } from '../lib/completion'
import { useCountResets, useScoreParts } from '../data/prefs'
import { rarestOwned, type Owned } from '../lib/insights'
import { formatPct, tierOf } from '../lib/rarity'
import { outfitSprite } from '../lib/sprites'
import { defaultLook, lookForSex, type CharacterLook } from '../lib/outfitLook'
import { LookSprite } from './LookSprite'
import { IconEdit, IconShirt } from './icons'
import { ScoreBadge } from './Completion'
import { useOpenEntry } from './EntryDetails'
import { CheckButton, Dialog, Sprite } from './ui'
import { EntryArt, Slot } from './Slot'
import { t, useLang } from '../i18n'

/** The character's look: the one picked in the outfit editor, else their rarest owned outfit, else a monogram. */
export function Avatar({
  catalog,
  character,
  large,
  small,
  onCustomize,
}: {
  catalog: Catalog | null
  character: Character
  large?: boolean
  small?: boolean
  /** Makes the avatar a button that opens the outfit editor. */
  onCustomize?: () => void
}) {
  let look: CharacterLook | null = null
  let fallback: string | null = null
  if (catalog) {
    if (character.look) look = { ...character.look, outfit: lookForSex(catalog, character.look.outfit, character.sex) }
    else {
      // The automatic look: drawn like a picked one (so it animates), the static sprite until then.
      look = defaultLook(catalog, character)
      if (look) fallback = outfitSprite(look.outfit, look.addons)
    }
  }
  const className = large ? 'avatar avatar-lg' : small ? 'avatar avatar-sm' : 'avatar'
  const art = look ? (
    <LookSprite look={look} fallback={fallback} alt={character.name} />
  ) : (
    <Sprite src={null} alt={character.name} />
  )
  if (onCustomize)
    return (
      <button
        type="button"
        className={`${className} avatar-edit`}
        onClick={onCustomize}
        title={t('look.customize')}
        aria-label={t('look.customize')}
      >
        {art}
        <span className="avatar-edit-badge" aria-hidden>
          <IconShirt />
        </span>
      </button>
    )
  return <span className={className}>{art}</span>
}

export function characterMeta(c: Character): string[] {
  return [c.level != null ? t('plan.level', { level: c.level }) : null, c.vocation || null, c.world || null].filter(
    (x): x is string => Boolean(x),
  )
}

export function CharacterCard({ catalog, character }: { catalog: Catalog | null; character: Character }) {
  const [parts] = useScoreParts()
  const [resets] = useCountResets()
  useLang()
  const completion = catalog ? completionOf(catalog, character, parts, resets) : null
  return (
    <CharacterLink id={character.id} className="card char-card">
      <div className="head">
        <Avatar catalog={catalog} character={character} />
        <div className="grow">
          <h3>{character.name}</h3>
          <div className="meta">{characterMeta(character).join(' · ') || t('acct.noDetails')}</div>
        </div>
        {character.source.kind === 'shared' && <span className="badge tier-common">{t('card.friend')}</span>}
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
        <span className="muted small">{t('card.fillIn')}</span>
      )}
    </CharacterLink>
  )
}

export function RareTile({ item, sub }: { item: Owned; sub?: string }) {
  useLang()
  const tier = tierOf(item.pct)
  return (
    <div className={`rare-tile tier-${tier}`}>
      <Slot tier={tier} size={40}>
        <EntryArt metric={item.metric} entry={item.entry} addons={item.addons} />
      </Slot>
      <div className="grow">
        <div className="name" title={item.entry.name}>
          {item.entry.name}
        </div>
        <div className="sub">
          {sub ?? METRIC_LABEL[item.metric]} · {item.pct == null ? t('card.noneSeen') : formatPct(item.pct)}
        </div>
      </div>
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
  useLang()

  if (!rarest.length) return null
  return (
    <div className="showcase">
      {shown.map((o) => (
        <button
          type="button"
          key={showcaseId(o)}
          onClick={() => openEntry?.({ metric: o.metric, key: o.entry.key })}
          className={`showcase-badge tier-${tierOf(o.pct)}`}
          title={`${METRIC_LABEL[o.metric]} · ${o.pct == null ? t('card.noneSeenBazaar') : t('card.pctOfChars', { pct: formatPct(o.pct) })}`}
        >
          <b>{o.entry.name}</b>
          <small>{o.pct == null ? t('card.noneSeen') : formatPct(o.pct)}</small>
        </button>
      ))}
      {onPick && (
        <button
          type="button"
          className="showcase-edit"
          title={t('card.change')}
          aria-label={t('card.change')}
          onClick={() => {
            setChoice(shown.map(showcaseId))
            setOpen(true)
          }}
        >
          <IconEdit />
        </button>
      )}
      {onPick && (
        <Dialog
          open={open}
          onClose={() => setOpen(false)}
          title={t('card.showOff')}
          subtitle={t('card.showOffSub', { n: SHOWCASE_MAX })}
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
                {t('card.useRarest')}
              </button>
              <span className="grow" />
              <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>
                {t('common.cancel')}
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
                {t('common.save')}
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
                  <Slot pct={o.pct}>
                    <EntryArt metric={o.metric} entry={o.entry} addons={o.addons} />
                  </Slot>
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="plan-name">
                      <b>{o.entry.name}</b>
                    </div>
                    <div className="plan-meta">
                      {METRIC_LABEL[o.metric]} · {o.pct == null ? t('card.noneSeen') : t('card.pctOfChars', { pct: formatPct(o.pct) })}
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
          <p className="muted small" style={{ marginTop: 8 }}>
            {t('card.picked', { n: choice.length, max: SHOWCASE_MAX })}
            {choice.length >= SHOWCASE_MAX ? ` ${t('card.untick')}` : ''}
          </p>
        </Dialog>
      )}
    </div>
  )
}
