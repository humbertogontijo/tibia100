/** The sections an import dialog shows: what it adds, what that unlocks, and quest sides to pick. */
import { useMemo, useState, type ReactNode } from 'react'
import { holderPct, titlePct, type Catalog, type MountEntry, type OutfitEntry } from '../data/catalog'
import { withAchievementUnlocks, type Character } from '../data/characters'
import { titleName } from '../lib/titles'
import { outfitFullPct } from '../lib/insights'
import { wornSide, type OutfitChoice, type QuestChoice } from '../lib/questChoices'
import { formatPct, tierOf } from '../lib/rarity'
import { mountSprite, outfitSprite } from '../lib/sprites'
import { IconCheck, IconCrown, IconMount, IconScroll, IconShirt } from './icons'
import { Sprite } from './ui'
import { fmt, t, useT } from '../i18n'

const addonLabel = (n: number) => [t('imp.addon0'), t('imp.addon1'), t('imp.addon2'), t('imp.addon3')][n]

/** One category of what an import adds: icon, title, how many are new, then the items. */
export function ImportSection({
  icon,
  title,
  added,
  note,
  empty,
  children,
  extra,
  removed = false,
}: {
  icon: ReactNode
  title: string
  added: number
  note?: string
  empty?: string
  children: ReactNode
  /** Always shown below (e.g. choices that aren't counted until picked). */
  extra?: ReactNode
  /** The count is taken away, not added. */
  removed?: boolean
}) {
  return (
    <section className={`import-section${added ? '' : ' none'}`}>
      <header>
        <span className="import-ico">{icon}</span>
        <div className="grow">
          <h3>{title}</h3>
          {note && <div className="muted small">{note}</div>}
        </div>
        <span className="import-count num">{added ? `${removed ? '−' : '+'}${fmt(added)}` : '0'}</span>
      </header>
      {added ? children : empty && !extra ? <p className="muted small">{empty}</p> : null}
      {extra}
    </section>
  )
}

export type Chip = { key: string; name: string; pct: number | null; sprite?: string | string[] | null; detail?: string }

const CHIP_LIMIT = 24

/** Chips, rarest first as given; long lists are cut with a "show all" toggle. */
export function ChipList({ items }: { items: Chip[] }) {
  const [all, setAll] = useState(false)
  const shown = all ? items : items.slice(0, CHIP_LIMIT)
  const t = useT()
  return (
    <div className="chip-list">
      {shown.map((c) => (
        <span key={c.key} className={`match chip${c.sprite ? ' unlock' : ''} tier-${tierOf(c.pct)}`} title={c.pct == null ? undefined : t('card.pctOfChars', { pct: formatPct(c.pct) })}>
          {c.sprite && <Sprite src={c.sprite} alt="" />}
          {c.name}
          {c.detail && <span className="muted"> · {c.detail}</span>}
        </span>
      ))}
      {items.length > CHIP_LIMIT && (
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAll(!all)}>
          {all ? t('imp.showFewer') : t('imp.showAll', { n: items.length })}
        </button>
      )}
    </div>
  )
}

/** The outfits, mounts and quest lines an import adds (what the achievements prove, plus the starting outfits). */
export function UnlockSections({
  catalog,
  character,
  unlocks: u,
  choices = [],
  chosen,
  onChoose,
  outfitConflicts = [],
  outfitPicks = {},
  onPickOutfit,
}: {
  catalog: Catalog
  character: Character
  unlocks: ReturnType<typeof withAchievementUnlocks>
  choices?: MountChoice[]
  chosen?: ReadonlySet<string>
  onChoose?: (key: string) => void
  outfitConflicts?: OutfitChoice[]
  outfitPicks?: Record<string, number>
  onPickOutfit?: (id: string, side: number) => void
}) {
  const outfits: Chip[] = u.addedOutfits.map(({ key, from, to }) => {
    const o = catalog.index.outfit.get(key)!
    return {
      key,
      name: o.name,
      pct: outfitFullPct(catalog, o),
      sprite: outfitSprite(character.sex === 'female' ? (o.female ?? o.male) : (o.male ?? o.female), to),
      detail: from == null ? addonLabel(to) : `${addonLabel(from)} → ${addonLabel(to)}`,
    }
  })
  for (const { key, from, to } of u.removedOutfits) {
    const o = catalog.index.outfit.get(key)!
    outfits.push({
      key: `${key}-off`,
      name: o.name,
      pct: outfitFullPct(catalog, o),
      sprite: outfitSprite(character.sex === 'female' ? (o.female ?? o.male) : (o.male ?? o.female), from),
      detail: to == null ? t('imp.takenOff') : `${addonLabel(from)} → ${addonLabel(to)}`,
    })
  }
  const mounts: Chip[] = u.addedMounts.map((key) => {
    const m = catalog.index.mount.get(key)!
    return { key, name: m.name, pct: holderPct(catalog, 'mount', m), sprite: mountSprite(m.ids[0] ?? m.key) }
  })
  const quests: Chip[] = u.addedQuests.map((key) => {
    const q = catalog.index.quest.get(key)!
    const by = q.ach?.map((a) => catalog.index.achievement.get(a)?.name).filter(Boolean)
    return { key, name: q.name, pct: holderPct(catalog, 'quest', q), detail: by?.length ? t('imp.via', { names: by.join(', ') }) : undefined }
  })
  const byRarity = (a: Chip, b: Chip) => (a.pct ?? -1) - (b.pct ?? -1)
  return (
    <>
      <ImportSection
        icon={<IconShirt />}
        title={t('metric.outfit')}
        added={outfits.length}
        note={t('imp.outfitsNote')}
        empty={t('imp.outfitsEmpty')}
        extra={
          outfitConflicts.length > 0 && onPickOutfit ? (
            <QuestSides note={t('imp.outfitOneSide')}>
              {outfitConflicts.map((ch) => (
                <OutfitSideChoice
                  key={ch.id}
                  catalog={catalog}
                  character={character}
                  choice={ch}
                  picked={outfitPicks[ch.id]}
                  onPick={(side) => onPickOutfit(ch.id, side)}
                />
              ))}
            </QuestSides>
          ) : null
        }
      >
        <ChipList items={outfits.sort(byRarity)} />
      </ImportSection>
      <ImportSection
        icon={<IconMount />}
        title={t('metric.mount')}
        added={mounts.length + (chosen?.size ?? 0)}
        note={t('imp.mountsNote')}
        empty={t('imp.mountsEmpty')}
        extra={
          choices.length > 0 && onChoose ? (
            <div className="mount-choices">
              {choices.map((g) => (
                <div key={g.ach} className="mount-choice">
                  <p className="small">
                    <b>{g.achName}</b>
                    <span className="muted"> {t('imp.provesOne')}</span>
                  </p>
                  <div className="chip-list">
                    {g.mounts.map(({ entry: m, owned }) => {
                      const on = owned || chosen!.has(m.key)
                      return (
                        <button
                          key={m.key}
                          type="button"
                          className={`match chip unlock choice tier-${tierOf(holderPct(catalog, 'mount', m))}${on ? ' on' : ''}`}
                          aria-pressed={on}
                          disabled={owned}
                          title={owned ? t('imp.alreadyOnThis') : undefined}
                          onClick={() => onChoose(m.key)}
                        >
                          <span className="choice-box">{on && <IconCheck />}</span>
                          <Sprite src={mountSprite(m.ids[0] ?? m.key)} alt="" />
                          {m.name}
                          {owned && <span className="muted"> · {t('imp.alreadyYours')}</span>}
                        </button>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          ) : null
        }
      >
        <ChipList items={mounts.sort(byRarity)} />
      </ImportSection>
      <ImportSection
        icon={<IconScroll />}
        title={t('metric.quest')}
        added={quests.length}
        note={t('imp.questsNote')}
        empty={t('imp.questsEmpty')}
      >
        <ChipList items={quests.sort(byRarity)} />
      </ImportSection>
    </>
  )
}

/** Titles the imported data proves (they count without a tick), and any it stops proving. */
export function TitleSection({
  catalog,
  character,
  added,
  removed,
}: {
  catalog: Catalog
  character: Character
  added: string[]
  removed: string[]
}) {
  const t = useT()
  const chips = (keys: string[], off: boolean): Chip[] =>
    keys.map((k) => {
      const e = catalog.titleIndex.get(k)!
      return { key: off ? `${k}-off` : k, name: titleName(e, character), pct: titlePct(catalog, e), detail: off ? t('imp.takenOff') : undefined }
    })
  const byRarity = (a: Chip, b: Chip) => (a.pct ?? -1) - (b.pct ?? -1)
  return (
    <ImportSection
      icon={<IconCrown />}
      title={t('part.titles')}
      added={added.length || removed.length}
      removed={added.length === 0}
      note={t('imp.titlesNote')}
      empty={t('imp.titlesEmpty')}
    >
      <ChipList items={[...chips(added, false).sort(byRarity), ...chips(removed, true)]} />
    </ImportSection>
  )
}

/** The quest-reset picks at the foot of a section: a heading and note, then one group per quest. */
export function QuestSides({ note, children }: { note: string; children: ReactNode }) {
  const t = useT()
  return (
    <div className="mount-choices quest-sides">
      <p className="small">
        <b>{t('imp.questResets')}</b>
        <span className="muted"> · {note}</span>
      </p>
      {children}
    </div>
  )
}

/** One quest's sides as cards. `multi`: checkboxes (achievements: a reset keeps every side's);
 * else radios (outfits: only the side done last is worn). */
function SideCards({
  quest,
  name,
  multi,
  sides,
}: {
  quest: string
  /** Groups the radios. */
  name: string
  multi: boolean
  sides: { side: number; on: boolean; onToggle: () => void; body: ReactNode }[]
}) {
  return (
    <fieldset className="reset-choice" role={multi ? undefined : 'radiogroup'}>
      <legend>{quest}</legend>
      <div className="reset-cols">
        {sides.map((s) => (
          <label key={s.side} className={`reset-col${s.on ? ' on' : ''}`}>
            <input type={multi ? 'checkbox' : 'radio'} name={name} checked={s.on} onChange={s.onToggle} />
            <span className="stack gap-4">{s.body}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

/** Achievements: tick the sides of a quest this character did (any number; the rest aren't imported). */
export function AchievementSideChoice({
  catalog,
  choice,
  onPage,
  picked,
  onChange,
}: {
  catalog: Catalog
  choice: QuestChoice
  onPage: string[]
  picked: number[]
  onChange: (sides: number[]) => void
}) {
  const t = useT()
  const listed = new Set(onPage)
  const points = (keys: string[]) => keys.reduce((n, k) => n + (catalog.index.achievement.get(k)?.points ?? 0), 0)
  const toggle = (i: number) => {
    const next = picked.includes(i) ? picked.filter((x) => x !== i) : [...picked, i].sort()
    if (next.length) onChange(next) // at least one side stays
  }
  return (
    <SideCards
      quest={choice.quest}
      name={`ach-${choice.id}`}
      multi
      sides={choice.sides
        .map((s, i) => ({ i, keys: s.filter((k) => listed.has(k)) }))
        .filter((s) => s.keys.length)
        .map((s) => ({
          side: s.i,
          on: picked.includes(s.i),
          onToggle: () => toggle(s.i),
          body: (
            <>
              {s.keys.map((k) => (
                <b key={k}>{catalog.index.achievement.get(k)?.name}</b>
              ))}
              <span className="muted small">{t('details.points', { n: points(s.keys) })}</span>
            </>
          ),
        }))}
    />
  )
}

/** Outfits: of the sides kept, pick the one whose outfit this character wears (just one). */
function OutfitSideChoice({
  catalog,
  character,
  choice,
  picked,
  onPick,
}: {
  catalog: Catalog
  character: Character
  choice: OutfitChoice
  picked: number | undefined
  onPick: (side: number) => void
}) {
  const t = useT()
  const worn = wornSide(choice, character.outfit)
  const look = (o: OutfitEntry) => (character.sex === 'female' ? (o.female ?? o.male) : (o.male ?? o.female))
  return (
    <SideCards
      quest={choice.quest}
      name={`outfit-${choice.id}`}
      multi={false}
      sides={choice.sides.map((s) => ({
        side: s.side,
        on: picked === s.side,
        onToggle: () => onPick(s.side),
        body: s.outfits.map((x) => {
          const o = catalog.index.outfit.get(x.key)!
          return (
            <span key={x.key} className="reset-outfit">
              <Sprite src={outfitSprite(look(o), x.addons)} alt="" />
              <span className="stack">
                <b>{o.name}</b>
                <span className="muted small">
                  {o.addonRule === 'none' ? null : addonLabel(x.addons)}
                  {worn === s.side ? ` · ${t('imp.alreadyYours')}` : null}
                </span>
              </span>
            </span>
          )
        }),
      }))}
    />
  )
}

export type MountChoice = { ach: string; achName: string; mounts: { entry: MountEntry; owned: boolean }[] }

/** Achievements that prove "one of these mounts" (e.g. any one of three sleighs), when the character
 * doesn't already have every mount in the group. */
export function mountChoices(catalog: Catalog, character: Character, achievements: string[]): MountChoice[] {
  const have = new Set(achievements)
  const mine = new Set(character.mount)
  const groups = new Map<string, MountEntry[]>()
  for (const m of catalog.mount) {
    if (!m.achOneOf || !have.has(m.achOneOf)) continue
    groups.set(m.achOneOf, [...(groups.get(m.achOneOf) ?? []), m])
  }
  return [...groups]
    .filter(([, ms]) => ms.some((m) => !mine.has(m.key)))
    .map(([ach, ms]) => ({
      ach,
      achName: catalog.index.achievement.get(ach)?.name ?? ach,
      mounts: ms.map((entry) => ({ entry, owned: mine.has(entry.key) })),
    }))
}

/** Picker variant: only shown once the picked achievements unlock something. */

export function UnlockPreview({
  catalog,
  character,
  achievements,
}: {
  catalog: Catalog
  character: Character
  achievements: string[]
}) {
  const u = useMemo(
    () => withAchievementUnlocks(catalog, { ...character, achievement: [...new Set(achievements)] }),
    [catalog, character, achievements],
  )
  if (!u.outfits && !u.mounts && !u.quests) return null
  return (
    <div className="import-result">
      <UnlockSections catalog={catalog} character={character} unlocks={u} />
    </div>
  )
}
