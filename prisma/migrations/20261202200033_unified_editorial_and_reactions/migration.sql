-- CreateEnum
CREATE TYPE "public"."ContentKind" AS ENUM ('ARTICLE', 'LEAK', 'PRESS_CONFERENCE', 'TIP');

-- CreateEnum
CREATE TYPE "public"."ReactionType" AS ENUM ('LIKE', 'FIRE', 'THINKING', 'SHOCK');

-- AlterTable
ALTER TABLE "public"."articles" ADD COLUMN     "credibility" "public"."LeakCredibility",
ADD COLUMN     "gameweekId" INTEGER,
ADD COLUMN     "isPinned" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "kind" "public"."ContentKind" NOT NULL DEFAULT 'ARTICLE',
ADD COLUMN     "teamId" INTEGER,
ADD COLUMN     "telegramNotifiedAt" TIMESTAMP(3),
ALTER COLUMN "titleEn" DROP NOT NULL;

-- CreateTable
CREATE TABLE "public"."article_players" (
    "articleId" TEXT NOT NULL,
    "playerId" INTEGER NOT NULL,

    CONSTRAINT "article_players_pkey" PRIMARY KEY ("articleId","playerId")
);

-- CreateTable
CREATE TABLE "public"."content_reactions" (
    "id" TEXT NOT NULL,
    "articleId" TEXT,
    "expertEntryId" TEXT,
    "visitorKey" TEXT NOT NULL,
    "userId" TEXT,
    "type" "public"."ReactionType" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "content_reactions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "article_players_playerId_idx" ON "public"."article_players"("playerId");

-- CreateIndex
CREATE INDEX "content_reactions_articleId_type_idx" ON "public"."content_reactions"("articleId", "type");

-- CreateIndex
CREATE INDEX "content_reactions_expertEntryId_type_idx" ON "public"."content_reactions"("expertEntryId", "type");

-- CreateIndex
CREATE UNIQUE INDEX "content_reactions_articleId_visitorKey_key" ON "public"."content_reactions"("articleId", "visitorKey");

-- CreateIndex
CREATE UNIQUE INDEX "content_reactions_expertEntryId_visitorKey_key" ON "public"."content_reactions"("expertEntryId", "visitorKey");

-- CreateIndex
CREATE INDEX "articles_kind_status_publishedAt_idx" ON "public"."articles"("kind", "status", "publishedAt");

-- CreateIndex
CREATE INDEX "articles_teamId_idx" ON "public"."articles"("teamId");

-- CreateIndex
CREATE INDEX "articles_gameweekId_idx" ON "public"."articles"("gameweekId");

-- AddForeignKey
ALTER TABLE "public"."articles" ADD CONSTRAINT "articles_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "public"."teams"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."articles" ADD CONSTRAINT "articles_gameweekId_fkey" FOREIGN KEY ("gameweekId") REFERENCES "public"."gameweeks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."article_players" ADD CONSTRAINT "article_players_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "public"."articles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."article_players" ADD CONSTRAINT "article_players_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "public"."players"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."content_reactions" ADD CONSTRAINT "content_reactions_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "public"."articles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."content_reactions" ADD CONSTRAINT "content_reactions_expertEntryId_fkey" FOREIGN KEY ("expertEntryId") REFERENCES "public"."expert_entries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."content_reactions" ADD CONSTRAINT "content_reactions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
