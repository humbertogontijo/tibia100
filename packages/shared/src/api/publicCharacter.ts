import { z } from 'zod'
import { publicPointStatSnapshotSchema } from './pointStatsSnapshot'
import type {
  BestiaryProgress,
  BestiaryStep,
  BosstiaryProgress,
  BosstiaryStep,
} from '../bestiaryBosstiary'
import type { BazaarOutfitEntry, BazaarItemRow, BazaarStoreItemRow } from '../characterBazaarFields'
import type { CharacterOutfit } from '../characterOutfit'

const characterOutfitSchema: z.ZodType<CharacterOutfit> = z.object({
  id: z.string(),
  addons: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
  colors: z.array(z.number()),
  mountId: z.string().nullable().optional(),
})

const bestiaryStepSchema = z.union([
  z.literal(0),
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
]) as z.ZodType<BestiaryStep>

const bestiaryEntrySchema = z.object({
  slug: z.string().optional(),
  step: bestiaryStepSchema,
  kills: z.number(),
  name: z.string(),
  masteryUnlocked: z.boolean(),
})

const bestiaryProgressSchema: z.ZodType<BestiaryProgress> = z.object({
  entries: z.array(bestiaryEntrySchema),
})

const bosstiaryStepSchema = z.union([
  z.literal(0),
  z.literal(1),
  z.literal(2),
  z.literal(3),
]) as z.ZodType<BosstiaryStep>

const bosstiaryEntrySchema = z.object({
  slug: z.string().optional(),
  step: bosstiaryStepSchema,
  kills: z.number(),
  name: z.string(),
})

const bosstiaryProgressSchema: z.ZodType<BosstiaryProgress> = z.object({
  entries: z.array(bosstiaryEntrySchema),
})

const bazaarOutfitEntrySchema: z.ZodType<BazaarOutfitEntry> = z.object({
  lookTypeId: z.string(),
  type: z.number(),
})

const bazaarStoreItemRowSchema: z.ZodType<BazaarStoreItemRow> = z.object({
  itemKey: z.string(),
  amount: z.number(),
})

const bazaarItemRowSchema: z.ZodType<BazaarItemRow> = bazaarStoreItemRowSchema

const bazaarItemsFieldSchema = z.array(bazaarItemRowSchema).nullable().optional()

/** Population % per slug from GET /characters/:id (`rarityPopulationPcts`). */
export const characterRarityPopulationPctsSchema = z
  .object({
    achievement: z.record(z.string(), z.number()).optional(),
    bestiary: z.record(z.string(), z.number()).optional(),
    bosstiary: z.record(z.string(), z.number()).optional(),
    quest: z.record(z.string(), z.number()).optional(),
    outfit: z.record(z.string(), z.number()).optional(),
    mount: z.record(z.string(), z.number()).optional(),
  })
  .partial()

export type CharacterRarityPopulationPcts = z.infer<
  typeof characterRarityPopulationPctsSchema
>

/**
 * GET /characters/:id JSON body (after merge).
 */
export const publicCharacterSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    world: z.string().nullable(),
    level: z.number().nullable(),
    vocation: z.string().nullable(),
    sex: z.string().nullable(),
    skills: z.record(z.string(), z.number()).nullable(),
    achievementPoints: z.number().nullable(),
    /** From latest Tibia Data API snapshot (`character_data.achievement_points`), if any. */
    tibiaDataAchievementPoints: z.number().nullable().optional(),
    /** From latest Tibia Data API snapshot (`character_data.unlocked_titles`), if any. */
    unlockedTitles: z.number().nullable().optional(),
    /**
     * Tibia completed ratio in [0, 1]: (boss + charm + achievement×10 + titles×100) / max.
     * Null when none of those inputs are available.
     */
    completeness: z.number().nullable().optional(),
    bossPoints: z.number().nullable(),
    huntingTaskPoints: z.number().nullable(),
    outfit: characterOutfitSchema.nullable(),
    bestiary: bestiaryProgressSchema.nullable(),
    bosstiary: bosstiaryProgressSchema.nullable(),
    profileAuctionEnd: z.string().nullable().optional(),
    /** World transfer open (`transfer_type === 'regular'` on Tibia Data worlds list); not scraped from Tibia.com. */
    transfer: z.boolean().nullable().optional(),
    /** Tibia Data worlds `battleye_date` (`"release"` = green BattleEye icon). */
    battleyeDate: z.string().nullable().optional(),
    transferType: z.string().nullable().optional(),
    charmExpansion: z.boolean().nullable().optional(),
    charmPointsTotal: z.number().nullable().optional(),
    hirelingCount: z.number().nullable().optional(),
    hirelingJobs: z.number().nullable().optional(),
    hirelingOutfits: z.number().nullable().optional(),
    huntingSlot: z.boolean().nullable().optional(),
    preySlot: z.boolean().nullable().optional(),
    animusMasteries: z.number().nullable().optional(),
    imbuements: z.array(z.string()).nullable().optional(),
    quests: z.array(z.string()).nullable().optional(),
    featuredItems: z.array(z.string()).nullable().optional(),
    items: bazaarItemsFieldSchema,
    gemLesser: z.number().nullable().optional(),
    gemRegular: z.number().nullable().optional(),
    gemGreater: z.number().nullable().optional(),
    greaterGems: z.array(z.string()).nullable().optional(),
    storeItems: z.array(bazaarStoreItemRowSchema).nullable().optional(),
    outfits: z.array(bazaarOutfitEntrySchema).nullable().optional(),
    storeOutfits: z.array(bazaarOutfitEntrySchema).nullable().optional(),
    mounts: z.array(z.string()).nullable().optional(),
    storeMounts: z.array(z.string()).nullable().optional(),
    achievements: z.array(z.string()).nullable().optional(),
    inputAchievements: z.array(z.string()).nullable().optional(),
    inputBestiary: bestiaryProgressSchema.nullable().optional(),
    inputBosstiary: bosstiaryProgressSchema.nullable().optional(),
    compendiumAuctionSlugs: z
      .object({
        achievements: z.array(z.string()),
        bestiary: z.array(z.string()),
        bosstiary: z.array(z.string()),
      })
      .optional(),
    rarityPopulationPcts: characterRarityPopulationPctsSchema.optional(),
    pointStatSnapshot: publicPointStatSnapshotSchema.optional(),
    provenance: z.number(),
    sourceUpdatedAt: z.string().nullable(),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .strict()

export type PublicCharacter = z.infer<typeof publicCharacterSchema>
