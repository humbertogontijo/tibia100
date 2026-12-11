/**
 * Bestiary or bosstiary progress from screenshots of the client's Cyclopedia, opened from that tab
 * while editing a character: the player drops screenshots, each is read as it's added (the window
 * is found where the client opens it; one dragged elsewhere isn't read), and reviews what was read;
 * applying puts it in the edit draft. Only the tab's own pages are read. Everything runs in the
 * browser.
 *
 * Or the player shares the game's window and pages through the Cyclopedia: each page is picked up
 * once it settles (./liveCapture), with a chime meaning it was caught and the next page can be
 * opened, and a buzz when that page then reads as nothing.
 */
import { useEffect, useRef, useState } from 'react'
import { STEP_LABEL, type Catalog, type MonsterMetric } from '../data/catalog'
import { setStep, stepOf, type Character } from '../data/characters'
import { minKillsAt } from '../data/characterFile'
import { gameOrder } from '../lib/gameOrder'
import { cue } from '../lib/cue'
import type { LivePage } from '../lib/liveCapture'
import { canShareWindow } from '../lib/shareWindow'
import { scanLog } from '../lib/scanDiagnostics'
import type { PageKind, ScanFinding } from '../lib/cyclopediaScan'
import { variantLabel } from '../lib/variants'
import { useT } from '../i18n'
import { ScanDiagnostics } from './ScanDiagnostics'
import { useLiveCapture } from './useLiveCapture'

/** Where a shot came from. */
type Source =
  /** A screenshot the player added. */
  | { kind: 'file'; image: HTMLImageElement }
  /**
   * A page caught from the shared window, already cut to the Cyclopedia (`page`, dropped once
   * read). `overview()` remembers it as a class overview, so coming back to it is passed over.
   */
  | { kind: 'live'; page: HTMLCanvasElement | null; overview: () => void }

type Shot = {
  id: string
  name: string
  url: string
  source: Source
  /** Its file in the diagnostics record, when one is kept. */
  picture?: string | null
  /** `noWindow`: the Cyclopedia window isn't where the client opens it. */
  status: 'waiting' | 'scanning' | 'done' | 'failed' | 'noWindow'
  kind?: PageKind
  found?: number
  /** Monsters on the page with a name (not "Unknown"), for class pages. */
  named?: number
  skipped?: string[]
  /** A page of the other tab (a Bosstiary page while reading the bestiary, or the reverse). */
  otherTab?: boolean
}

function loadImage(file: File): Promise<{ url: string; image: HTMLImageElement }> {
  const url = URL.createObjectURL(file)
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve({ url, image })
    image.onerror = () => reject(new Error('not an image'))
    image.src = url
  })
}

/**
 * One result per monster across all screenshots: the furthest step, kills when read. Listed as the
 * game does: bestiary by class then race id, then bosstiary by name.
 */
function mergeFindings(catalog: Catalog, all: ScanFinding[]): ScanFinding[] {
  const by = new Map<string, ScanFinding>()
  for (const f of all) {
    const id = `${f.metric}:${f.key}`
    const prev = by.get(id)
    if (!prev) by.set(id, { ...f })
    else {
      prev.step = Math.max(prev.step, f.step)
      if (f.kills != null) prev.kills = Math.max(prev.kills ?? 0, f.kills)
      if (f.animus) prev.animus = true
      if (f.echo) prev.echo = true
    }
  }
  const row = (f: ScanFinding) => ({ entry: catalog.index[f.metric].get(f.key)!, owned: true })
  return [...by.values()].sort((a, b) => a.metric.localeCompare(b.metric) || gameOrder(a.metric, 'male')(row(a), row(b)))
}

/** A read live page's picture, no longer needed. */
const dropPage = (s: Source): Source => (s.kind === 'live' ? { ...s, page: null } : s)

/** Cyclopedia pages that hold each tab's progress. */
const PAGES: Record<MonsterMetric, PageKind[]> = {
  bestiary: ['bestiaryClass', 'bestiaryOverview', 'monster'],
  bosstiary: ['bosstiary'],
}

export function ScreenshotImport({
  catalog,
  character,
  metric,
  onApply,
}: {
  catalog: Catalog
  character: Character
  /** The tab being edited: only its Cyclopedia pages are read. */
  metric: MonsterMetric
  /** The character with the picked readings, and how many there were. */
  onApply: (c: Character, n: number) => void
}) {
  const t = useT()
  const [shots, setShots] = useState<Shot[]>([])
  const [findings, setFindings] = useState<ScanFinding[]>([])
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const livePages = useRef(0)

  const addFiles = async (files: Iterable<File>) => {
    const added: Shot[] = []
    for (const file of files) {
      if (!file.type.startsWith('image/')) continue
      try {
        const { url, image } = await loadImage(file)
        const name = file.name || 'screenshot'
        const picture = scanLog()?.picture('screenshot', image)
        scanLog()?.event('screenshot', { name, width: image.naturalWidth, height: image.naturalHeight, picture })
        added.push({ id: `${file.name}-${file.size}-${Math.random()}`, name, url, source: { kind: 'file', image }, picture, status: 'waiting' })
      } catch {
        /* skip non-images */
      }
    }
    if (added.length) setShots((s) => [...s, ...added])
  }

  // Pasting a screenshot (Ctrl/Cmd+V) adds it.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])]
      if (files.length) void addFiles(files)
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [])

  // On unmount, free every screenshot's object URL: the ones added since, not the first render's.
  const shotsNow = useRef(shots)
  shotsNow.current = shots
  useEffect(() => () => shotsNow.current.forEach((s) => URL.revokeObjectURL(s.url)), [])

  const addLivePage = (p: LivePage) => {
    const n = ++livePages.current
    const source: Source = { kind: 'live', page: p.frame, overview: p.overview }
    setShots((s) => [...s, { id: `live-${n}`, name: t('scan.livePage', { n }), url: p.thumb, source, picture: p.picture, status: 'waiting' }])
  }
  const { live, start: startLive, stop: endLive } = useLiveCapture(addLivePage, setError)

  const current = (key: string, metric: MonsterMetric) => ({
    step: character[metric].includes(key) ? stepOf(character, metric, key) : undefined,
    kills: character.kills?.[metric]?.[key],
    animus: metric === 'bestiary' && (character.animus ?? []).includes(key),
    echo: metric === 'bestiary' && (character.echo ?? []).includes(key),
  })
  /**
   * Kills to save when the screenshot shows no number (the class list only shows stages): the saved
   * count, raised to the fewest the new step implies so the two never disagree.
   */
  const impliedKills = (f: ScanFinding): number | undefined => {
    if (f.kills != null) return undefined
    const saved = current(f.key, f.metric).kills
    const min = minKillsAt(catalog, f.metric, f.key, f.step)
    return saved != null && min != null && saved < min ? min : undefined
  }
  const isGain = (f: ScanFinding) => {
    const now = current(f.key, f.metric)
    return (
      now.step == null ||
      f.step > now.step ||
      (f.kills != null && f.kills > (now.kills ?? 0)) ||
      (f.animus && !now.animus) ||
      (f.echo && !now.echo)
    )
  }

  // Each screenshot is read as soon as it's added (or marked), one at a time.
  const found = useRef<ScanFinding[]>([])
  useEffect(() => {
    if (busy) return
    const shot = shots.find((x) => x.status === 'waiting')
    if (!shot) return
    setBusy(true)
    setError(null)
    setShots((s) => s.map((x) => (x.id === shot.id ? { ...x, status: 'scanning' } : x)))
    void (async () => {
      try {
        const [{ readCyclopedia }, frames] = await Promise.all([import('../lib/cyclopediaOcr'), import('../lib/cyclopediaFrame')])
        const log = scanLog()
        const t0 = performance.now()
        const src = shot.source
        const isLive = src.kind === 'live'
        let cut: HTMLCanvasElement
        if (src.kind === 'live') {
          // Only a page already read lost its picture, and those aren't waiting.
          if (!src.page) throw new Error('page already read')
          cut = src.page
        } else {
          const frame = frames.imageFrame(src.image)
          const at = frames.findCyclopedia(frame)
          log?.event('search', { shot: shot.name, picture: shot.picture, ms: Math.round(performance.now() - t0), rect: at })
          if (!at) {
            setShots((s) => s.map((x) => (x.id === shot.id ? { ...x, status: 'noWindow' } : x)))
            return
          }
          cut = frames.cutCyclopedia(frame, at)
        }
        const page = await readCyclopedia(catalog, cut)
        const mine = page.findings.filter((f) => f.metric === metric)
        found.current.push(...mine)
        const otherTab = page.kind !== 'unknown' && !PAGES[metric].includes(page.kind)
        // Once read, a live page chimes, or buzzes when it had something to read and nothing came of
        // it (or isn't a page this reads). A page of only "Unknown" monsters was read fine: there's
        // just nothing on it yet.
        const miss = isLive && (otherTab || page.kind === 'unknown' || (page.kind !== 'bestiaryOverview' && !mine.length && page.named !== 0))
        log?.event('read', {
          shot: shot.name,
          picture: shot.picture,
          ms: Math.round(performance.now() - t0),
          kind: page.kind,
          otherTab,
          findings: page.findings.map((f) => ({ metric: f.metric, name: f.name, step: f.step, kills: f.kills, animus: f.animus, echo: f.echo })),
          skipped: page.skipped,
          named: page.named,
          words: page.words.filter((w) => w.conf > 20).map((w) => `${w.text}@${Math.round(w.x0)},${Math.round(w.y0)}`).join(' '),
          sound: isLive ? (miss ? 'miss' : 'ok') : null,
        })
        if (isLive) cue(miss ? 'miss' : 'ok')
        if (src.kind === 'live' && page.kind === 'bestiaryOverview') {
          // A class overview has nothing to save: drop it from the list, and pass over it from now on.
          src.overview()
          setShots((s) => s.filter((x) => x.id !== shot.id))
          return
        }
        setShots((s) =>
          s.map((x) =>
            x.id === shot.id
              ? { ...x, status: 'done', source: dropPage(x.source), kind: page.kind, found: mine.length, named: page.named, skipped: page.skipped, otherTab }
              : x,
          ),
        )
        const merged = mergeFindings(catalog, found.current)
        setFindings(merged)
        // New gains start picked; what the player already unticked stays so.
        setPicked((p) => {
          const next = new Set(p)
          for (const f of mine) if (isGain(merged.find((m) => m.key === f.key)!)) next.add(`${f.metric}:${f.key}`)
          return next
        })
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
        scanLog()?.event('readFailed', { shot: shot.name, picture: shot.picture, message: e instanceof Error ? e.message : String(e), sound: shot.source.kind === 'live' ? 'miss' : null })
        if (shot.source.kind === 'live') cue('miss')
        setShots((s) => s.map((x) => (x.id === shot.id ? { ...x, status: 'failed', source: dropPage(x.source) } : x)))
      } finally {
        setBusy(false)
      }
    })()
    // isGain reads the character at call time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shots, busy, catalog, metric])

  function apply() {
    let next = character
    let n = 0
    for (const f of findings) {
      if (!picked.has(`${f.metric}:${f.key}`)) continue
      next = setStep(next, f.metric, f.key, f.step)
      const kills = f.kills ?? impliedKills(f)
      if (kills != null) next = { ...next, kills: { ...next.kills, [f.metric]: { ...next.kills?.[f.metric], [f.key]: kills } } }
      // Badges only add: both unlocks are permanent, and a missed badge shouldn't remove one.
      if (f.animus && !next.animus?.includes(f.key)) next = { ...next, animus: [...(next.animus ?? []), f.key] }
      if (f.echo && !next.echo?.includes(f.key)) next = { ...next, echo: [...(next.echo ?? []), f.key] }
      n++
    }
    onApply(next, n)
  }

  const kindText = (s: Shot) => {
    if (s.status === 'waiting') return t('scan.waiting')
    if (s.status === 'scanning') return t('scan.scanning')
    if (s.status === 'failed') return t('scan.failed')
    if (s.status === 'noWindow') return t('scan.noWindow')
    if (s.otherTab) return metric === 'bestiary' ? t('scan.otherBosstiary') : t('scan.otherBestiary')
    if (s.kind === 'bestiaryOverview') return t('scan.overview')
    if (!s.found && s.named === 0) {
      if (s.kind === 'bestiaryClass') return t('scan.allUnknown')
      if (s.kind === 'bosstiary') return t('scan.allUnknownBosses')
    }
    if (s.kind === 'unknown' || !s.found) return t('scan.nothing')
    return metric === 'bestiary' ? t('scan.found', { n: s.found }) : t('scan.foundBosses', { n: s.found })
  }

  const gains = findings.filter(isGain)
  const same = findings.filter((f) => !isGain(f))
  const reviewTable = (rows: ScanFinding[]) => (
    <table className="scan-table">
      <thead>
        <tr>
          <th />
          <th>{metric === 'bestiary' ? t('scan.monster') : t('scan.boss')}</th>
          <th>{t('scan.now')}</th>
          <th>{t('scan.read')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((f) => {
          const id = `${f.metric}:${f.key}`
          const now = current(f.key, f.metric)
          const lower = now.step != null && f.step < now.step
          return (
            <tr key={id} className={lower ? 'muted' : undefined}>
              <td>
                <input
                  type="checkbox"
                  checked={picked.has(id)}
                  aria-label={f.name}
                  onChange={(e) => {
                    const next = new Set(picked)
                    if (e.target.checked) next.add(id)
                    else next.delete(id)
                    setPicked(next)
                  }}
                />
              </td>
              <td>{variantLabel(catalog.index[f.metric].get(f.key) ?? f)}</td>
              <td className="small">
                {now.step != null ? STEP_LABEL[f.metric][now.step] : '—'}
                {now.kills != null ? ` · ${t('scan.kills', { n: now.kills })}` : ''}
                <Badges animus={now.animus} echo={now.echo} />
              </td>
              <td className="small">
                <b>{STEP_LABEL[f.metric][f.step]}</b>
                {f.kills != null
                  ? ` · ${t('scan.kills', { n: f.kills })}`
                  : impliedKills(f) != null
                    ? ` · ${t('scan.killsAtLeast', { n: impliedKills(f)! })}`
                    : ''}
                {lower ? ` · ${t('scan.lower')}` : ''}
                <Badges animus={f.animus} echo={f.echo} />
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )

  return (
    <div className="scan">
      <section className="scan-step">
        <p className="muted">{metric === 'bestiary' ? t('scan.introBestiary') : t('scan.introBosstiary')}</p>
        <div
          className="scan-drop"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            void addFiles([...e.dataTransfer.files])
          }}
        >
          <button className="btn btn-primary" onClick={() => input.current?.click()} disabled={busy}>
            {t('scan.add')}
          </button>
          <span className="muted small">{t('scan.dropHint')}</span>
          {canShareWindow() && !live && (
            <button className="btn" onClick={() => void startLive()}>
              {t('scan.share')}
            </button>
          )}
          <input
            ref={input}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(e) => {
              // Copied first: clearing the input below empties its live file list.
              if (e.target.files) void addFiles([...e.target.files])
              e.target.value = ''
            }}
          />
        </div>
        {live && (
          <div className="scan-live">
            <span className={live === 'watching' ? 'live-dot' : 'live-dot off'} aria-hidden />
            <span className="grow small">
              {live === 'watching' ? t('scan.liveWatching') : t('scan.liveLooking')}
              <span className="muted"> {t('scan.liveKeep')}</span>
            </span>
            <button className="btn" onClick={endLive}>
              {t('scan.liveStop')}
            </button>
          </div>
        )}
        <ScanDiagnostics />
      </section>

      {shots.length > 0 && (
        <section className="scan-step">
          <ul className="scan-shots">
            {shots.map((s) => (
              <li key={s.id}>
                <div className="scan-shot">
                  <img src={s.url} alt="" />
                  <span className="grow">
                    <b>{s.name}</b>
                    <span className="muted small">
                      {kindText(s)}
                      {s.skipped?.length ? ` · ${t('scan.skipped', { names: s.skipped.join(', ') })}` : ''}
                    </span>
                  </span>
                </div>
              </li>
            ))}
          </ul>
          <div className="scan-actions">
            <button
              className="btn"
              disabled={busy}
              onClick={() => {
                shots.forEach((s) => URL.revokeObjectURL(s.url))
                setShots([])
                setFindings([])
                setPicked(new Set())
                found.current = []
              }}
            >
              {t('scan.clear')}
            </button>
          </div>
          {error && <p className="small text-danger">{error}</p>}
        </section>
      )}

      {findings.length > 0 && (
        <section className="scan-step">
          <h2 className="section-title">{t('scan.review')}</h2>
          {gains.length ? reviewTable(gains) : <p className="muted small">{t('scan.nothingNew')}</p>}
          {same.length > 0 && (
            // What was read but matches what's saved (or is behind it): there to check, out of the way.
            <details className="scan-unchanged">
              <summary className="small">{t('scan.unchanged', { n: same.length })}</summary>
              {reviewTable(same)}
            </details>
          )}
          <div className="scan-actions">
            <button className="btn btn-primary" disabled={!picked.size} onClick={apply}>
              {t('scan.apply', { n: picked.size })}
            </button>
          </div>
        </section>
      )}
    </div>
  )
}

/** The bestiary badges a monster has: Animus Mastery and Echo Warden. */
function Badges({ animus, echo }: { animus?: boolean; echo?: boolean }) {
  const t = useT()
  if (!animus && !echo) return null
  return (
    <span className="scan-badges">
      {animus && <span className="tag tag-outline">{t('scan.animus')}</span>}
      {echo && <span className="tag tag-outline">{t('scan.echo')}</span>}
    </span>
  )
}
