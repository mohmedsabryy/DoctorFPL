-- AlterTable: exclusive_stars (safe rich FPL profile metadata: countryIso, chipsHistory, careerSeasons)
ALTER TABLE "public"."exclusive_stars"
  ADD COLUMN IF NOT EXISTS "countryIso" TEXT,
  ADD COLUMN IF NOT EXISTS "chipsHistory" JSONB,
  ADD COLUMN IF NOT EXISTS "careerSeasons" JSONB;

-- AlterTable: exclusive_star_gws (per-GW squad value & bank in tenths)
ALTER TABLE "public"."exclusive_star_gws"
  ADD COLUMN IF NOT EXISTS "teamValue" INTEGER,
  ADD COLUMN IF NOT EXISTS "bank" INTEGER;
