/**
 * The visitor's account settings: everything they chose or set up in this browser besides their
 * characters and Tibia Observer (which the account export carries on their own). One list, so the
 * account export (`lib/browserTransfer.ts`) can't forget one: a new setting that should move with
 * the account is added here.
 *
 * Left out on purpose: caches that refill themselves (boosted monsters, Observer's polling, the
 * notification log and which raids already rang), and where the visitor was on a page (tabs, sort
 * orders, dismissed hints).
 */
export const ACCOUNT_SETTINGS = [
  'tibia100.collections.v1',
  'tibia100.activeChar',
  'tibia100.mainChar',
  'tibia100.score',
  'tibia100.resets',
  'tibia100.lang',
  'ttf.theme',
  'tibia100.dreamScar',
  'ttf.notifications.v1',
  'ttf.creatureChecker.v1',
  'ttf.spawnChances.v1',
  'ttf.huntSessions.v1',
  // Nostr (`nostr/settings.ts`): the switches, relays, follows and mutes, and the key the site made
  // (the export is encrypted end to end; moving it keeps the player's identity and verification).
  'tibia100.nostr',
  'tibia100.nostrKey',
  'tibia100.nostrBunker',
] as const

export type AccountSettings = Partial<Record<(typeof ACCOUNT_SETTINGS)[number], string>>

const isSetting = (k: string): k is (typeof ACCOUNT_SETTINGS)[number] => (ACCOUNT_SETTINGS as readonly string[]).includes(k)

/** This browser's account settings, as stored. */
export function exportSettings(storage: Pick<Storage, 'getItem'> = localStorage): AccountSettings {
  const out: AccountSettings = {}
  for (const k of ACCOUNT_SETTINGS) {
    try {
      const v = storage.getItem(k)
      if (v != null) out[k] = v
    } catch {
      // Storage blocked: nothing to carry.
    }
  }
  return out
}

/**
 * Restore exported settings: each one carried replaces this browser's (the account is moving
 * here), the ones not carried stay. Anything that isn't one of ours is ignored. Returns how many
 * were restored; the page reloads after, since each setting is read once at start.
 */
export function importSettings(settings: unknown, storage: Pick<Storage, 'setItem'> = localStorage): number {
  if (!settings || typeof settings !== 'object') return 0
  let n = 0
  for (const [k, v] of Object.entries(settings)) {
    if (!isSetting(k) || typeof v !== 'string') continue
    try {
      storage.setItem(k, v)
      n++
    } catch {
      // Not saved.
    }
  }
  return n
}
