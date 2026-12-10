/**
 * What a shared Today link (`/today/import?ws=`) brings, before any of it is kept: the guide answers
 * about world changes, the World Board's mini world changes and the Dream Scar turn someone read in
 * the game on one world. The player picks what to add; it's then kept on this device (until server
 * save; the Dream Scar turn until cleared) and Today opens. Nothing is added by opening the link.
 */
import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { matchBoard } from '@tibia100/shared/worldStatus'
import { applyShare, readShare, SHARE_PARAM } from '../data/worldStatus'
import { dreamScarBoss } from '../lib/rotations'
import { IconAlert, IconCheck } from '../components/icons'
import { locale, useT } from '../i18n'

const time = (iso: string) => new Date(iso).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })

export function TodayImportPage() {
  const t = useT()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const value = params.get(SHARE_PARAM) ?? ''
  const shared = useMemo(() => (value ? readShare(value) : null), [value])
  const guide = useMemo(() => (shared?.day ? Object.values(shared.day.guide).sort((a, b) => a.change.localeCompare(b.change)) : []), [shared])
  const board = shared?.day?.board ?? null
  const [skipGuide, setSkipGuide] = useState<ReadonlySet<string>>(new Set())
  const [takeBoard, setTakeBoard] = useState(true)
  const [takeDreamScar, setTakeDreamScar] = useState(true)

  if (!shared) {
    return (
      <div className="today-import">
        <div className="page-head">
          <div>
            <h1>{t('ti.title')}</h1>
          </div>
        </div>
        <div className="banner banner-danger">
          <IconAlert />
          <span>{t('wr.linkBad')}</span>
        </div>
        <Link to="/today" className="btn mt-8">
          {t('ti.goToday')}
        </Link>
      </div>
    )
  }

  const picked = {
    guide: guide.map((g) => g.change).filter((c) => !skipGuide.has(c)),
    board: takeBoard && !!board,
    dreamScar: takeDreamScar && shared.dreamScar != null,
  }
  const any = picked.guide.length > 0 || picked.board || picked.dreamScar
  const toggleGuide = (change: string) =>
    setSkipGuide((s) => {
      const next = new Set(s)
      if (next.has(change)) next.delete(change)
      else next.add(change)
      return next
    })
  const add = () => {
    applyShare(shared, picked)
    navigate('/today', { replace: true })
  }

  return (
    <div className="today-import">
      <div className="page-head">
        <div>
          <h1>{t('ti.title')}</h1>
          <p>{t('ti.sub', { world: shared.world })}</p>
        </div>
      </div>

      <div className="stack gap-16">
        {guide.length > 0 && (
          <section className="card card-pad stack gap-8">
            <div className="ti-head">
              <h2 className="section-title">{t('wc.title')}</h2>
              <button
                type="button"
                className="linkish small"
                onClick={() => setSkipGuide(picked.guide.length === guide.length ? new Set(guide.map((g) => g.change)) : new Set())}
              >
                {picked.guide.length === guide.length ? t('ti.none') : t('ti.all')}
              </button>
            </div>
            <ul className="ti-list">
              {guide.map((g) => (
                <li key={g.change}>
                  <label className="ti-item">
                    <input type="checkbox" checked={!skipGuide.has(g.change)} onChange={() => toggleGuide(g.change)} />
                    <span className="grow min-0">
                      <b>{g.change}</b>
                      <span className="muted small"> · {time(g.at)}</span>
                      <q className="ti-quote">{g.says[0]}</q>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </section>
        )}

        {board && (
          <section className="card card-pad stack gap-8">
            <h2 className="section-title">{t('world.mwc')}</h2>
            <label className="ti-item">
              <input type="checkbox" checked={takeBoard} onChange={(e) => setTakeBoard(e.target.checked)} />
              <span className="grow min-0">
                <b>{t('ti.board', { time: time(board.at) })}</b>
                <span className="ti-quote">
                  {board.says
                    .map((s) => {
                      const b = matchBoard(s)
                      return b ? (b.variant ? `${b.change} (${b.variant})` : b.change) : s
                    })
                    .join(', ')}
                </span>
              </span>
            </label>
          </section>
        )}

        {shared.dreamScar != null && (
          <section className="card card-pad stack gap-8">
            <h2 className="section-title">{t('ti.dreamScar')}</h2>
            <label className="ti-item">
              <input type="checkbox" checked={takeDreamScar} onChange={(e) => setTakeDreamScar(e.target.checked)} />
              <span className="grow min-0">
                <b>{t('ti.dreamScarBoss', { boss: dreamScarBoss(shared.world, Date.now(), shared.dreamScar).boss })}</b>
                <span className="ti-quote">{t('ti.dreamScarNote', { world: shared.world })}</span>
              </span>
            </label>
          </section>
        )}

        <p className="muted small">{t('ti.where', { world: shared.world })}</p>
        <div className="ti-actions">
          <Link to="/today" className="btn btn-ghost">
            {t('common.cancel')}
          </Link>
          <button type="button" className="btn btn-primary" disabled={!any} onClick={add}>
            <IconCheck /> {t('ti.add')}
          </button>
        </div>
      </div>
    </div>
  )
}
