-- CreateEnum
CREATE TYPE "public"."ScoreVerdict" AS ENUM ('ON_FIRE', 'DIFFERENTIAL_GOLD', 'SOLID', 'WATCH', 'TRAP', 'SELL_NOW', 'FADE', 'PROVISIONAL');

-- CreateEnum
CREATE TYPE "public"."ScoreConfidence" AS ENUM ('HIGH', 'MEDIUM', 'LOW');

-- CreateTable
CREATE TABLE "public"."player_scores" (
    "id" TEXT NOT NULL,
    "playerId" INTEGER NOT NULL,
    "gameweekId" INTEGER NOT NULL,
    "score" INTEGER,
    "output" DECIMAL(5,2),
    "minutes" DECIMAL(5,2),
    "fixtures" DECIMAL(5,2),
    "environment" DECIMAL(5,2),
    "riskFactor" DECIMAL(4,3) NOT NULL,
    "verdict" "public"."ScoreVerdict" NOT NULL,
    "confidence" "public"."ScoreConfidence" NOT NULL,
    "tags" JSONB,
    "insights" JSONB,
    "weightsVersion" TEXT NOT NULL,
    "computedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "player_scores_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "player_scores_gameweekId_score_idx" ON "public"."player_scores"("gameweekId", "score");

-- CreateIndex
CREATE INDEX "player_scores_gameweekId_verdict_idx" ON "public"."player_scores"("gameweekId", "verdict");

-- CreateIndex
CREATE UNIQUE INDEX "player_scores_playerId_gameweekId_key" ON "public"."player_scores"("playerId", "gameweekId");

-- AddForeignKey
ALTER TABLE "public"."player_scores" ADD CONSTRAINT "player_scores_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "public"."players"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."player_scores" ADD CONSTRAINT "player_scores_gameweekId_fkey" FOREIGN KEY ("gameweekId") REFERENCES "public"."gameweeks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
