-- CreateEnum
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type WHERE typname = 'ExclusiveCategory'
  ) THEN
    CREATE TYPE "public"."ExclusiveCategory" AS ENUM (
      'FOOTBALLERS',
      'ALL_TIME',
      'ARAB_CREATORS',
      'FPL_CREATORS'
    );
  END IF;
END $$;

-- CreateTable: exclusive_stars
CREATE TABLE IF NOT EXISTS "public"."exclusive_stars" (
  "id" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "category" "public"."ExclusiveCategory" NOT NULL,
  "nameAr" TEXT NOT NULL,
  "nameEn" TEXT NOT NULL,
  "bioAr" TEXT,
  "bioEn" TEXT,
  "photoUrl" TEXT,
  "avatarKey" TEXT,
  "clubCode" INTEGER,
  "clubLabelAr" TEXT,
  "clubLabelEn" TEXT,
  "allTimeRank" INTEGER,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "privacyShield" BOOLEAN NOT NULL DEFAULT false,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "fplManagerId" INTEGER NOT NULL,
  "lastSyncedGw" INTEGER,
  "lastSyncedAt" TIMESTAMP(3),
  "syncError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "exclusive_stars_pkey" PRIMARY KEY ("id")
);

-- CreateTable: exclusive_star_gws
CREATE TABLE IF NOT EXISTS "public"."exclusive_star_gws" (
  "id" TEXT NOT NULL,
  "starId" TEXT NOT NULL,
  "gameweekId" INTEGER NOT NULL,
  "formation" TEXT NOT NULL,
  "activeChip" "public"."Chip",
  "gwPoints" INTEGER NOT NULL DEFAULT 0,
  "transferCost" INTEGER NOT NULL DEFAULT 0,
  "transfersCount" INTEGER NOT NULL DEFAULT 0,
  "pointsOnBench" INTEGER NOT NULL DEFAULT 0,
  "totalPoints" INTEGER NOT NULL DEFAULT 0,
  "overallRank" INTEGER,
  "gwRank" INTEGER,
  "captainPlayerId" INTEGER,
  "vicePlayerId" INTEGER,
  "picks" JSONB NOT NULL,
  "transfers" JSONB NOT NULL,
  "autoSubs" JSONB NOT NULL,
  "isFinalized" BOOLEAN NOT NULL DEFAULT false,
  "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "exclusive_star_gws_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "exclusive_stars_slug_key"
  ON "public"."exclusive_stars"("slug");

CREATE UNIQUE INDEX IF NOT EXISTS "exclusive_stars_fplManagerId_key"
  ON "public"."exclusive_stars"("fplManagerId");

CREATE INDEX IF NOT EXISTS "exclusive_stars_category_active_sortOrder_idx"
  ON "public"."exclusive_stars"("category", "active", "sortOrder");

CREATE INDEX IF NOT EXISTS "exclusive_stars_category_allTimeRank_idx"
  ON "public"."exclusive_stars"("category", "allTimeRank");

CREATE UNIQUE INDEX IF NOT EXISTS "exclusive_star_gws_starId_gameweekId_key"
  ON "public"."exclusive_star_gws"("starId", "gameweekId");

CREATE INDEX IF NOT EXISTS "exclusive_star_gws_gameweekId_idx"
  ON "public"."exclusive_star_gws"("gameweekId");

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'exclusive_star_gws_starId_fkey'
  ) THEN
    ALTER TABLE "public"."exclusive_star_gws"
      ADD CONSTRAINT "exclusive_star_gws_starId_fkey"
      FOREIGN KEY ("starId") REFERENCES "public"."exclusive_stars"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'exclusive_star_gws_gameweekId_fkey'
  ) THEN
    ALTER TABLE "public"."exclusive_star_gws"
      ADD CONSTRAINT "exclusive_star_gws_gameweekId_fkey"
      FOREIGN KEY ("gameweekId") REFERENCES "public"."gameweeks"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
