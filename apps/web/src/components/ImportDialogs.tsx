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
        if (!parsed.listed) throw new Error(`tibia.com did not list any achievements for ${character.name}.`)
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
    fresh.length ? plural(fresh.length, 'achievement') : null,
    unlocks.outfits ? plural(unlocks.outfits, 'outfit') : null,
    mountCount ? plural(mountCount, 'mount') : null,
    unlocks.quests ? plural(unlocks.quests, 'quest line') : null,
  ].filter(Boolean)
  const stalePoints = stale.reduce((n, id) => n + (catalog.index.achievement.get(id)?.points ?? 0), 0)
  const nothingNew = result != null && summary.length === 0 && stale.length === 0

  const pasteZone = (compact: boolean) => (
    <div className={`paste-zone${compact ? ' compact' : ''}${result ? ' ok' : ''}`}>
      <textarea
        aria-label="Paste the Tibia.com page here"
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
              <b>{result.character?.name ?? 'Page'} read</b>
              <span className="muted">
                {' '}
                · {earnedOnPage.length} of {result.listed} achievements earned
              </span>
            </span>
            <span className="muted small paste-again">Paste again to replace</span>
          </>
        ) : (
          <>
            <IconPaste />
            <span>
              Click here and press <kbd>{MOD}</kbd> + <kbd>V</kbd>
            </span>
          </>
        )}
      </div>
    </div>
  )

  return (
    <Dialog
      open={open}
      onClose={close}
      title="Import from Tibia.com"
      subtitle={
        result
          ? `Tibia.com's list replaces ${character.name}'s achievements; outfits, mounts and quest lines are only added.`
          : 'Takes about a minute. Nothing is sent anywhere: the page is read right here in your browser.'
      }
      footer={
        <>
          {result && (
            <span className="dialog-foot-note muted small">
              {nothingNew
                ? `Nothing new for ${character.name}`
                : [
                    summary.length ? `Adds ${summary.join(', ')}` : null,
                    stale.length ? `removes ${plural(stale.length, 'achievement')}` : null,
                  ]
                    .filter(Boolean)
                    .join(', ')
                    .replace(/^r/, 'R')}
            </span>
          )}
          <button type="button" className="btn btn-ghost" onClick={close}>
            Cancel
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
            <IconPlus /> Apply to {character.name}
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
                  <b>tibia100 extension found.</b> Read {character.name}'s achievements straight from tibia.com, using your login
                  in this browser.
                </span>
                <button type="button" className="btn btn-sm btn-primary" style={{ alignSelf: 'flex-start' }} disabled={fetching} onClick={fetchFromTibia}>
                  {fetching ? 'Reading tibia.com…' : 'Import from tibia.com'}
                </button>
                {fetchError && <span className="small">{fetchError}</span>}
              </div>
            </div>
          )}
          {extension && <p className="muted small">Or copy the page yourself:</p>}
          <ol className="howto">
            <li>
              <div>
                <b>Open your character's page on Tibia.com</b>
                <p>
                  Log in, go to <i>Account Management</i> and click <i>Edit</i> next to {character.name}. The page lists
                  every achievement under “Display Character Achievements”.
                </p>
                <a className="btn btn-sm" style={{ marginTop: 8 }} href={tibiaEditUrl(character.name)} target="_blank" rel="noreferrer">
                  Open Tibia.com <IconExternal />
                </a>
              </div>
            </li>
            <li>
              <div>
                <b>Copy the whole page</b>
                <p>
                  Press <kbd>{MOD}</kbd> + <kbd>A</kbd> to select everything, then <kbd>{MOD}</kbd> + <kbd>C</kbd> to copy.
                </p>
              </div>
            </li>
            <li>
              <div className="stack gap-8">
                <b>Paste it here</b>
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
                This page belongs to <b>{result.character!.name}</b>, not {character.name}. You can still add it.
              </span>
            </div>
          )}
          <ImportSection
            icon={<IconTrophy />}
            title="Achievements"
            added={fresh.length}
            note={
              known.length === fresh.length
                ? `${known.length} earned`
                : `${known.length} earned · ${known.length - fresh.length} already on ${character.name}`
            }
            empty={`All ${known.length} are already on ${character.name}.`}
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
              title="Quest resets"
              added={collisions.length}
              note="Tibia.com lists more than one side of these quests. Tick the sides this character has: the others aren't imported."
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
              title={`Removed from ${character.name}`}
              added={stale.length}
              removed
              note={`${stalePoints} points: not earned on Tibia.com, or the other side of a quest reset`}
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
            Your browser pasted plain text, which doesn't say which achievements you have earned. Use a desktop browser,
            or on the Tibia.com page open the page source (<kbd>{MOD}</kbd> + <kbd>U</kbd>), copy all of it, and paste
            that here instead.
          </span>
        </div>
      )}
      {error === 'empty' && (
        <div className="banner banner-danger" style={{ marginTop: 16 }}>
          <IconAlert />
          <span>
            That doesn't look like the character edit page. Make sure you copied the page with the “Display Character
            Achievements” list.
          </span>
        </div>
      )}
    </Dialog>
  )
}

const plural = (n: number, word: string) => `${n.toLocaleString()} ${n === 1 ? word : `${word}s`}`

const ADDON_LABEL = ['no addons', 'addon 1', 'addon 2', 'both addons']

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
        <span className="import-count num">{added ? `${removed ? '−' : '+'}${added.toLocaleString()}` : '0'}</span>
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
  return (
    <div className="chip-list">
      {shown.map((c) => (
        <span key={c.key} className={`match chip${c.sprite ? ' unlock' : ''} tier-${tierOf(c.pct)}`} title={c.pct == null ? undefined : `${formatPct(c.pct)} of characters`}>
          {c.sprite && <Sprite src={c.sprite} alt="" />}
          {c.name}
          {c.detail && <span className="muted"> · {c.detail}</span>}
        </span>
      ))}
      {items.length > CHIP_LIMIT && (
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${items.length.toLocaleString()}`}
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
      detail: from == null ? ADDON_LABEL[to] : `${ADDON_LABEL[from]} → ${ADDON_LABEL[to]}`,
    }
  })
  const mounts: Chip[] = u.addedMounts.map((key) => {
    const m = catalog.index.mount.get(key)!
    return { key, name: m.name, pct: holderPct(catalog, 'mount', m), sprite: mountSprite(m.ids[0] ?? m.key) }
  })
  const quests: Chip[] = u.addedQuests.map((key) => {
    const q = catalog.index.quest.get(key)!
    const by = q.ach?.map((a) => catalog.index.achievement.get(a)?.name).filter(Boolean)
    return { key, name: q.name, pct: holderPct(catalog, 'quest', q), detail: by?.length ? `via ${by.join(', ')}` : undefined }
  })
  const byRarity = (a: Chip, b: Chip) => (a.pct ?? -1) - (b.pct ?? -1)
  return (
    <>
      <ImportSection
        icon={<IconShirt />}
        title="Outfits"
        added={outfits.length}
        note="Proven by the achievements, plus the outfits every character starts with"
        empty="Nothing new: the achievements don't prove any outfit this character is missing."
      >
        <ChipList items={outfits.sort(byRarity)} />
      </ImportSection>
      <ImportSection
        icon={<IconMount />}
        title="Mounts"
        added={mounts.length + (chosen?.size ?? 0)}
        note="Proven by the achievements"
        empty="Nothing new: the achievements don't prove any mount this character is missing."
        extra={
          choices.length > 0 && onChoose ? (
            <div className="mount-choices">
              {choices.map((g) => (
                <div key={g.ach} className="mount-choice">
                  <p className="small">
                    <b>{g.achName}</b>
                    <span className="muted"> proves at least one of these. Tick the ones you have:</span>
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
                          title={owned ? 'Already on this character' : undefined}
                          onClick={() => onChoose(m.key)}
                        >
                          <span className="choice-box">{on && <IconCheck />}</span>
                          <Sprite src={mountSprite(m.ids[0] ?? m.key)} alt="" />
                          {m.name}
                          {owned && <span className="muted"> · already yours</span>}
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
        title="Quest lines"
        added={quests.length}
        note="Finished, as proven by the achievements"
        empty="Nothing new: only a few achievements prove a quest line, and none of those is new here."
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
      title={`Add ${label}`}
      subtitle={`Search by name and pick as many as you like. You can also paste a list of names.`}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={close}>
            Cancel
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
            {picked.length ? `Add ${picked.length} ${picked.length === 1 ? METRIC_SINGULAR[metric] : label}` : 'Add'}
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
            aria-label={`Search ${label}`}
            placeholder={`Type ${/^[aeiou]/i.test(METRIC_SINGULAR[metric]) ? 'an' : 'a'} ${METRIC_SINGULAR[metric]} name…`}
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
              That's the achievements page from Tibia.com. Copied as plain text it also lists the achievements you
              haven't earned, so it can't be added as a list.{' '}
              {onTibiaPage ? 'Import it instead: it reads which ones are yours.' : ''}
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
                Import from Tibia.com
              </button>
            )}
          </div>
        )}
        {query.trim() && (
          <ul className="picker-list" id={listId} role="listbox" aria-label="Suggestions">
            {suggestions.length === 0 ? (
              <li className="picker-empty muted small">No {label} match “{query.trim()}”.</li>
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
                      <span className="muted small">Already yours</span>
                    ) : chosen ? (
                      <span className="muted small">Picked</span>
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
              Picked {picked.length}
            </div>
            <div className="match-list">
              {picked.map((p) => (
                <span key={p.key} className={`match chip tier-${tierOf(p.pct)}`}>
                  {p.name}
                  <button
                    type="button"
                    aria-label={`Remove ${p.name}`}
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
              Not recognised from the pasted list {unmatched.length}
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
                <span className="muted small">{points(s.keys)} points</span>
              </span>
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}
