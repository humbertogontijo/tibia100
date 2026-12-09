import { achievementIdsFromNames } from '@tibia100/tibia-bazaar/canon'
import { rowToAuctionFact, type AuctionFact } from '@tibia100/tibia-bazaar/models'
import { auctionStartDay } from '../releases.ts'
import { iterAllFactRows } from '@tibia100/tibia-bazaar/store'

/** Every stored auction once, oldest first (by `auctionStartDay`). */
export function loadFacts(): AuctionFact[] {
  const facts: AuctionFact[] = []
  for (const row of iterAllFactRows()) facts.push(rowToAuctionFact(row))
  reportUnknownAchievements(facts)
  const seenAuctions = new Set<number>()
  return facts
    .filter((f) =>
      seenAuctions.has(f.auction_id) ? false : (seenAuctions.add(f.auction_id), true),
    )
    .sort((a, b) => {
      const da = auctionStartDay(a)
      const db = auctionStartDay(b)
      return da < db ? -1 : da > db ? 1 : 0
    })
}

/**
 * Achievement titles on auction pages that the wiki catalog doesn't know yet. They're kept in the
 * facts and count as soon as `bun run wiki:build` picks them up: no re-fetch needed.
 */
function reportUnknownAchievements(facts: AuctionFact[]): void {
  const counts = new Map<string, number>()
  for (const f of facts) {
    if (!f.achievement_names?.length) continue
    for (const n of achievementIdsFromNames(f.achievement_names).unknown) counts.set(n, (counts.get(n) ?? 0) + 1)
  }
  if (!counts.size) return
  const top = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 10)
  console.warn(
    `[site] ${counts.size} achievement title(s) not in the wiki catalog (run \`bun run wiki:build\`): ` +
      top.map(([n, c]) => `${n} (${c})`).join(', '),
  )
}
