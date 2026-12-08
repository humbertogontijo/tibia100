import { Link } from 'react-router-dom'
import {
  BESTIARY_DIFFICULTIES,
  BESTIARY_KILLS,
  BOSS_CLASSES,
  BOSS_KILLS,
  BOSS_STEP_POINTS,
  CHARM_POINTS,
  ECHO_WARDEN_POINTS,
} from '@tibia100/shared/completion'
import { useCatalogState } from '../data/CatalogProvider'
import { useCountResets } from '../data/prefs'
import { partWeights } from '@tibia100/shared/completion'
import { AXIS_LABEL, axisOf, maxParts, PART_LABEL, PART_RULE, PART_UNIT, PARTS } from '../lib/completion'
import { fmt, tr, useT } from '../i18n'

export function AboutPage() {
  const { catalog } = useCatalogState()
  const [resets] = useCountResets()
  const max = catalog ? maxParts(catalog, resets) : null
  const rare = catalog?.bestiary.filter((b) => b.rare).length ?? 0
  const t = useT()
  const n = (x: number | undefined) => (x == null ? '…' : fmt(x))
  const weights = partWeights()

  return (
    <article className="prose">
      <span className="eyebrow">{t('nav.about')}</span>
      <h1 style={{ marginTop: 8 }}>{t('layout.howScore')}</h1>
      <p style={{ marginTop: 12 }}>{t('about.p1')}</p>
      <p>
        <code>{t('about.formula')}</code>
      </p>
      <p>{t('about.p2')}</p>
      <p>{t('about.p3')}</p>
      <p>{t('about.p4')}</p>
      <p>{t('about.p5')}</p>

      {max && (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('about.thCategory')}</th>
                <th>{t('about.thCounted')}</th>
                <th className="num">{t('about.thInGame')}</th>
                <th className="num">{t('about.thShare')}</th>
              </tr>
            </thead>
            <tbody>
              {PARTS.map((k) => (
                <tr key={k}>
                  <td>
                    {PART_LABEL[k]}
                    <div className="muted small">{AXIS_LABEL[axisOf(k)]}</div>
                  </td>
                  <td className="muted small">{PART_RULE[k]}</td>
                  <td className="num">
                    {fmt(max[k])} <span className="muted small">{PART_UNIT[k]}</span>
                  </td>
                  <td className="num">{fmt(Math.round(weights[k] * 1000) / 10)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p>
        {t('about.maxima', {
          creatures: n(catalog?.bestiary.length),
          bosses: n(catalog?.bosstiary.length),
          achievements: n(catalog?.achievement.length),
          titles: n(catalog?.title.length),
          quests: n(catalog?.quest.length),
          outfits: n(catalog?.outfit.length),
          mounts: n(catalog?.mount.length),
        })}
      </p>

      <h2>{t('about.charmTitle')}</h2>
      <p>{t('about.charmText', { rare })}</p>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>{t('about.thDifficulty')}</th>
              <th className="num">{t('about.thKills')}</th>
              <th className="num">{t('titles.charmPoints')}</th>
              <th className="num">{t('about.thVeryRare')}</th>
              <th className="num">Echo Warden</th>
            </tr>
          </thead>
          <tbody>
            {BESTIARY_DIFFICULTIES.map((d) => (
              <tr key={d}>
                <td>{d}</td>
                <td className="num">{fmt(BESTIARY_KILLS[d][2])}</td>
                <td className="num">{CHARM_POINTS[d]}</td>
                <td className="num">{CHARM_POINTS[d] * 2}</td>
                <td className="num">+{ECHO_WARDEN_POINTS[d]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>{t('about.bossTitle')}</h2>
      <p>{t('about.bossText')}</p>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>{t('facet.class')}</th>
              <th className="num">{t('about.thBossKills')}</th>
              <th className="num">{t('about.thPerStep')}</th>
              <th className="num">{t('about.thTotal')}</th>
            </tr>
          </thead>
          <tbody>
            {BOSS_CLASSES.map((c) => {
              const p = BOSS_STEP_POINTS[c]
              return (
                <tr key={c}>
                  <td>{c}</td>
                  <td className="num">{BOSS_KILLS[c].join(' / ')}</td>
                  <td className="num">
                    {p[1]} + {p[2] - p[1]} + {p[3] - p[2]}
                  </td>
                  <td className="num">{p[3]}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <h2>{t('about.achTitle')}</h2>
      <p>{t('about.achText')}</p>

      <h2>{t('filter.rarity')}</h2>
      <p>{t('about.rarityText')}</p>

      <h2>{t('about.planTitle')}</h2>
      <ul>
        <li>{tr('about.plan1', { b: <b>{t('about.plan1b')}</b> })}</li>
        <li>{tr('about.plan2', { b: <b>{t('about.plan2b')}</b> })}</li>
        <li>{tr('about.plan3', { b: <b>{t('about.plan3b')}</b> })}</li>
      </ul>

      <h2>{t('about.dataTitle')}</h2>
      <ul>
        <li>{t('about.data1')}</li>
        <li>{t('about.data2')}</li>
        <li>
          {t('about.data3', { n: catalog ? fmt(catalog.characters) : t('about.tensOfThousands') })}
          {catalog?.countSample
            ? ` ${t('about.data3Sample', { n: fmt(catalog.countSampleOf ?? catalog.countSample.length) })}`
            : ''}
          {' '}
          {t('about.data3Rest')}
        </li>
      </ul>
      <p>{t('about.fanSite')}</p>
      <p style={{ marginTop: 24 }}>
        <Link to="/" className="btn btn-primary">
          {t('home.step1')}
        </Link>
      </p>
    </article>
  )
}
