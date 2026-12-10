import { ensureDerived, readDerivedAuctions, type DerivedAuction } from '@tibia100/tibia-bazaar/store'

/**
 * Every stored auction once (the first stored copy of an id), oldest listing day first. Brings each
 * day's derived file up to date first: a new wiki catalog or mapping re-derives it here.
 */
export async function loadAuctions(): Promise<DerivedAuction[]> {
  await ensureDerived()
  const auctions = await readDerivedAuctions()
  reportUnknownAchievements(auctions)
  // Stable: auctions listed the same day keep their stored order.
  return auctions.sort((a, b) => (a.derived.day < b.derived.day ? -1 : a.derived.day > b.derived.day ? 1 : 0))
}

/**
 * Achievement titles on auction pages that the wiki catalog doesn't know yet. They're kept in the
 * auctions and count as soon as `bun run wiki:build` picks them up: no re-fetch needed.
 */
function reportUnknownAchievements(auctions: readonly DerivedAuction[]): void {
  const counts = new Map<string, number>()
  for (const a of auctions) {
    for (const n of a.derived.achievement_unknown ?? []) counts.set(n, (counts.get(n) ?? 0) + 1)
  }
  if (!counts.size) return
  const top = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 10)
  console.warn(
    `[site] ${counts.size} achievement title(s) not in the wiki catalog (run \`bun run wiki:build\`): ` +
      top.map(([n, c]) => `${n} (${c})`).join(', '),
  )
}
