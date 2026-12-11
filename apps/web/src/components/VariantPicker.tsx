/**
 * Which of the monsters sharing a name (Nomad, Horse, Butterfly) each row of an auction is: the
 * Char Bazaar can't say, so the player picks (see `lib/variants.ts`).
 */
import { STEP_LABEL, type Catalog } from '../data/catalog'
import { pickVariant, variantLabel, type VariantGroup } from '../lib/variants'
import { useT } from '../i18n'

export function VariantPicker({
  catalog,
  groups,
  picked,
  onChange,
}: {
  catalog: Catalog
  groups: VariantGroup[]
  picked: Record<string, string>
  onChange: (next: Record<string, string>) => void
}) {
  const t = useT()
  const label = (key: string) => variantLabel(catalog.index.bestiary.get(key)!)
  return (
    <div className="card card-pad stack gap-12">
      <div>
        <h2 className="section-title">{t('add.variantsTitle')}</h2>
        <p className="muted small mt-4">{t('add.variantsText', { names: groups.map((g) => g.name).join(', ') })}</p>
      </div>
      {groups.map((g) => (
        <div key={g.keys[0]} className="variant-group">
          {g.rows.map((r) => (
            <label key={r.key} className="variant-row">
              <span className="small">
                {r.step != null ? STEP_LABEL.bestiary[r.step] : t('add.variantStarted')}
                {r.animus ? ` · ${t('scan.animus')}` : ''}
                {r.echo ? ` · ${t('scan.echo')}` : ''}
              </span>
              <select
                className="select"
                value={picked[r.key] ?? r.key}
                onChange={(e) => onChange(pickVariant(picked, g.rows.map((x) => x.key), r.key, e.target.value))}
              >
                {g.keys.map((k) => (
                  <option key={k} value={k}>
                    {label(k)}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      ))}
    </div>
  )
}

/** A note that a bazaar snapshot's Nomads, Horses or Butterflies are placed by a guess. */
export function VariantGuessNote({ names }: { names: string[] }) {
  const t = useT()
  if (!names.length) return null
  return <span className="muted small variant-note">{t('snap.variantsGuess', { names: names.join(', ') })}</span>
}
