import { useMemo, useState, type ClipboardEvent } from 'react'
import { holderPct, type Catalog } from '../data/catalog'
import { withAchievementUnlocks, type Character } from '../data/characters'
import { ownedTitles } from '../lib/titles'
import { htmlFromClipboard, parseAchievementPage, PlainTextPasteError, type AchievementPageResult } from '../lib/importers'
import { choiceCollisions, outfitChoices, wornSide, type QuestChoice } from '../lib/questChoices'
import { IconAlert, IconCheck, IconExternal, IconPaste, IconPlus, IconTrophy } from './icons'
import { Dialog } from './ui'
import { tr, useT } from '../i18n'
import {
  AchievementSideChoice,
  ChipList,
  ImportSection,
  mountChoices,
  QuestSides,
  TitleSection,
  UnlockSections,
} from './ImportSections'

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
  /** `remove`: achievements on the character that tibia.com says aren't earned. `outfitPicks`: for
   * quests where both sides' achievements are listed, the side whose outfit the character wears. */
  onImport: (ids: string[], mounts: string[], remove: string[], outfitPicks: Record<string, number>) => void
}) {
  const [result, setResult] = useState<AchievementPageResult | null>(null)
  const [error, setError] = useState<'plain' | 'empty' | null>(null)
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set())
  const t = useT()

  function reset() {
    setResult(null)
    setError(null)
    setChosen(new Set())
    setPicks({})
    setOutfitPicks({})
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
  // The page lists the achievements of every character on the account, so it can show more than one
  // side of a quest. A reset (which keeps the old side's achievements) is costly and rare, so the
  // other side is most likely another character's: the player ticks the sides this character did,
  // and the rest aren't imported.
  const collisions = useMemo(() => choiceCollisions(catalog, earnedOnPage), [catalog, earnedOnPage])
  const [picks, setPicks] = useState<Record<string, number[]>>({})
  /** Sides to import: what the player ticked, else the sides the character already has (none when
   * it has none yet: the player must tick one). */
  const pickOf = (ch: QuestChoice): number[] => {
    if (picks[ch.id]) return picks[ch.id]!
    const shown = ch.sides.flatMap((s, i) => (s.some((k) => earnedOnPage.includes(k)) ? [i] : []))
    return shown.filter((i) => ch.sides[i]!.some((k) => character.achievement.includes(k)))
  }
  const sideUnpicked = collisions.some((ch) => pickOf(ch).length === 0)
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
  // Both sides' achievements imported: only the side done last gives its outfit, so the player says which.
  const outfitConflicts = useMemo(() => outfitChoices(catalog, merged, character.sex), [catalog, merged, character])
  const [outfitPicks, setOutfitPicks] = useState<Record<string, number>>({})
  const effectiveOutfitPicks = useMemo(() => {
    const out: Record<string, number> = {}
    for (const ch of outfitConflicts) {
      const side = outfitPicks[ch.id] ?? wornSide(ch, character.outfit)
      if (side != null) out[ch.id] = side
    }
    return out
  }, [outfitConflicts, outfitPicks, character])
  const outfitUnpicked = outfitConflicts.some((ch) => effectiveOutfitPicks[ch.id] == null)
  const unlocks = useMemo(
    () => withAchievementUnlocks(catalog, { ...character, achievement: merged }, effectiveOutfitPicks),
    [catalog, character, merged, effectiveOutfitPicks],
  )
  const choices = useMemo(() => mountChoices(catalog, character, merged), [catalog, character, merged])
  const mountCount = unlocks.mounts + chosen.size
  // Titles the import makes the data prove (more mounts, a full outfit…), or stop proving.
  const titleChange = useMemo(() => {
    const before = ownedTitles(catalog, character)
    const after = ownedTitles(catalog, { ...unlocks.next, mount: [...new Set([...unlocks.next.mount, ...chosen])] })
    return { added: [...after].filter((k) => !before.has(k)), removed: [...before].filter((k) => !after.has(k)) }
  }, [catalog, character, unlocks, chosen])
  const summary = [
    fresh.length ? t('imp.nAch', { n: fresh.length }) : null,
    unlocks.outfits || unlocks.removedOutfits.length
      ? t('view.nOutfits', { n: unlocks.outfits || unlocks.removedOutfits.length })
      : null,
    mountCount ? t('view.nMounts', { n: mountCount }) : null,
    unlocks.quests ? t('view.nQuests', { n: unlocks.quests }) : null,
    titleChange.added.length ? t('planner.titlesN', { n: titleChange.added.length }) : null,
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
            disabled={!result || nothingNew || sideUnpicked || outfitUnpicked}
            title={sideUnpicked ? t('imp.pickSideFirst') : outfitUnpicked ? t('imp.pickOutfitFirst') : undefined}
            onClick={() => {
              onImport(known, [...chosen], stale, effectiveOutfitPicks)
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
            extra={
              collisions.length > 0 ? (
                <QuestSides note={t('imp.questResetsNote')}>
                  {collisions.map((ch) => (
                    <AchievementSideChoice
                      key={ch.id}
                      catalog={catalog}
                      choice={ch}
                      onPage={earnedOnPage}
                      picked={pickOf(ch)}
                      onChange={(p) => setPicks((prev) => ({ ...prev, [ch.id]: p }))}
                    />
                  ))}
                </QuestSides>
              ) : null
            }
          >
            <ChipList
              items={fresh
                .map((id) => catalog.index.achievement.get(id)!)
                .map((a) => ({ key: a.key, name: a.name, pct: holderPct(catalog, 'achievement', a) }))
                .sort((a, b) => (a.pct ?? -1) - (b.pct ?? -1))}
            />
          </ImportSection>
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
            outfitConflicts={outfitConflicts}
            outfitPicks={effectiveOutfitPicks}
            onPickOutfit={(id, side) => setOutfitPicks((prev) => ({ ...prev, [id]: side }))}
            onChoose={(key) =>
              setChosen((prev) => {
                const next = new Set(prev)
                if (next.has(key)) next.delete(key)
                else next.add(key)
                return next
              })
            }
          />
          <TitleSection catalog={catalog} character={character} added={titleChange.added} removed={titleChange.removed} />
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
