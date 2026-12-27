-- Upgrade `player_xpts` for versioned Atomic Swap, DGW/BGW fixtures_count,
-- calibrated xMins, rotation_risk, and precomputed probabilities.
DROP INDEX IF EXISTS "public"."player_xpts_playerId_gameweekId_key";

ALTER TABLE "public"."player_xpts"
  ADD COLUMN IF NOT EXISTS "data_version" TEXT NOT NULL DEFAULT 'v1',
  ADD COLUMN IF NOT EXISTS "fixtures_count" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "expected_minutes" DECIMAL(5,1) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "avg_mins_per_fixture" DECIMAL(4,1) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "rotation_risk" TEXT NOT NULL DEFAULT 'low',
  ADD COLUMN IF NOT EXISTS "cs_prob" DECIMAL(5,3) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "goal_prob" DECIMAL(5,3) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "expected_goals" DECIMAL(5,3) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "expected_assists" DECIMAL(5,3) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "defcon_pts" DECIMAL(5,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "bonus_pts" DECIMAL(5,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "avg_fdr" DECIMAL(3,2),
  ADD COLUMN IF NOT EXISTS "is_green_fixture" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "is_red_fixture" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "congestion_flag" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "opponents_json" JSONB;

CREATE UNIQUE INDEX IF NOT EXISTS "player_xpts_data_version_playerId_gameweekId_key"
  ON "public"."player_xpts"("data_version", "playerId", "gameweekId");

CREATE INDEX IF NOT EXISTS "player_xpts_data_version_gameweekId_idx"
  ON "public"."player_xpts"("data_version", "gameweekId");

CREATE INDEX IF NOT EXISTS "player_xpts_playerId_gameweekId_idx"
  ON "public"."player_xpts"("playerId", "gameweekId");

-- Create dedicated Admin Override table `player_xmins_overrides`
CREATE TABLE IF NOT EXISTS "public"."player_xmins_overrides" (
    "id" TEXT NOT NULL,
    "player_id" INTEGER NOT NULL,
    "gameweek_id" INTEGER,
    "override_xmins" INTEGER,
    "rotation_flag" TEXT,
    "doctor_note" TEXT,
    "updated_by" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "player_xmins_overrides_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "player_xmins_overrides_player_id_key"
  ON "public"."player_xmins_overrides"("player_id");

CREATE INDEX IF NOT EXISTS "player_xmins_overrides_gameweek_id_idx"
  ON "public"."player_xmins_overrides"("gameweek_id");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'player_xmins_overrides_player_id_fkey'
  ) THEN
    ALTER TABLE "public"."player_xmins_overrides"
      ADD CONSTRAINT "player_xmins_overrides_player_id_fkey"
      FOREIGN KEY ("player_id") REFERENCES "public"."players"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
