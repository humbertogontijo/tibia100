/**
 * Bestiary or bosstiary progress from screenshots of the client's Cyclopedia, opened from that tab
 * while editing a character: the player drops screenshots, each is read as it's added (the window
 * is found in it; the player marks it only when it isn't), and reviews what was read; applying puts
 * it in the edit draft. Only the tab's own pages are read. Everything runs in the browser.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { STEP_LABEL, type Catalog, type MonsterMetric } from '../data/catalog'
import { setStep, stepOf, type Character } from '../data/characters'
import { minKillsAt } from '../data/characterFile'
import { gameOrder } from '../lib/gameOrder'
import type { PageKind, Rect, ScanFinding } from '../lib/cyclopediaScan'
import { useT } from '../i18n'

type Shot = {
  id: string
  name: string
  url: string
  image: HTMLImageElement
  /** `noWindow`: the Cyclopedia window wasn't found; the player marks it (`crop`). */
  status: 'waiting' | 'scanning' | 'done' | 'failed' | 'noWindow'
  crop?: Rect
  kind?: PageKind
  found?: number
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

  const addFiles = async (files: Iterable<File>) => {
    const added: Shot[] = []
    for (const file of files) {
      if (!file.type.startsWith('image/')) continue
      try {
        const { url, image } = await loadImage(file)
        added.push({ id: `${file.name}-${file.size}-${Math.random()}`, name: file.name || 'screenshot', url, image, status: 'waiting' })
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
        const { scanScreenshot } = await import('../lib/cyclopediaOcr')
        const page = await scanScreenshot(catalog, shot.image, shot.crop)
        if (!page) {
          setShots((s) => s.map((x) => (x.id === shot.id ? { ...x, status: 'noWindow' } : x)))
          return
        }
        const mine = page.findings.filter((f) => f.metric === metric)
        found.current.push(...mine)
        const otherTab = page.kind !== 'unknown' && !PAGES[metric].includes(page.kind)
        setShots((s) =>
          s.map((x) => (x.id === shot.id ? { ...x, status: 'done', kind: page.kind, found: mine.length, skipped: page.skipped, otherTab } : x)),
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
        setShots((s) => s.map((x) => (x.id === shot.id ? { ...x, status: 'failed' } : x)))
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
    if (s.kind === 'unknown' || !s.found) return t('scan.nothing')
    return metric === 'bestiary' ? t('scan.found', { n: s.found }) : t('scan.foundBosses', { n: s.found })
  }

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
                {s.status === 'noWindow' && (
                  <CropPicker
                    image={s.image}
                    url={s.url}
                    rect={null}
                    onRect={(rect) => setShots((all) => all.map((x) => (x.id === s.id ? { ...x, crop: rect, status: 'waiting' } : x)))}
                  />
                )}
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
              {findings.map((f) => {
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
                    <td>{f.name}</td>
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

/** The screenshot with a box the player drags around the Cyclopedia window. */
function CropPicker({ image, url, rect, onRect }: { image: HTMLImageElement; url: string; rect: Rect | null; onRect: (r: Rect) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<Rect | null>(null)
  const scale = useMemo(() => ({ w: image.naturalWidth, h: image.naturalHeight }), [image])
  const toImage = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect()
    return {
      x: Math.min(scale.w, Math.max(0, ((e.clientX - r.left) / r.width) * scale.w)),
      y: Math.min(scale.h, Math.max(0, ((e.clientY - r.top) / r.height) * scale.h)),
    }
  }
  const shown = drag ?? rect
  const norm = (r: Rect): Rect => ({ x0: Math.min(r.x0, r.x1), y0: Math.min(r.y0, r.y1), x1: Math.max(r.x0, r.x1), y1: Math.max(r.y0, r.y1) })
  const pct = (v: number, of: number) => `${(v / of) * 100}%`
  return (
    <div
      ref={box}
      className="scan-crop"
      onPointerDown={(e) => {
        ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
        const p = toImage(e)
        setDrag({ x0: p.x, y0: p.y, x1: p.x, y1: p.y })
      }}
      onPointerMove={(e) => {
        if (!drag) return
        const p = toImage(e)
        setDrag({ ...drag, x1: p.x, y1: p.y })
      }}
      onPointerUp={() => {
        if (drag) {
          const r = norm(drag)
          if (r.x1 - r.x0 > 40 && r.y1 - r.y0 > 40) onRect(r)
        }
        setDrag(null)
      }}
    >
      <img src={url} alt="" draggable={false} />
      {shown && (() => {
        const r = norm(shown)
        return (
          <span
            className="scan-crop-box"
            style={{ left: pct(r.x0, scale.w), top: pct(r.y0, scale.h), width: pct(r.x1 - r.x0, scale.w), height: pct(r.y1 - r.y0, scale.h) }}
          />
        )
      })()}
    </div>
  )
}
