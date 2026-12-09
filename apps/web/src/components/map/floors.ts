/** Map floors as the game numbers them (0 highest, 7 ground, 15 deepest), and their names. */
import type { useT } from '../../i18n'

export const GROUND = 7

/** "7 · ground", "5 · +2 up", "9 · −2 down". */
export const floorLabel = (t: ReturnType<typeof useT>, z: number) =>
  z === GROUND ? t('map.ground', { z }) : z < GROUND ? t('map.above', { z, n: GROUND - z }) : t('map.below', { z, n: z - GROUND })
