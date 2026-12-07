import { useId, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode } from 'react'
import {
  holderPct,
  METRIC_LABEL,
  METRIC_SINGULAR,
  normalizeLookup,
  type AnyEntry,
  type Catalog,
  type Metric,
  type MountEntry,
  type OutfitEntry,
} from '../data/catalog'
import { withAchievementUnlocks, type Character } from '../data/characters'
import {
  htmlFromClipboard,
  isTibiaAchievementPageText,
  parseAchievementPage,
  parseNameList,
  PlainTextPasteError,
  type AchievementPageResult,
} from '../lib/importers'
import { outfitFullPct } from '../lib/insights'
import { choiceCollisions, type QuestChoice } from '../lib/questChoices'
import { formatPct, tierOf } from '../lib/rarity'
import { creatureSprites, mountSprite, outfitSprite } from '../lib/sprites'
import { pageSend, useExtension } from '../observer/bridge'
import { IconAlert, IconCheck, IconExternal, IconMount, IconPaste, IconPlus, IconScroll, IconSearch, IconShirt, IconTrophy, IconX } from './icons'
import { Dialog, Sprite, TierBadge } from './ui'
import { fmt, t, tr, useT } from '../i18n'

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
const MOD = isMac ? '⌘' : 'Ctrl'

export function tibiaEditUrl(name: string): string {
  return `https://www.tibia.com/account/?subtopic=accountmanagement&page=changecharacterinformation&name=${encodeURIComponent(
    name,
  ).replace(/%20/g, '+')}`
}

/** Import the achievements list from tibia.com, plus the outfits and mounts it proves. Only adds. */
export function AchievementImportDialog({
  open,
  onClose,
  catalog,
  character,
  onImport,
}: {
  open: boolean
  onClose: () => void
  catalog: Catalog
  character: Character
  /** Earned achievement keys, plus mounts the user ticked where an achievement proves only "one of
   * these"; the caller adds them (and what the achievements unlock) to the character. */
  /** `remove`: achievements on the character that tibia.com says aren't earned. */
  onImport: (ids: string[], mounts: string[], remove: string[]) => void
}) {
  const [result, setResult] = useState<AchievementPageResult | null>(null)
  const [error, setError] = useState<'plain' | 'empty' | null>(null)
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set())
  const extension = useExtension()
  const [fetching, setFetching] = useState(false)
  const [fetchError, setFetchError] = useState<string | null>(null)
  const t = useT()

  function reset() {
    setResult(null)
    setError(null)
    setChosen(new Set())
    setFetchError(null)
    setPicks({})
  }

  /** With the tibia100 extension: read the page with the visitor's own tibia.com login. */
  function fetchFromTibia() {
    setFetching(true)
    setFetchError(null)
    pageSend({ type: 'tibiaAchievementsPage', name: character.name })
      .then(({ html }) => {
        const parsed = parseAchievementPage(html, catalog)
        if (!parsed.listed) throw new Error(t('imp.noneListed', { name: character.name }))
        setError(null)
        setResult(parsed)
        setChosen(new Set())
      })
      .catch((err: unknown) => setFetchError(err instanceof Error ? err.message : String(err)))
      .finally(() => setFetching(false))
  }
  const close = () => {
    reset()
    onClose()
  }

  function onPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    e.preventDefault()
    try {
      const html = htmlFromClipboard(e.clipboardData)
      const parsed = parseAchievementPage(html, catalog)
      if (!parsed.listed) {
        setResult(null)
        setError('empty')
        return
      }
      setError(null)
      setResult(parsed)
      setChosen(new Set())
    } catch (err) {
      setResult(null)
      setError(err instanceof PlainTextPasteError ? 'plain' : 'empty')
    }
  }

  const earnedOnPage = useMemo(
    () => result?.earned.filter((id) => catalog.index.achievement.has(id)) ?? [],
    [result, catalog],
  )
  // The page can show more than one side of a resettable quest (it covers the whole account, and a
  // reset keeps the old side listed). The player picks which side is this character's; the other
  // sides aren't imported.
  const collisions = useMemo(() => choiceCollisions(catalog, earnedOnPage), [catalog, earnedOnPage])
  const [picks, setPicks] = useState<Record<string, number[]>>({})
  /** Sides to import: what the player ticked, else the sides the character already has (all of
   * them when it has none yet). */
  const pickOf = (ch: QuestChoice): number[] => {
    if (picks[ch.id]) return picks[ch.id]!
    const shown = ch.sides.flatMap((s, i) => (s.some((k) => earnedOnPage.includes(k)) ? [i] : []))
    const held = shown.filter((i) => ch.sides[i]!.some((k) => character.achievement.includes(k)))
    return held.length ? held : shown
  }
  const known = useMemo(() => {
    const skip = new Set<string>()
    for (const ch of collisions) {
      const keep = pickOf(ch)
      ch.sides.forEach((s, i) => !keep.includes(i) && s.forEach((k) => skip.add(k)))
    }
    return earnedOnPage.filter((id) => !skip.has(id))
    // pickOf reads picks, earnedOnPage and character
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [earnedOnPage, collisions, picks, character])
  const have = useMemo(() => new Set(character.achievement), [character])
  const fresh = useMemo(() => known.filter((id) => !have.has(id)), [known, have])
  const nameMismatch =
    result?.character && result.character.name.toLowerCase() !== character.name.toLowerCase()
  // The page lists every achievement the character has earned (secret ones included), so anything
  // else on the character is stale. Not when the page is someone else's.
  const stale = useMemo(() => {
    if (!result || nameMismatch) return []
    const earned = new Set(known)
    return character.achievement.filter((id) => catalog.index.achievement.has(id) && !earned.has(id))
  }, [result, nameMismatch, known, character, catalog])
  const merged = useMemo(() => {
    const drop = new Set(stale)
    return [...character.achievement.filter((id) => !drop.has(id)), ...fresh]
  }, [character, fresh, stale])
  const unlocks = useMemo(
    () => withAchievementUnlocks(catalog, { ...character, achievement: merged }),
    [catalog, character, merged],
  )
  const choices = useMemo(() => mountChoices(catalog, character, merged), [catalog, character, merged])
  const mountCount = unlocks.mounts + chosen.size
  const summary = [
    fresh.length ? t('imp.nAch', { n: fresh.length }) : null,
    unlocks.outfits ? t('view.nOutfits', { n: unlocks.outfits }) : null,
    mountCount ? t('view.nMounts', { n: mountCount }) : null,
    unlocks.quests ? t('view.nQuests', { n: unlocks.quests }) : null,
  ].filter(Boolean)
  const stalePoints = stale.reduce((n, id) => n + (catalog.index.achievement.get(id)?.points ?? 0), 0)
  const nothingNew = result != null && summary.length === 0 && stale.length === 0

  const pasteZone = (compact: boolean) => (
    <div className={`paste-zone${compact ? ' compact' : ''}${result ? ' ok' : ''}`}>
      <textarea
        aria-label={t('imp.pasteHere')}
        value=""
        onChange={() => {}}
        onPaste={onPaste}
        autoFocus={!compact}
      />
      <div className="paste-zone-label" aria-hidden>
        {result ? (
          <>
            <span className="paste-ok">
              <IconCheck />
            </span>
            <span className="grow">
              <b>{t('imp.read', { name: result.character?.name ?? t('imp.page') })}</b>
              <span className="muted"> · {t('imp.earnedOf', { n: earnedOnPage.length, total: result.listed })}</span>
            </span>
            <span className="muted small paste-again">{t('imp.pasteAgain')}</span>
          </>
        ) : (
          <>
            <IconPaste />
            <span>{tr('imp.clickPress', { keys: <><kbd>{MOD}</kbd> + <kbd>V</kbd></> })}</span>
          </>
        )}
      </div>
    </div>
  )

  return (
    <Dialog
      open={open}
      onClose={close}
      title={t('view.import')}
      subtitle={result ? t('imp.subResult', { name: character.name }) : t('imp.sub')}
      footer={
        <>
          {result && (
            <span className="dialog-foot-note muted small">
              {nothingNew
                ? t('imp.nothingNew', { name: character.name })
                : summary.length
                  ? [
                      t('imp.adds', { what: summary.join(', ') }),
                      stale.length ? t('imp.removesLower', { what: t('imp.nAch', { n: stale.length }) }) : null,
                    ]
                      .filter(Boolean)
                      .join(', ')
                  : t('imp.removes', { what: t('imp.nAch', { n: stale.length }) })}
            </span>
          )}
          <button type="button" className="btn btn-ghost" onClick={close}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!result || nothingNew}
            onClick={() => {
              onImport(known, [...chosen], stale)
              close()
            }}
          >
            <IconPlus /> {t('imp.applyTo', { name: character.name })}
          </button>
        </>
      }
    >
      {!result ? (
        <div className="stack gap-16">
          {extension && (
            <div className="banner banner-accent">
              <IconCheck />
              <div className="stack gap-8 grow">
                <span>
                  <b>{t('imp.extFound')}</b> {t('imp.extRead', { name: character.name })}
                </span>
                <button type="button" className="btn btn-sm btn-primary" style={{ alignSelf: 'flex-start' }} disabled={fetching} onClick={fetchFromTibia}>
                  {fetching ? t('imp.reading') : t('imp.importTibia')}
                </button>
                {fetchError && <span className="small">{fetchError}</span>}
              </div>
            </div>
          )}
          {extension && <p className="muted small">{t('imp.orCopy')}</p>}
          <ol className="howto">
            <li>
              <div>
                <b>{t('imp.step1')}</b>
                <p>
                  {tr('imp.step1Text', { am: <i>Account Management</i>, edit: <i>Edit</i>, name: character.name })}
                </p>
                <a className="btn btn-sm" style={{ marginTop: 8 }} href={tibiaEditUrl(character.name)} target="_blank" rel="noreferrer">
                  {t('imp.openTibia')} <IconExternal />
                </a>
              </div>
            </li>
            <li>
              <div>
                <b>{t('imp.step2')}</b>
                <p>{tr('imp.step2Text', { a: <><kbd>{MOD}</kbd> + <kbd>A</kbd></>, c: <><kbd>{MOD}</kbd> + <kbd>C</kbd></> })}</p>
              </div>
            </li>
            <li>
              <div className="stack gap-8">
                <b>{t('imp.step3')}</b>
                {pasteZone(false)}
              </div>
            </li>
          </ol>
        </div>
      ) : (
        <div className="import-result">
          {pasteZone(true)}
          {nameMismatch && (
            <div className="banner">
              <IconAlert />
              <span>
                {tr('imp.mismatch', { other: <b>{result.character!.name}</b>, name: character.name })}
              </span>
            </div>
          )}
          <ImportSection
            icon={<IconTrophy />}
            title={t('metric.achievement')}
            added={fresh.length}
            note={
              known.length === fresh.length
                ? t('imp.earned', { n: known.length })
                : `${t('imp.earned', { n: known.length })} · ${t('imp.alreadyOn', { n: known.length - fresh.length, name: character.name })}`
            }
            empty={t('imp.allAlready', { n: known.length, name: character.name })}
          >
            <ChipList
              items={fresh
                .map((id) => catalog.index.achievement.get(id)!)
                .map((a) => ({ key: a.key, name: a.name, pct: holderPct(catalog, 'achievement', a) }))
                .sort((a, b) => (a.pct ?? -1) - (b.pct ?? -1))}
            />
          </ImportSection>
          {collisions.length > 0 && (
            <ImportSection
              icon={<IconScroll />}
              title={t('imp.questResets')}
              added={collisions.length}
              note={t('imp.questResetsNote')}
            >
              <div className="stack gap-12">
                {collisions.map((ch) => (
                  <ResetChoice key={ch.id} catalog={catalog} choice={ch} onPage={earnedOnPage} picked={pickOf(ch)} onChange={(p) => setPicks((prev) => ({ ...prev, [ch.id]: p }))} />
                ))}
              </div>
            </ImportSection>
          )}
          {stale.length > 0 && (
            <ImportSection
              icon={<IconTrophy />}
              title={t('imp.removedFrom', { name: character.name })}
              added={stale.length}
              removed
              note={t('imp.staleNote', { n: stalePoints })}
              empty=""
            >
              <ChipList
                items={stale
                  .map((id) => catalog.index.achievement.get(id)!)
                  .map((a) => ({ key: a.key, name: a.name, pct: holderPct(catalog, 'achievement', a) }))}
              />
            </ImportSection>
          )}
          <UnlockSections
            catalog={catalog}
            character={character}
            unlocks={unlocks}
            choices={choices}
            chosen={chosen}
            onChoose={(key) =>
              setChosen((prev) => {
                const next = new Set(prev)
                if (next.has(key)) next.delete(key)
                else next.add(key)
                return next
              })
            }
          />
        </div>
      )}

      {error === 'plain' && (
        <div className="banner banner-danger" style={{ marginTop: 16 }}>
          <IconAlert />
          <span>
            {tr('imp.plainText', { keys: <><kbd>{MOD}</kbd> + <kbd>U</kbd></> })}
          </span>
        </div>
      )}
      {error === 'empty' && (
        <div className="banner banner-danger" style={{ marginTop: 16 }}>
          <IconAlert />
          <span>
            {t('imp.notEditPage')}
          </span>
        </div>
      )}
    </Dialog>
  )
}

const addonLabel = (n: number) => [t('imp.addon0'), t('imp.addon1'), t('imp.addon2'), t('imp.addon3')][n]

/** One category of what an import adds: icon, title, how many are new, then the items. */
function ImportSection({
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

type Chip = { key: string; name: string; pct: number | null; sprite?: string | string[] | null; detail?: string }

const CHIP_LIMIT = 24

/** Chips, rarest first as given; long lists are cut with a "show all" toggle. */
function ChipList({ items }: { items: Chip[] }) {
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
function UnlockSections({
  catalog,
  character,
  unlocks: u,
  choices = [],
  chosen,
  onChoose,
}: {
  catalog: Catalog
  character: Character
  unlocks: ReturnType<typeof withAchievementUnlocks>
  choices?: MountChoice[]
  chosen?: ReadonlySet<string>
  onChoose?: (key: string) => void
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

type MountChoice = { ach: string; achName: string; mounts: { entry: MountEntry; owned: boolean }[] }

/** Achievements that prove "one of these mounts" (e.g. any one of three sleighs), when the character
 * doesn't already have every mount in the group. */
function mountChoices(catalog: Catalog, character: Character, achievements: string[]): MountChoice[] {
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
function UnlockPreview({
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

const PICK_LIMIT = 8

type Pick = { key: string; name: string; pct: number | null }

function thumbOf(metric: Metric, entry: AnyEntry): string | string[] | null {
  switch (metric) {
    case 'bestiary':
    case 'bosstiary':
      return creatureSprites(entry)
    case 'outfit': {
      const o = entry as OutfitEntry
      return outfitSprite(o.male ?? o.female, 0)
    }
    case 'mount': {
      const m = entry as MountEntry
      return mountSprite(m.ids[0] ?? m.key)
    }
    default:
      return null
  }
}

/**
 * Pick several entries by name: type to get suggestions (arrow keys + Enter, or click), picked
 * ones become chips. Pasting a list of names (one per line or comma-separated) picks every match.
 */
export function AddItemsDialog({
  open,
  onClose,
  catalog,
  metric,
  owned,
  onAdd,
  onTibiaPage,
  character,
}: {
  open: boolean
  onClose: () => void
  catalog: Catalog
  metric: Metric
  owned: ReadonlySet<string>
  onAdd: (keys: string[]) => void
  /** Open the Tibia.com achievements import instead (offered when that page is pasted here). */
  onTibiaPage?: () => void
  /** The character being edited: achievements show the outfits/mounts they would add. */
  character?: Character
}) {
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<Pick[]>([])
  const [active, setActive] = useState(0)
  const [unmatched, setUnmatched] = useState<string[]>([])
  const [tibiaPage, setTibiaPage] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const listId = useId()
  const label = METRIC_LABEL[metric].toLowerCase()
  const t = useT()

  const index = useMemo(
    () =>
      (catalog[metric] as AnyEntry[]).map((entry) => ({
        entry,
        norm: normalizeLookup(entry.name),
        words: entry.name.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean),
        pct: holderPct(catalog, metric, entry),
      })),
    [catalog, metric],
  )
  const byKey = useMemo(() => new Map(index.map((x) => [x.entry.key, x])), [index])

  const suggestions = useMemo(() => {
    const q = normalizeLookup(query)
    if (!q) return []
    const lower = query.trim().toLowerCase()
    const scored: { x: (typeof index)[number]; score: number }[] = []
    for (const x of index) {
      let score: number
      if (x.norm === q) score = 0
      else if (x.norm.startsWith(q)) score = 1
      else if (x.words.some((w) => w.startsWith(lower))) score = 2
      else if (x.norm.includes(q)) score = 3
      else continue
      scored.push({ x, score })
    }
    scored.sort((a, b) => a.score - b.score || a.x.entry.name.length - b.x.entry.name.length)
    return scored.slice(0, PICK_LIMIT).map((s) => s.x)
  }, [index, query])

  const pickedKeys = new Set(picked.map((p) => p.key))

  function pick(key: string) {
    const x = byKey.get(key)
    if (!x || owned.has(key)) return
    setPicked((prev) => (prev.some((p) => p.key === key) ? prev : [...prev, { key, name: x.entry.name, pct: x.pct }]))
    setQuery('')
    setActive(0)
    inputRef.current?.focus()
  }

  function onPaste(e: ClipboardEvent<HTMLInputElement>) {
    const text = e.clipboardData.getData('text/plain')
    if (!/[\n,;]/.test(text)) return
    e.preventDefault()
    if (isTibiaAchievementPageText(text)) {
      setTibiaPage(true)
      return
    }
    setTibiaPage(false)
    const res = parseNameList(text, catalog, metric)
    const fresh = res.matches.filter((m) => !owned.has(m.key))
    setPicked((prev) => {
      const have = new Set(prev.map((p) => p.key))
      return [
        ...prev,
        ...fresh.filter((m) => !have.has(m.key)).map((m) => ({ key: m.key, name: m.name, pct: byKey.get(m.key)?.pct ?? null })),
      ]
    })
    setUnmatched(res.unmatched)
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown' && suggestions.length) {
      e.preventDefault()
      setActive((a) => (a + 1) % suggestions.length)
    } else if (e.key === 'ArrowUp' && suggestions.length) {
      e.preventDefault()
      setActive((a) => (a - 1 + suggestions.length) % suggestions.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const s = suggestions[active]
      if (s) pick(s.entry.key)
    } else if (e.key === 'Backspace' && !query && picked.length) {
      setPicked((prev) => prev.slice(0, -1))
    }
  }

  const close = () => {
    setQuery('')
    setPicked([])
    setUnmatched([])
    setTibiaPage(false)
    onClose()
  }

  return (
    <Dialog
      open={open}
      onClose={close}
      title={t('view.add', { what: label })}
      subtitle={t('imp.addSub')}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={close}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!picked.length}
            onClick={() => {
              onAdd(picked.map((p) => p.key))
              close()
            }}
          >
            {picked.length
              ? t('imp.addN', { n: picked.length, what: picked.length === 1 ? METRIC_SINGULAR[metric] : label })
              : t('imp.add')}
          </button>
        </>
      }
    >
      <div className="picker">
        <label className="search">
          <IconSearch />
          <input
            ref={inputRef}
            className="input"
            type="search"
            autoFocus
            role="combobox"
            aria-expanded={suggestions.length > 0}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={suggestions[active] ? `${listId}-${active}` : undefined}
            aria-label={t('cat.search', { what: label })}
            placeholder={t('imp.typeName', { what: METRIC_SINGULAR[metric] })}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setActive(0)
            }}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
          />
        </label>
        {tibiaPage && (
          <div className="banner banner-danger">
            <IconAlert />
            <span className="grow">
              {t('imp.thatsPage')} {onTibiaPage ? t('imp.importInstead') : ''}
            </span>
            {onTibiaPage && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  close()
                  onTibiaPage()
                }}
              >
                {t('view.import')}
              </button>
            )}
          </div>
        )}
        {query.trim() && (
          <ul className="picker-list" id={listId} role="listbox" aria-label={t('imp.suggestions')}>
            {suggestions.length === 0 ? (
              <li className="picker-empty muted small">{t('imp.noMatch', { what: label, query: query.trim() })}</li>
            ) : (
              suggestions.map((x, i) => {
                const mine = owned.has(x.entry.key)
                const chosen = pickedKeys.has(x.entry.key)
                const thumb = thumbOf(metric, x.entry)
                return (
                  <li
                    key={x.entry.key}
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={i === active}
                    aria-disabled={mine || chosen}
                    className={`picker-opt${i === active ? ' active' : ''}${mine || chosen ? ' disabled' : ''}`}
                    onMouseEnter={() => setActive(i)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pick(x.entry.key)}
                  >
                    {thumb && (
                      <span className="thumb">
                        <Sprite src={thumb} alt="" />
                      </span>
                    )}
                    <span className="grow nm">{x.entry.name}</span>
                    {mine ? (
                      <span className="muted small">{t('imp.alreadyYoursCap')}</span>
                    ) : chosen ? (
                      <span className="muted small">{t('imp.picked')}</span>
                    ) : (
                      <>
                        <TierBadge pct={x.pct} />
                        <span className="muted small num">{x.pct == null ? '' : formatPct(x.pct)}</span>
                      </>
                    )}
                  </li>
                )
              })
            )}
          </ul>
        )}
        {picked.length > 0 && (
          <div>
            <div className="field-label" style={{ marginBottom: 6 }}>
              {t('imp.pickedN', { n: picked.length })}
            </div>
            <div className="match-list">
              {picked.map((p) => (
                <span key={p.key} className={`match chip tier-${tierOf(p.pct)}`}>
                  {p.name}
                  <button
                    type="button"
                    aria-label={t('imp.remove', { name: p.name })}
                    onClick={() => setPicked((prev) => prev.filter((x) => x.key !== p.key))}
                  >
                    <IconX />
                  </button>
                </span>
              ))}
            </div>
          </div>
        )}
        {metric === 'achievement' && character && picked.length > 0 && (
          <UnlockPreview
            catalog={catalog}
            character={character}
            achievements={[...character.achievement, ...picked.map((p) => p.key)]}
          />
        )}
        {unmatched.length > 0 && (
          <div>
            <div className="field-label" style={{ marginBottom: 6 }}>
              {t('imp.unmatched', { n: unmatched.length })}
            </div>
            <div className="match-list">
              {unmatched.map((u, i) => (
                <span key={`${u}-${i}`} className="match bad">
                  {u}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </Dialog>
  )
}

/** One resettable quest: a column per side shown on the page, ticked when it's imported. */
function ResetChoice({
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
  const listed = new Set(onPage)
  const sides = choice.sides.map((s, i) => ({ i, keys: s.filter((k) => listed.has(k)) })).filter((s) => s.keys.length)
  const t = useT()
  const points = (keys: string[]) => keys.reduce((n, k) => n + (catalog.index.achievement.get(k)?.points ?? 0), 0)
  const toggle = (i: number) => {
    const next = picked.includes(i) ? picked.filter((x) => x !== i) : [...picked, i].sort()
    if (next.length) onChange(next) // at least one side stays
  }
  return (
    <fieldset className="reset-choice">
      <legend>{choice.quest}</legend>
      <div className="reset-cols">
        {sides.map((s) => {
          const on = picked.includes(s.i)
          return (
            <label key={s.i} className={`reset-col${on ? ' on' : ''}`}>
              <input type="checkbox" checked={on} onChange={() => toggle(s.i)} />
              <span className="stack gap-4">
                {s.keys.map((k) => (
                  <b key={k}>{catalog.index.achievement.get(k)?.name}</b>
                ))}
                <span className="muted small">{t('details.points', { n: points(s.keys) })}</span>
              </span>
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}
