/**
 * TibiaWiki `points` gaps / stale values corrected against in-game totals (GuildStats.eu, 2026-03).
 * Keys are {@link achievementSlugForStorage} slugs.
 */
export const ACHIEVEMENT_POINTS_CORRECTIONS: Readonly<Record<string, number>> = {
  hell_rider: 2,
  taskaholic: 6,
  workhorse: 3,
  /** Wiki lists 7; in-game and GuildStats use 6 (keeps catalog sum aligned with cap). */
  pest_control: 6,
  /** Summer 2026 mount achievements; wiki `points` missing on expand rows. */
  six_steps_ahead: 1,
  radiant_nimbus: 1,
}

export function correctedAchievementPoints(
  slug: string,
  wikiPoints: number | null,
): number | null {
  const override = ACHIEVEMENT_POINTS_CORRECTIONS[slug]
  if (override != null) return override
  return wikiPoints
}
