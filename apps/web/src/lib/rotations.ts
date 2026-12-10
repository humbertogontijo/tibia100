/**
 * Rotations that follow the server-save calendar, worked out from the date alone (TibiaWiki's own
 * formulas, checked 2026-12-10):
 *
 * - The Dream Scar boss (`Dream Scar/Boss of the Day`, `Template:Dream Scar Boss`): five bosses in
 *   turn, one per server save. An extra server save on a world moves its turn on by one, so each
 *   world has its own offset (`Template:Dream Scar Boss/Offsets`), which the wiki marks uncertain
 *   for some worlds and nobody updates on the day it happens.
 * - The Tibiadrome rotation (`Tibiadrome/Rotation`): two weeks, from the server save of every other
 *   Wednesday since July 14, 2021, the same on every world whatever its extra server saves.
 */
import { lastServerSaveMs, serverParts, serverWallToMs } from './monsterChecks'

const DAY_MS = 86_400_000

/** Days since 1970-01-01 of the server day: the day of the last server save. */
export function serverDayNumber(nowMs: number): number {
  const { year, month, day } = serverParts(lastServerSaveMs(nowMs))
  return Date.UTC(year, month - 1, day) / DAY_MS
}

/** The server save (10:00 server time) on the server day `day` (`serverDayNumber`). */
function serverSaveOn(day: number): number {
  const d = new Date(day * DAY_MS)
  return serverWallToMs({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() }, { hour: 10, minute: 0, second: 0 })
}

// ---- Dream Scar ----------------------------------------------------------------------------

/** In turn order, starting from day 0 at offset 0 (the wiki's `#switch`, which adds 1 + 4). */
export const DREAM_SCAR_BOSSES = ['Maxxenius', 'Alptramun', 'Izcandar the Banished', 'Plagueroot', 'Malofur Mangrinder'] as const

/** How many turns each world is ahead of most worlds, from the wiki. */
const DREAM_SCAR_OFFSET: Record<string, number> = {
  Antica: 1, Astera: 4, Axera: 2, Belobra: 1, Bombra: 3, Bona: 2, Calmera: 0, Celebra: 2,
  Celesta: 2, Collabra: 0, Damora: 2, Descubra: 1, Dia: 2, Epoca: 2, Etebra: 1, Ferobra: 2,
  Gentebra: 3, Gladera: 3, Gravitera: 4, Guerribra: 3, Harmonia: 1, Havera: 0, Honbra: 2,
  Inabra: 1, Issobra: 4, Jacabra: 4, Jadebra: 3, Jaguna: 0, Kalibra: 3, Kendria: 3, Lobera: 1,
  Luminera: 0, Lutabra: 0, Luzibra: 0, Maligna: 3, Menera: 3, Monza: 2, Nefera: 4, Nevia: 4,
  Obscubra: 3, Ombra: 2, Pacera: 2, Peloria: 3, Premia: 2, Pulsera: 3, Quelibra: 1, Quidera: 3,
  Quintera: 2, Rasteibra: 4, Refugia: 1, Retalia: 4, Runera: 0, Secura: 2, Serdebra: 2,
  Solidera: 2, Sonira: 2, Talera: 3, Thyria: 0, Tornabra: 0, Ustebra: 4, Utobra: 2, Venebra: 2,
  Victoris: 4, Vunira: 1, Wintera: 2, Yonabra: 4, Yovera: 3, Zunera: 0,
}
/** Offsets the wiki marks uncertain. A world on neither list (a new one) is taken as 0, uncertain. */
const DREAM_SCAR_UNCERTAIN: Record<string, number> = {
  Aethera: 0, Blumera: 0, Bravoria: 0, Cantabra: 0, Castela: 0, Citra: 0, Dracobra: 0, Eclipta: 0,
  Esmera: 0, Firmera: 0, Floribra: 0, Gladibra: 0, Hostera: 0, Idyllia: 0, Ignibra: 0, Ignitera: 0,
  Impulsa: 0, Junera: 0, Kalanta: 0, Kalimera: 0, Kanda: 0, Kardera: 0, Karmeya: 0, Monstera: 0,
  Mykera: 0, Nadora: 3, Noctalia: 0, Oceanis: 0, Opulera: 0, Ourobra: 0, Ousabra: 4, Sombra: 0,
  Stralis: 1, Syrena: 0, Tempestera: 0, Terribra: 0, Unebra: 0, Wildera: 0, Xybra: 0, Xyla: 0,
  Xymera: 0, Yubra: 0, Zuna: 0,
}

export type DreamScarBoss = (typeof DREAM_SCAR_BOSSES)[number]

export type DreamScarDay = {
  boss: DreamScarBoss
  /** Where the world's offset comes from: the wiki, a guess (the wiki isn't sure, or doesn't list
   * the world), or the player, who saw the boss on their world. */
  source: 'wiki' | 'guess' | 'player'
  /** The world's offset: how many turns it is ahead of most worlds. */
  offset: number
  /** When the next one takes the stage. */
  nextMs: number
}

const N = DREAM_SCAR_BOSSES.length
const mod = (a: number) => ((a % N) + N) % N

/**
 * Today's Dream Scar boss on `world` (most worlds' when it's empty). `playerOffset` is the offset
 * the player set for the world (`dreamScarOffset`), which wins over the wiki's.
 */
export function dreamScarBoss(world: string, nowMs: number, playerOffset?: number): DreamScarDay {
  const name = world.trim()
  const known = DREAM_SCAR_OFFSET[name]
  const offset = playerOffset ?? known ?? DREAM_SCAR_UNCERTAIN[name] ?? 0
  const day = serverDayNumber(nowMs)
  return {
    boss: DREAM_SCAR_BOSSES[mod(day + offset)]!,
    source: playerOffset != null ? 'player' : !name || known !== undefined ? 'wiki' : 'guess',
    offset: mod(offset),
    nextMs: serverSaveOn(day + 1),
  }
}

/** The offset that makes `boss` today's boss: what to save when a player sees it on their world. */
export function dreamScarOffset(boss: DreamScarBoss, nowMs: number): number {
  return mod(DREAM_SCAR_BOSSES.indexOf(boss) - serverDayNumber(nowMs))
}

// ---- Tibiadrome ----------------------------------------------------------------------------

/** The first rotation's server day: Wednesday, July 14, 2021. */
const DROME_START_DAY = Date.UTC(2021, 6, 14) / DAY_MS
const DROME_DAYS = 14

export type DromeRotation = {
  /** Counted from the first one, as the wiki does. */
  number: number
  startMs: number
  endMs: number
}

export function dromeRotation(nowMs: number): DromeRotation {
  const k = Math.floor((serverDayNumber(nowMs) - DROME_START_DAY) / DROME_DAYS)
  const start = DROME_START_DAY + k * DROME_DAYS
  return { number: k + 1, startMs: serverSaveOn(start), endMs: serverSaveOn(start + DROME_DAYS) }
}
