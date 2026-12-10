/**
 * Reading the world from the game: players ask a Guide NPC about the world changes and use the World
 * Board, then paste the chat (or pick the file the game's "Save Window" wrote). What it says is kept
 * on this device until server save and shared as a link (`data/worldStatus.ts`).
 *
 * - `WorldReportButton`, `ReadFoot`: the "Read from the game" dialog (guide or board steps), at the
 *   foot of the World changes and Mini world changes cards.
 * - `MiniWorldChangesLink`: "All mini world changes", like "All world changes".
 * - `ShareDayButton`: copies the link to today's reading of a world.
 * - `GuideSaid`: a world change's answer today, under its row.
 * - `MiniWorldChanges`: Today's mini world changes, from Observer and the World Board together;
 *   beside Observer, the board adds what Observer doesn't show and warns where the two disagree.
 */
import { useEffect, useMemo, useState, type ChangeEvent, type ClipboardEvent, type ReactNode } from 'react'
import {
  BOARD_LINES,
  GUIDE_ANSWERS,
  matchBoard,
  parseConsole,
  type GuideReport,
  type ParsedConsole,
} from '@tibia100/shared/worldStatus'
import { worldActivity, type WorldActivity } from '@tibia100/tibia-observer'
import type { Catalog } from '../data/catalog'
import type { Character } from '../data/characters'
import { useDreamScarOffset } from '../data/dreamScar'
import { clearWorldStatus, saveWorldStatus, shareLink, useWorldStatus } from '../data/worldStatus'
import { lastServerSaveMs } from '../lib/monsterChecks'
import { miniWorldChange } from '../lib/observerLinks'
import { readActivityLog } from '../observer/engine'
import { useObserverLive } from '../observer/useObserver'
import { TileGrid, WorldNow, type PlainTile } from '../observer/WorldNow'
import { listedOffers } from './EventCalendar'
import { IconAlert, IconCheck, IconCopy, IconInfo, IconLink, IconPaste, IconX } from './icons'
import { Dialog } from './ui'
import { locale, tr, useT } from '../i18n'

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
const MOD = isMac ? '⌘' : 'Ctrl'
const time = (iso: string) => new Date(iso).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
/** A board reading this old says little about what Observer shows now. */
const COMPARE_MS = 3 * 3600_000

/** The guide keywords to say, in the order guides list them. */
const KEYWORDS = GUIDE_ANSWERS.map((g) => g.keywords[0]!)

/** What a reading is from: Guide NPCs (world changes) or the World Board (mini world changes). */
export type ReadKind = 'guide' | 'board'

export function WorldReportButton({ character, kind, className = 'btn btn-sm' }: { character: Character; kind: ReadKind; className?: string }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  if (!character.world.trim()) return null
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        <IconPaste /> {t('wr.open')}
      </button>
      {open && <WorldReportDialog character={character} kind={kind} onClose={() => setOpen(false)} />}
    </>
  )
}

/** Steps for one kind of reading; whatever is pasted is read either way (a paste can hold both). */
function WorldReportDialog({ character, kind, onClose }: { character: Character; kind: ReadKind; onClose: () => void }) {
  const t = useT()
  const world = character.world.trim()
  const [text, setText] = useState('')
  const parsed = useMemo<ParsedConsole | null>(() => {
    if (!text.trim()) return null
    const now = Date.now()
    return parseConsole(text, { now: new Date(now), since: new Date(lastServerSaveMs(now)) })
  }, [text])
  const otherChar = !!parsed?.askers.length && !parsed.askers.some((a) => sameName(a, character.name))
  const found = parsed ? parsed.guide.length + (parsed.board?.says.length ?? 0) : 0

  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    e.preventDefault()
    setText(e.clipboardData.getData('text/plain'))
  }
  const onFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])]
    e.target.value = ''
    if (!files.length) return
    setText((await Promise.all(files.map((f) => f.text()))).join('\n'))
  }
  const save = () => {
    if (!parsed) return
    saveWorldStatus({ world, guide: Object.fromEntries(parsed.guide.map((g) => [g.change, g])), board: parsed.board })
    onClose()
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={t(kind === 'guide' ? 'wr.titleGuide' : 'wr.titleBoard', { world })}
      subtitle={t('wr.sub', { world })}
      wide
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn btn-primary" disabled={!found || otherChar} onClick={save}>
            <IconCheck /> {t('wr.save')}
          </button>
        </>
      }
    >
      <div className="stack gap-16">
        <ol className="howto">
          {kind === 'guide' ? (
            <li>
              <div>
                <b>{t('wr.step1')}</b>
                <p>{t('wr.step1Text')}</p>
                <div className="wr-keywords">
                  {KEYWORDS.map((k) => (
                    <code key={k}>{k}</code>
                  ))}
                </div>
              </div>
            </li>
          ) : (
            <li>
              <div>
                <b>{t('wr.step2')}</b>
                <p>{t('wr.step2Text')}</p>
              </div>
            </li>
          )}
          <li>
            <div className="stack gap-8">
              <b>{t('wr.step3')}</b>
              <p className="muted small">
                {tr(kind === 'guide' ? 'wr.step3Guide' : 'wr.step3Board', { c: <><kbd>{MOD}</kbd> + <kbd>C</kbd></>, save: <i>Save Window</i> })}
              </p>
              <div className={`paste-zone compact${found ? ' ok' : ''}`}>
                <textarea aria-label={t('wr.pasteHere')} value="" onChange={() => {}} onPaste={onPaste} />
                <div className="paste-zone-label" aria-hidden>
                  {found ? (
                    <>
                      <span className="paste-ok">
                        <IconCheck />
                      </span>
                      <span className="grow">
                        <b>{readSummary(t, kind, parsed!)}</b>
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
              <div className="wr-file-row">
                <label className="btn btn-sm wr-file">
                  {t('wr.pickFile')}
                  <input type="file" accept=".txt,text/plain" multiple onChange={onFiles} />
                </label>
                <SavedFileHint file={kind === 'guide' ? 'NPCs.txt' : 'Server Log.txt'} />
              </div>
            </div>
          </li>
        </ol>
        {parsed && <ReadResult parsed={parsed} otherChar={otherChar} name={character.name} />}
      </div>
    </Dialog>
  )
}

type Os = 'mac' | 'windows' | 'linux'
const OS: Os = typeof navigator === 'undefined' ? 'windows' : /Mac|iPhone|iPad/.test(navigator.platform) ? 'mac' : /Linux|X11/.test(navigator.platform) ? 'linux' : 'windows'

/**
 * Where the game's "Save Window" usually writes `file`: the client's `log` folder, inside the package
 * the launcher installs (macOS: the app bundle's Resources).
 */
function savedFilePath(file: string, os: Os): string {
  if (os === 'mac') return `~/Library/Application Support/CipSoft GmbH/Tibia/packages/Tibia.app/Contents/Resources/log/${file}`
  if (os === 'linux') return `~/.local/share/CipSoft GmbH/Tibia/packages/Tibia/log/${file}`
  return `%LOCALAPPDATA%\\Tibia\\packages\\Tibia\\log\\${file}`
}

/** The saved file's usual place, to copy, and (behind an "i") how to open it in the file picker. */
function SavedFileHint({ file }: { file: string }) {
  const t = useT()
  const [help, setHelp] = useState(false)
  const [copied, copy] = useCopy()
  const path = savedFilePath(file, OS)
  // Wraps only after a separator, never inside a folder or file name.
  const parts = path.split(/(?<=[/\\])/)
  return (
    <div className="wr-path">
      <span className="muted small">{t('wr.pathUsual')}</span>
      <div className="wr-path-box">
        <code title={path}>
          {parts.map((part, i) => (
            <span key={i}>
              {part}
              <wbr />
            </span>
          ))}
        </code>
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => copy(path)} aria-label={t('wr.copyPath')} title={t('wr.copyPath')}>
          {copied ? <IconCheck /> : <IconCopy />}
        </button>
      </div>
      <button type="button" className="linkish small wr-path-help" aria-expanded={help} onClick={() => setHelp((h) => !h)}>
        <IconInfo /> {t('wr.pathHelp')}
      </button>
      {help && (
        <p className="muted small">
          {tr(OS === 'mac' ? 'wr.pathMac' : OS === 'linux' ? 'wr.pathLinux' : 'wr.pathWindows', {
            keys: OS === 'mac' ? <><kbd>⌘</kbd> + <kbd>⇧</kbd> + <kbd>G</kbd></> : <><kbd>Ctrl</kbd> + <kbd>L</kbd></>,
            field: <i>{OS === 'windows' ? 'File name' : ''}</i>,
          })}
        </p>
      )}
    </div>
  )
}

/** What a paste gave: this dialog's kind first, the other only when the paste had some too. */
function readSummary(t: ReturnType<typeof useT>, kind: ReadKind, p: ParsedConsole): string {
  const guide = p.guide.length ? t('wr.readGuide', { n: p.guide.length }) : null
  const board = p.board?.says.length ? t('wr.readBoard', { n: p.board.says.length }) : null
  return (kind === 'guide' ? [guide, board] : [board, guide]).filter(Boolean).join(' · ')
}

/** Copies `text`; says so for a moment. */
function useCopy(): [boolean, (text: string) => void] {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const id = window.setTimeout(() => setCopied(false), 2000)
    return () => window.clearTimeout(id)
  }, [copied])
  return [
    copied,
    (text: string) =>
      void navigator.clipboard.writeText(text).then(
        () => setCopied(true),
        () => {},
      ),
  ]
}


/** Copies the link to today's reading of `world`; nothing when nobody read it today. */
export function ShareDayButton({ world, className = 'btn btn-sm btn-ghost' }: { world: string; className?: string }) {
  const t = useT()
  const status = useWorldStatus(world)
  const [dreamScar] = useDreamScarOffset(world)
  const link = world ? shareLink(world, status, dreamScar) : null
  const [copied, copy] = useCopy()
  if (!link) return null
  return (
    <button type="button" className={className} onClick={() => copy(link)} title={t('wr.shareTitle', { world })}>
      {copied ? <IconCheck /> : <IconLink />} {copied ? t('wr.copied') : t('wr.shareLink')}
    </button>
  )
}


function ReadResult({ parsed, otherChar, name }: { parsed: ParsedConsole; otherChar: boolean; name: string }) {
  const t = useT()
  const notes = [
    parsed.old ? t('wr.old', { n: parsed.old }) : null,
    parsed.untimed ? t('wr.untimed') : null,
  ].filter(Boolean)
  return (
    <div className="stack gap-8">
      {otherChar && (
        <div className="banner banner-danger">
          <IconAlert />
          <span>{t('wr.otherChar', { who: parsed.askers.join(', '), name })}</span>
        </div>
      )}
      {!parsed.guide.length && !parsed.board && <p className="muted">{t('wr.nothing')}</p>}
      {parsed.guide.length > 0 && (
        <ul className="wr-read">
          {parsed.guide.map((g) => (
            <li key={g.change}>
              <b>{g.change}</b> <GuideSaid report={g} />
            </li>
          ))}
        </ul>
      )}
      {parsed.board && (
        <p className="small">
          <b>{t('wr.boardRead', { time: time(parsed.board.at) })}</b>{' '}
          {parsed.board.says.map((s) => boardName(s)).join(', ')}
        </p>
      )}
      {parsed.unknown.length > 0 && (
        <div className="muted small">
          <p>{t('wr.unknown')}</p>
          <ul className="wr-read">
            {parsed.unknown.map((u) => (
              <li key={u.change}>
                <b>{u.change}</b> <q>{u.says.join(' ')}</q>
              </li>
            ))}
          </ul>
        </div>
      )}
      {notes.map((n) => (
        <p key={n} className="muted small">
          {n}
        </p>
      ))}
    </div>
  )
}

const boardName = (says: string) => {
  const b = matchBoard(says)
  return b ? (b.variant ? `${b.change} (${b.variant})` : b.change) : says
}

/** What a guide said about a world change today, and when. */
export function GuideSaid({ report }: { report: GuideReport }) {
  const t = useT()
  return (
    <span className="guide-said">
      <q>{report.says[0]}</q>
      {report.count != null && <span className="muted"> · {t('wr.actions', { n: report.count })}</span>} <span className="muted">· {time(report.at)}</span>
    </span>
  )
}

/** Today's guide answer for each world change on `world`, by change name. */
export function useGuideToday(world: string): Record<string, GuideReport> {
  return useWorldStatus(world)?.guide ?? {}
}

type BoardRow = { name: string; variant?: string; says: string }

/**
 * The mini world changes on the character's world: what Observer shows, and what the World Board
 * listed when someone last read it today (all of it without Observer; beside Observer, the ones it
 * doesn't show, and a warning where the two disagree).
 */
export function MiniWorldChanges({ catalog, character }: { catalog: Catalog; character: Character }) {
  const t = useT()
  const world = character.world.trim()
  const status = useWorldStatus(world)
  const live = useObserverLive()
  const watched = live.linked && (live.state?.watch.worlds.some((w) => sameName(w.world, world)) ?? false)
  const board = status?.board ?? null

  const { extra, onlyBoard, onlyObserver } = useMemo(() => {
    const listed: BoardRow[] = (board?.says ?? []).flatMap((says) => {
      const b = matchBoard(says)
      return b && (catalog.mwc ?? []).some((e) => e.name === b.change) ? [{ name: b.change, variant: b.variant, says }] : []
    })
    const asActivity = (r: BoardRow): WorldActivity => ({
      key: `board:${r.name}`,
      kind: 'miniWorldChange',
      title: r.name,
      detail: r.variant ?? '',
      topic: r.name,
      text: `${r.name} ${r.says}`,
      startsAt: null,
    })
    if (!watched || !board) return { extra: listed.map(asActivity), onlyBoard: [], onlyObserver: [] }
    const onObserver = new Set(
      worldActivity(live.all, world)
        .filter((a) => a.kind === 'miniWorldChange')
        .map((a) => miniWorldChange(catalog, a)?.name)
        .filter(Boolean),
    )
    const boardAt = Date.parse(board.at)
    const recent = Date.now() - boardAt < COMPARE_MS
    const notOnObserver = listed.filter((r) => !onObserver.has(r.name))
    // Observer's ones that were already on when the board was read, but it didn't list.
    const seenBefore = readActivityLog().filter(
      (e) => e.kind === 'miniWorldChange' && sameName(e.world, world) && Date.parse(e.firstSeen) < boardAt && Date.parse(e.lastSeen) >= Date.now() - 15 * 60_000,
    )
    const onlyObserver = recent
      ? [...new Set(seenBefore.map((e) => miniWorldChange(catalog, e)?.name).filter((n): n is string => !!n && !listed.some((r) => r.name === n)))]
      : []
    return { extra: notOnObserver.map(asActivity), onlyBoard: recent ? notOnObserver.map((r) => r.name) : [], onlyObserver }
    // live.at: Observer's answer changes with each poll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board, watched, live.at, catalog, world])

  if (!world) return null
  const conflict = [
    onlyBoard.length ? t('wr.conflictBoard', { what: onlyBoard.join(', ') }) : null,
    onlyObserver.length ? t('wr.conflictObserver', { what: onlyObserver.join(', ') }) : null,
  ].filter(Boolean)
  const note = (
    <>
      {conflict.length > 0 && (
        <div className="banner">
          <IconAlert />
          <span>{conflict.join(' ')}</span>
        </div>
      )}
      <ReadFoot character={character} kind="board">
        {board && t(watched ? 'wr.boardReadObserver' : 'wr.boardReadAt', { time: time(board.at), n: board.says.length })}
      </ReadFoot>
    </>
  )
  return (
    <div className="stack gap-8">
      {live.linked && !watched && (
        <div className="banner">
          <IconAlert />
          <span>{t('brief.notWatched', { world })}</span>
        </div>
      )}
      <WorldNow
        catalog={catalog}
        character={character}
        kinds={['miniWorldChange']}
        extra={extra}
        // Without Observer, what shows is what other players' polls and the World Board said.
        empty={<p className="muted small">{live.linked ? t('wr.quiet') : t('wr.noneToday', { world })}</p>}
        note={note}
      />
    </div>
  )
}

/** A Today card's last row: what was read today (`children`, when anything was) and the button to read it. */
export function ReadFoot({ character, kind, children }: { character: Character; kind: ReadKind; children?: ReactNode }) {
  const t = useT()
  const [confirmClear, setConfirmClear] = useState(false)
  const world = character.world.trim()
  const status = useWorldStatus(world)
  if (!world) return null
  const has = kind === 'guide' ? !!status && Object.keys(status.guide).length > 0 : !!status?.board
  const clearLabel = t(kind === 'guide' ? 'wr.clearGuide' : 'wr.clearBoard', { world })
  return (
    <div className="read-foot">
      <span className="world-now-note muted grow">{children}</span>
      {has && (
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirmClear(true)} title={clearLabel}>
          <IconX /> {t('wr.clear')}
        </button>
      )}
      <WorldReportButton character={character} kind={kind} />
      <Dialog
        open={confirmClear}
        onClose={() => setConfirmClear(false)}
        title={t('wr.clear')}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setConfirmClear(false)}>
              {t('common.cancel')}
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                clearWorldStatus(world, kind)
                setConfirmClear(false)
              }}
            >
              {t('wr.clear')}
            </button>
          </>
        }
      >
        <p className="m-0">{clearLabel}</p>
      </Dialog>
    </div>
  )
}

/** Every mini world change with its offers as tiles, the ones with most missing first. */
export function AllMiniWorldChanges({ catalog, character }: { catalog: Catalog; character: Character | null }) {
  const t = useT()
  const tiles = useMemo<PlainTile[]>(
    () =>
      (catalog.mwc ?? [])
        .map((m) => ({ m, offers: listedOffers(catalog, m, character) }))
        .sort(
          (a, b) =>
            b.offers.filter((o) => !o.owned).length - a.offers.filter((o) => !o.owned).length ||
            b.offers.length - a.offers.length ||
            a.m.name.localeCompare(b.m.name),
        )
        .map(({ m, offers }) => {
          const board = BOARD_LINES.filter((b) => b.change === m.name)
          return {
            key: m.key,
            title: m.name,
            line: m.location,
            pin: !!m.location,
            offers,
            about: board.length ? (
              <p className="world-now-about">
                {t('wr.boardSays')}{' '}
                {board.map((b, i) => (
                  <span key={b.says}>
                    {i > 0 && ' / '}
                    <q className="world-now-quote">{b.says}</q>
                  </span>
                ))}
              </p>
            ) : undefined,
          }
        }),
    [catalog, character, t],
  )
  return <TileGrid catalog={catalog} tiles={tiles} name={character?.name ?? t('events.you')} />
}

/** "All mini world changes": every one in a dialog, like "All world changes". */
export function MiniWorldChangesLink({ catalog, character, className = 'linkish small' }: { catalog: Catalog; character: Character | null; className?: string }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        {t('wr.allMini')}
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={t('world.mwc')} subtitle={t('wr.allMiniSub')} wide>
        {open && <AllMiniWorldChanges catalog={catalog} character={character} />}
      </Dialog>
    </>
  )
}
