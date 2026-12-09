import achievementsWiki from '@tibia100/tibia-wiki/generated/v1/achievements'
import mountsWiki from '@tibia100/tibia-wiki/generated/v1/mounts'
import type { OutfitUnlock } from '@tibia100/shared/siteData'
import { DEFAULT_OUTFIT_TYPES, EXTRA_OUTFIT_UNLOCKS, MOUNT_ACHIEVEMENT_FIXES, SECOND_ADDON_NEEDS_FIRST } from './fixes.ts'

/**
 * Outfits and mounts whose wiki page names an achievement that proves you have them, so importing
 * achievements can fill those in. Mounts are left out when the achievement doesn't pin one down
 * ("a blue, green or red barrel"); sex-specific outfit achievements come from EXTRA_OUTFIT_UNLOCKS.
 */
export function achievementUnlocks() {
  const byName = new Map(achievementsWiki.filter((a) => a.achievementId).map((a) => [a.name.toLowerCase(), a]))
  const find = (name: string | null | undefined) =>
    name ? byName.get(name.toLowerCase().replace(/\s*\(achievement\)$/, '')) : undefined
  const mountsPer = new Map<string, number>()
  for (const m of mountsWiki) {
    const ach = m.achievement ?? MOUNT_ACHIEVEMENT_FIXES[m.name]
    if (ach) mountsPer.set(ach, (mountsPer.get(ach) ?? 0) + 1)
  }

  // Every achievement whose spoiler links an outfit page ("[[Discoverer Outfits]]"), by outfit name:
  // an outfit's wiki entry names one achievement, but others can prove the plain outfit or an addon
  // (Widely Travelled: the basic Discoverer outfit; Measuring the World: its second addon).
  const linking = new Map<string, typeof achievementsWiki>()
  for (const a of achievementsWiki) {
    if (!a.achievementId) continue
    for (const m of (a.spoiler ?? '').matchAll(/\[\[([^\]|]+?) Outfits?(?:\|[^\]]*)?\]\]/g)) {
      const list = linking.get(m[1]!) ?? []
      if (!list.includes(a)) list.push(a)
      linking.set(m[1]!, list)
    }
  }

  const fromWiki = (a: (typeof achievementsWiki)[number] | undefined): OutfitUnlock | null => {
    if (!a) return null
    const spoiler = a.spoiler ?? ''
    if (/\bmale\b/i.test(spoiler)) return null // sex-specific: see EXTRA_OUTFIT_UNLOCKS
    const addons = /second (\[\[[^\]]*\]\] )?addon/i.test(spoiler)
      ? 2
      : /first (\[\[[^\]]*\]\] )?addon/i.test(spoiler)
        ? 1
        : // Completing an outfit's page or its outfits quest ("Complete the [[Rift Warrior Outfits
          // Quest]]") is the whole outfit: Rift Warrior's holders on the bazaar match full-outfit owners.
          /both (of its )?addons|\bfull\b|\bcomplete \[\[|complet(e|ing) the \[\[[^\]]*Outfits?( Quest)?\]\]/i.test(spoiler)
          ? 3
          : 0
    return { ach: String(a.achievementId), addons }
  }
  const outfitUnlock = (
    name: string,
    achievement: string | null | undefined,
    type: string | null | undefined,
  ): { unlocks?: OutfitUnlock[]; default?: true } => {
    const unlocks: OutfitUnlock[] = []
    for (const a of [find(achievement), ...(linking.get(name) ?? [])]) {
      const u = fromWiki(a)
      if (!u || unlocks.some((x) => x.ach === u.ach)) continue
      // The second addon can only be had with the first: proving it proves both.
      if (u.addons === 2 && SECOND_ADDON_NEEDS_FIRST.has(name)) u.addons = 3
      unlocks.push(u)
    }
    for (const x of EXTRA_OUTFIT_UNLOCKS[name] ?? []) {
      const a = find(x.ach)
      if (!a) throw new Error(`EXTRA_OUTFIT_UNLOCKS: no achievement named ${x.ach}`)
      if (!unlocks.some((u) => u.ach === String(a.achievementId) && u.sex === x.sex))
        unlocks.push({ ach: String(a.achievementId), addons: x.addons, ...(x.sex ? { sex: x.sex } : {}) })
    }
    return {
      ...(unlocks.length ? { unlocks } : {}),
      ...(type && DEFAULT_OUTFIT_TYPES.has(type) ? { default: true as const } : {}),
    }
  }
  const mountUnlock = (name: string | null | undefined): { ach?: string; achOneOf?: string } => {
    const a = find(name)
    if (!a) return {}
    if ((mountsPer.get(name!) ?? 0) > 1 && /\bor\b/i.test(a.spoiler ?? '')) return { achOneOf: String(a.achievementId) }
    return { ach: String(a.achievementId) }
  }
  return { outfitUnlock, mountUnlock }
}
