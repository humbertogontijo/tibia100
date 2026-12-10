/**
 * The one counter for "what does this bring me": `+3/5` with the categories of what's missing,
 * `✓ 5/5` when the character has it all, `—` when nothing is listed. Every row that offers things
 * (raids, mini world changes, events, the raid alarm) ends with it, so they read the same; the
 * words (which ones are missing, "all done", "nothing listed") are in the tooltip.
 */
import type { Offer } from '../lib/observerLinks'
import { CategoryIcon } from './CategoryIcon'
import { IconCheck } from './icons'
import { useT } from '../i18n'

/** `guess`: the offers are what it could bring, not what it brings (a raid not revealed yet). */
export function OfferCount({ offers, guess }: { offers: Pick<Offer, 'metric' | 'name' | 'owned'>[]; guess?: boolean }) {
  const t = useT()
  const missing = offers.filter((o) => !o.owned)
  if (missing.length > 0) {
    const names = missing.map((o) => o.name).join(', ')
    return (
      <span className="offer-count" title={guess ? t('world.raidGuessTitle', { names }) : names}>
        {[...new Set(missing.map((o) => o.metric))].slice(0, 3).map((m) => (
          <CategoryIcon key={m} category={m} />
        ))}
        <b>+{missing.length}</b>
        <span className="offer-count-of">/{offers.length}</span>
      </span>
    )
  }
  if (offers.length > 0)
    return (
      <span className="offer-count all" title={t('world.allHave', { n: offers.length })}>
        <IconCheck />
        <b>{offers.length}</b>
        <span className="offer-count-of">/{offers.length}</span>
      </span>
    )
  return (
    <span className="offer-count none" title={t('world.nothingListed')}>
      —
    </span>
  )
}
