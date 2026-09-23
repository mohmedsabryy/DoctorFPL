-- CreateEnum
CREATE TYPE "public"."Role" AS ENUM ('USER', 'EDITOR', 'ADMIN');

-- CreateEnum
CREATE TYPE "public"."Locale" AS ENUM ('EN', 'AR');

-- CreateEnum
CREATE TYPE "public"."ContentStatus" AS ENUM ('DRAFT', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "public"."LeakCredibility" AS ENUM ('CONFIRMED', 'STRONG', 'RUMOUR', 'SPECULATION');

-- CreateEnum
CREATE TYPE "public"."TransferDirection" AS ENUM ('IN', 'OUT');

-- CreateEnum
CREATE TYPE "public"."Chip" AS ENUM ('WC', 'FH', 'BB', 'TC');

-- CreateEnum
CREATE TYPE "public"."ExpertTier" AS ENUM ('LEGEND', 'PRO', 'RISING');

-- CreateEnum
CREATE TYPE "public"."ExpertStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "public"."InfluencerStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "public"."DeadlineTier" AS ENUM ('T24H', 'T6H', 'T2H', 'T1H', 'T30M', 'T10M');

-- CreateEnum
CREATE TYPE "public"."NotifyType" AS ENUM ('ARTICLE', 'EXPERT_FORMATION', 'LEAK', 'PRESS_CONFERENCE', 'CAPTAINCY_OPEN', 'DEADLINE_REMINDER');

-- CreateEnum
CREATE TYPE "public"."NotifyStatus" AS ENUM ('QUEUED', 'SENT', 'FAILED');

-- CreateTable
CREATE TABLE "public"."users" (
    "id" TEXT NOT NULL,
    "name" TEXT,
    "email" TEXT NOT NULL,
    "emailVerified" TIMESTAMP(3),
    "image" TEXT,
    "passwordHash" TEXT,
    "role" "public"."Role" NOT NULL DEFAULT 'USER',
    "locale" "public"."Locale" NOT NULL DEFAULT 'EN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."accounts" (
    "userId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "providerAccountId" TEXT NOT NULL,
    "refresh_token" TEXT,
    "access_token" TEXT,
    "expires_at" INTEGER,
    "token_type" TEXT,
    "scope" TEXT,
    "id_token" TEXT,
    "session_state" TEXT,

    CONSTRAINT "accounts_pkey" PRIMARY KEY ("provider","providerAccountId")
);

-- CreateTable
CREATE TABLE "public"."sessions" (
    "sessionToken" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expires" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("sessionToken")
);

-- CreateTable
CREATE TABLE "public"."verification_tokens" (
    "identifier" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "expires" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "verification_tokens_pkey" PRIMARY KEY ("identifier","token")
);

-- CreateTable
CREATE TABLE "public"."user_preferences" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "locale" "public"."Locale" NOT NULL DEFAULT 'EN',
    "deadlineTiers" "public"."DeadlineTier"[] DEFAULT ARRAY['T24H', 'T2H', 'T10M']::"public"."DeadlineTier"[],
    "notifyArticle" BOOLEAN NOT NULL DEFAULT true,
    "notifyExpert" BOOLEAN NOT NULL DEFAULT true,
    "notifyLeak" BOOLEAN NOT NULL DEFAULT true,
    "notifyPressConf" BOOLEAN NOT NULL DEFAULT true,
    "notifyCaptaincy" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "user_preferences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."telegram_links" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "chatId" BIGINT NOT NULL,
    "username" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "linkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "telegram_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."teams" (
    "id" INTEGER NOT NULL,
    "code" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "nameAr" TEXT,
    "shortName" TEXT NOT NULL,
    "shortNameAr" TEXT,
    "badgeUrl" TEXT,
    "strength" INTEGER NOT NULL,
    "strengthAttackHome" INTEGER NOT NULL,
    "strengthAttackAway" INTEGER NOT NULL,
    "strengthDefHome" INTEGER NOT NULL,
    "strengthDefAway" INTEGER NOT NULL,
    "raw" JSONB,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "teams_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."positions" (
    "id" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "nameAr" TEXT NOT NULL,
    "shortName" TEXT NOT NULL,

    CONSTRAINT "positions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."players" (
    "id" INTEGER NOT NULL,
    "code" INTEGER NOT NULL,
    "firstName" TEXT NOT NULL,
    "secondName" TEXT NOT NULL,
    "webName" TEXT NOT NULL,
    "webNameAr" TEXT,
    "fullNameAr" TEXT,
    "teamId" INTEGER NOT NULL,
    "positionId" INTEGER NOT NULL,
    "nowCost" INTEGER NOT NULL,
    "costChangeStart" INTEGER NOT NULL DEFAULT 0,
    "costChangeEvent" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL,
    "chanceOfPlaying" INTEGER,
    "news" TEXT,
    "newsAr" TEXT,
    "totalPoints" INTEGER NOT NULL DEFAULT 0,
    "eventPoints" INTEGER NOT NULL DEFAULT 0,
    "minutes" INTEGER NOT NULL DEFAULT 0,
    "goalsScored" INTEGER NOT NULL DEFAULT 0,
    "assists" INTEGER NOT NULL DEFAULT 0,
    "cleanSheets" INTEGER NOT NULL DEFAULT 0,
    "goalsConceded" INTEGER NOT NULL DEFAULT 0,
    "bonus" INTEGER NOT NULL DEFAULT 0,
    "bps" INTEGER NOT NULL DEFAULT 0,
    "yellowCards" INTEGER NOT NULL DEFAULT 0,
    "redCards" INTEGER NOT NULL DEFAULT 0,
    "saves" INTEGER NOT NULL DEFAULT 0,
    "form" DECIMAL(5,2),
    "pointsPerGame" DECIMAL(5,2),
    "selectedByPercent" DECIMAL(5,2),
    "ictIndex" DECIMAL(5,2),
    "expectedGoals" DECIMAL(6,2),
    "expectedAssists" DECIMAL(6,2),
    "expectedGoalInvolvements" DECIMAL(6,2),
    "adminNoteEn" TEXT,
    "adminNoteAr" TEXT,
    "adminNoteUpdatedAt" TIMESTAMP(3),
    "raw" JSONB,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "players_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."gameweeks" (
    "id" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "deadlineTime" TIMESTAMP(3) NOT NULL,
    "finished" BOOLEAN NOT NULL DEFAULT false,
    "dataChecked" BOOLEAN NOT NULL DEFAULT false,
    "isCurrent" BOOLEAN NOT NULL DEFAULT false,
    "isNext" BOOLEAN NOT NULL DEFAULT false,
    "averageScore" INTEGER,
    "highestScore" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "gameweeks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."fixtures" (
    "id" INTEGER NOT NULL,
    "gameweekId" INTEGER,
    "homeTeamId" INTEGER NOT NULL,
    "awayTeamId" INTEGER NOT NULL,
    "kickoffTime" TIMESTAMP(3),
    "teamHDifficulty" INTEGER,
    "teamADifficulty" INTEGER,
    "homeScore" INTEGER,
    "awayScore" INTEGER,
    "finished" BOOLEAN NOT NULL DEFAULT false,
    "started" BOOLEAN,
    "stats" JSONB,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fixtures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."player_gameweek_stats" (
    "id" TEXT NOT NULL,
    "playerId" INTEGER NOT NULL,
    "gameweekId" INTEGER NOT NULL,
    "fixtureId" INTEGER NOT NULL,
    "minutes" INTEGER NOT NULL DEFAULT 0,
    "points" INTEGER NOT NULL DEFAULT 0,
    "bps" INTEGER NOT NULL DEFAULT 0,
    "bonus" INTEGER NOT NULL DEFAULT 0,
    "goals" INTEGER NOT NULL DEFAULT 0,
    "assists" INTEGER NOT NULL DEFAULT 0,
    "cleanSheet" BOOLEAN NOT NULL DEFAULT false,
    "goalsConceded" INTEGER NOT NULL DEFAULT 0,
    "defcon" INTEGER,
    "expectedGoals" DECIMAL(6,2),
    "expectedAssists" DECIMAL(6,2),
    "value" INTEGER NOT NULL,
    "selected" INTEGER,

    CONSTRAINT "player_gameweek_stats_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."raw_fpl_snapshots" (
    "id" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "raw_fpl_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."categories" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "nameEn" TEXT NOT NULL,
    "nameAr" TEXT,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."tags" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "nameEn" TEXT NOT NULL,
    "nameAr" TEXT,

    CONSTRAINT "tags_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."articles" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "status" "public"."ContentStatus" NOT NULL DEFAULT 'DRAFT',
    "categoryId" TEXT,
    "authorId" TEXT,
    "titleEn" TEXT NOT NULL,
    "titleAr" TEXT,
    "excerptEn" TEXT,
    "excerptAr" TEXT,
    "bodyEn" TEXT,
    "bodyAr" TEXT,
    "coverImageUrl" TEXT,
    "coverAltEn" TEXT,
    "coverAltAr" TEXT,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "articles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."article_tags" (
    "articleId" TEXT NOT NULL,
    "tagId" TEXT NOT NULL,

    CONSTRAINT "article_tags_pkey" PRIMARY KEY ("articleId","tagId")
);

-- CreateTable
CREATE TABLE "public"."leaks" (
    "id" TEXT NOT NULL,
    "status" "public"."ContentStatus" NOT NULL DEFAULT 'DRAFT',
    "authorId" TEXT,
    "headlineEn" TEXT NOT NULL,
    "headlineAr" TEXT,
    "bodyEn" TEXT,
    "bodyAr" TEXT,
    "credibility" "public"."LeakCredibility" NOT NULL DEFAULT 'RUMOUR',
    "confidence" INTEGER,
    "expectedReturnGw" INTEGER,
    "sourceNote" TEXT,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "leaks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."leak_players" (
    "leakId" TEXT NOT NULL,
    "playerId" INTEGER NOT NULL,

    CONSTRAINT "leak_players_pkey" PRIMARY KEY ("leakId","playerId")
);

-- CreateTable
CREATE TABLE "public"."press_conferences" (
    "id" TEXT NOT NULL,
    "gameweekId" INTEGER NOT NULL,
    "teamId" INTEGER NOT NULL,
    "status" "public"."ContentStatus" NOT NULL DEFAULT 'DRAFT',
    "managerName" TEXT,
    "quotesEn" TEXT,
    "quotesAr" TEXT,
    "takeawaysEn" TEXT,
    "takeawaysAr" TEXT,
    "publishedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "press_conferences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."predicted_lineups" (
    "id" TEXT NOT NULL,
    "gameweekId" INTEGER NOT NULL,
    "teamId" INTEGER NOT NULL,
    "formation" TEXT NOT NULL,
    "status" "public"."ContentStatus" NOT NULL DEFAULT 'DRAFT',
    "confidence" INTEGER,
    "notesEn" TEXT,
    "notesAr" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "predicted_lineups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."predicted_lineup_players" (
    "id" TEXT NOT NULL,
    "lineupId" TEXT NOT NULL,
    "playerId" INTEGER NOT NULL,
    "slot" INTEGER NOT NULL,
    "isStarting" BOOLEAN NOT NULL DEFAULT true,
    "x" DECIMAL(4,3),
    "y" DECIMAL(4,3),

    CONSTRAINT "predicted_lineup_players_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."teams_of_the_week" (
    "id" TEXT NOT NULL,
    "gameweekId" INTEGER NOT NULL,
    "formation" TEXT NOT NULL,
    "rationaleEn" TEXT,
    "rationaleAr" TEXT,
    "publishedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "teams_of_the_week_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."team_of_the_week_players" (
    "id" TEXT NOT NULL,
    "totwId" TEXT NOT NULL,
    "playerId" INTEGER NOT NULL,
    "slot" INTEGER NOT NULL,
    "isCaptain" BOOLEAN NOT NULL DEFAULT false,
    "isVice" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "team_of_the_week_players_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."top_transfers" (
    "id" TEXT NOT NULL,
    "gameweekId" INTEGER NOT NULL,
    "playerId" INTEGER NOT NULL,
    "direction" "public"."TransferDirection" NOT NULL,
    "count" INTEGER NOT NULL,
    "rank" INTEGER,

    CONSTRAINT "top_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."popular_transfers" (
    "id" TEXT NOT NULL,
    "gameweekId" INTEGER NOT NULL,
    "sellPlayerId" INTEGER NOT NULL,
    "buyPlayerId" INTEGER NOT NULL,
    "noteEn" TEXT,
    "noteAr" TEXT,
    "rank" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "popular_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."experts" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameAr" TEXT,
    "photoUrl" TEXT,
    "bioEn" TEXT,
    "bioAr" TEXT,
    "twitterHandle" TEXT,
    "fplManagerId" INTEGER NOT NULL,
    "tier" "public"."ExpertTier" NOT NULL DEFAULT 'PRO',
    "status" "public"."ExpertStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "experts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."expert_entries" (
    "id" TEXT NOT NULL,
    "expertId" TEXT NOT NULL,
    "gameweekId" INTEGER NOT NULL,
    "authorId" TEXT,
    "status" "public"."ContentStatus" NOT NULL DEFAULT 'DRAFT',
    "slug" TEXT,
    "formation" TEXT NOT NULL,
    "chip" "public"."Chip",
    "gwPoints" INTEGER,
    "captainPoints" INTEGER,
    "liveRank" INTEGER,
    "overallRank" INTEGER,
    "lastGwRank" INTEGER,
    "rankChange" INTEGER,
    "bank" INTEGER,
    "teamValue" INTEGER,
    "clonedFromGw" INTEGER,
    "titleEn" TEXT,
    "titleAr" TEXT,
    "bodyEn" TEXT,
    "bodyAr" TEXT,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "expert_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."expert_entry_players" (
    "id" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "playerId" INTEGER NOT NULL,
    "isStarting" BOOLEAN NOT NULL DEFAULT true,
    "benchOrder" INTEGER,
    "isCaptain" BOOLEAN NOT NULL DEFAULT false,
    "isVice" BOOLEAN NOT NULL DEFAULT false,
    "slot" INTEGER,
    "points" INTEGER,

    CONSTRAINT "expert_entry_players_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."expert_transfers" (
    "id" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "sellPlayerId" INTEGER NOT NULL,
    "buyPlayerId" INTEGER NOT NULL,
    "noteEn" TEXT,
    "noteAr" TEXT,

    CONSTRAINT "expert_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."expert_follows" (
    "userId" TEXT NOT NULL,
    "expertId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expert_follows_pkey" PRIMARY KEY ("userId","expertId")
);

-- CreateTable
CREATE TABLE "public"."influencers" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameAr" TEXT,
    "photoUrl" TEXT,
    "fplManagerId" INTEGER NOT NULL,
    "status" "public"."InfluencerStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "influencers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."influencer_entries" (
    "id" TEXT NOT NULL,
    "influencerId" TEXT NOT NULL,
    "gameweekId" INTEGER NOT NULL,
    "gwPoints" INTEGER,
    "overallRank" INTEGER,
    "commentEn" TEXT,
    "commentAr" TEXT,
    "publishedAt" TIMESTAMP(3),

    CONSTRAINT "influencer_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."influencer_entry_players" (
    "id" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "playerId" INTEGER NOT NULL,
    "isStarting" BOOLEAN NOT NULL DEFAULT true,
    "benchOrder" INTEGER,
    "isCaptain" BOOLEAN NOT NULL DEFAULT false,
    "isVice" BOOLEAN NOT NULL DEFAULT false,
    "slot" INTEGER,
    "points" INTEGER,

    CONSTRAINT "influencer_entry_players_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."captaincy_candidates" (
    "id" TEXT NOT NULL,
    "gameweekId" INTEGER NOT NULL,
    "playerId" INTEGER NOT NULL,
    "noteEn" TEXT,
    "noteAr" TEXT,
    "featured" BOOLEAN NOT NULL DEFAULT false,
    "rank" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "captaincy_candidates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."captaincy_votes" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "gameweekId" INTEGER NOT NULL,
    "candidateId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "captaincy_votes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."saved_squads" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "formation" TEXT NOT NULL,
    "squad" JSONB NOT NULL,
    "playerIds" INTEGER[],
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "saved_squads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."player_xpts" (
    "id" TEXT NOT NULL,
    "playerId" INTEGER NOT NULL,
    "gameweekId" INTEGER NOT NULL,
    "xpts" DECIMAL(6,2) NOT NULL,
    "formComp" DECIMAL(6,3),
    "minutesComp" DECIMAL(6,3),
    "fdrComp" DECIMAL(6,3),
    "xgXaComp" DECIMAL(6,3),
    "strengthComp" DECIMAL(6,3),
    "computedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "player_xpts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."media" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "altEn" TEXT,
    "altAr" TEXT,
    "uploadedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "media_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."site_settings" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "site_settings_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "public"."feature_flags" (
    "key" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "description" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "feature_flags_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "public"."notification_logs" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" "public"."NotifyType" NOT NULL,
    "payload" JSONB,
    "sentAt" TIMESTAMP(3),
    "status" "public"."NotifyStatus" NOT NULL,
    "error" TEXT,

    CONSTRAINT "notification_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "public"."users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "verification_tokens_token_key" ON "public"."verification_tokens"("token");

-- CreateIndex
CREATE UNIQUE INDEX "user_preferences_userId_key" ON "public"."user_preferences"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "telegram_links_userId_key" ON "public"."telegram_links"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "telegram_links_chatId_key" ON "public"."telegram_links"("chatId");

-- CreateIndex
CREATE UNIQUE INDEX "teams_code_key" ON "public"."teams"("code");

-- CreateIndex
CREATE UNIQUE INDEX "players_code_key" ON "public"."players"("code");

-- CreateIndex
CREATE INDEX "players_teamId_idx" ON "public"."players"("teamId");

-- CreateIndex
CREATE INDEX "players_positionId_idx" ON "public"."players"("positionId");

-- CreateIndex
CREATE INDEX "players_nowCost_idx" ON "public"."players"("nowCost");

-- CreateIndex
CREATE INDEX "players_status_idx" ON "public"."players"("status");

-- CreateIndex
CREATE INDEX "fixtures_gameweekId_idx" ON "public"."fixtures"("gameweekId");

-- CreateIndex
CREATE INDEX "fixtures_kickoffTime_idx" ON "public"."fixtures"("kickoffTime");

-- CreateIndex
CREATE INDEX "player_gameweek_stats_gameweekId_idx" ON "public"."player_gameweek_stats"("gameweekId");

-- CreateIndex
CREATE UNIQUE INDEX "player_gameweek_stats_playerId_fixtureId_key" ON "public"."player_gameweek_stats"("playerId", "fixtureId");

-- CreateIndex
CREATE INDEX "raw_fpl_snapshots_endpoint_fetchedAt_idx" ON "public"."raw_fpl_snapshots"("endpoint", "fetchedAt");

-- CreateIndex
CREATE UNIQUE INDEX "categories_slug_key" ON "public"."categories"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "tags_slug_key" ON "public"."tags"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "articles_slug_key" ON "public"."articles"("slug");

-- CreateIndex
CREATE INDEX "articles_status_publishedAt_idx" ON "public"."articles"("status", "publishedAt");

-- CreateIndex
CREATE INDEX "leaks_status_publishedAt_idx" ON "public"."leaks"("status", "publishedAt");

-- CreateIndex
CREATE UNIQUE INDEX "press_conferences_teamId_gameweekId_key" ON "public"."press_conferences"("teamId", "gameweekId");

-- CreateIndex
CREATE UNIQUE INDEX "predicted_lineups_teamId_gameweekId_key" ON "public"."predicted_lineups"("teamId", "gameweekId");

-- CreateIndex
CREATE UNIQUE INDEX "predicted_lineup_players_lineupId_playerId_key" ON "public"."predicted_lineup_players"("lineupId", "playerId");

-- CreateIndex
CREATE UNIQUE INDEX "teams_of_the_week_gameweekId_key" ON "public"."teams_of_the_week"("gameweekId");

-- CreateIndex
CREATE UNIQUE INDEX "team_of_the_week_players_totwId_playerId_key" ON "public"."team_of_the_week_players"("totwId", "playerId");

-- CreateIndex
CREATE INDEX "top_transfers_gameweekId_rank_idx" ON "public"."top_transfers"("gameweekId", "rank");

-- CreateIndex
CREATE UNIQUE INDEX "top_transfers_gameweekId_playerId_direction_key" ON "public"."top_transfers"("gameweekId", "playerId", "direction");

-- CreateIndex
CREATE INDEX "popular_transfers_gameweekId_rank_idx" ON "public"."popular_transfers"("gameweekId", "rank");

-- CreateIndex
CREATE UNIQUE INDEX "experts_slug_key" ON "public"."experts"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "experts_fplManagerId_key" ON "public"."experts"("fplManagerId");

-- CreateIndex
CREATE UNIQUE INDEX "expert_entries_slug_key" ON "public"."expert_entries"("slug");

-- CreateIndex
CREATE INDEX "expert_entries_status_publishedAt_idx" ON "public"."expert_entries"("status", "publishedAt");

-- CreateIndex
CREATE UNIQUE INDEX "expert_entries_expertId_gameweekId_key" ON "public"."expert_entries"("expertId", "gameweekId");

-- CreateIndex
CREATE UNIQUE INDEX "expert_entry_players_entryId_playerId_key" ON "public"."expert_entry_players"("entryId", "playerId");

-- CreateIndex
CREATE UNIQUE INDEX "influencers_slug_key" ON "public"."influencers"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "influencers_fplManagerId_key" ON "public"."influencers"("fplManagerId");

-- CreateIndex
CREATE UNIQUE INDEX "influencer_entries_influencerId_gameweekId_key" ON "public"."influencer_entries"("influencerId", "gameweekId");

-- CreateIndex
CREATE UNIQUE INDEX "influencer_entry_players_entryId_playerId_key" ON "public"."influencer_entry_players"("entryId", "playerId");

-- CreateIndex
CREATE UNIQUE INDEX "captaincy_candidates_gameweekId_playerId_key" ON "public"."captaincy_candidates"("gameweekId", "playerId");

-- CreateIndex
CREATE INDEX "captaincy_votes_gameweekId_idx" ON "public"."captaincy_votes"("gameweekId");

-- CreateIndex
CREATE UNIQUE INDEX "captaincy_votes_userId_gameweekId_key" ON "public"."captaincy_votes"("userId", "gameweekId");

-- CreateIndex
CREATE INDEX "saved_squads_userId_idx" ON "public"."saved_squads"("userId");

-- CreateIndex
CREATE INDEX "saved_squads_playerIds_idx" ON "public"."saved_squads" USING GIN ("playerIds");

-- CreateIndex
CREATE UNIQUE INDEX "player_xpts_playerId_gameweekId_key" ON "public"."player_xpts"("playerId", "gameweekId");

-- CreateIndex
CREATE UNIQUE INDEX "media_key_key" ON "public"."media"("key");

-- CreateIndex
CREATE INDEX "media_createdAt_idx" ON "public"."media"("createdAt");

-- CreateIndex
CREATE INDEX "notification_logs_userId_sentAt_idx" ON "public"."notification_logs"("userId", "sentAt");

-- AddForeignKey
ALTER TABLE "public"."accounts" ADD CONSTRAINT "accounts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."sessions" ADD CONSTRAINT "sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."user_preferences" ADD CONSTRAINT "user_preferences_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."telegram_links" ADD CONSTRAINT "telegram_links_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."players" ADD CONSTRAINT "players_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "public"."teams"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."players" ADD CONSTRAINT "players_positionId_fkey" FOREIGN KEY ("positionId") REFERENCES "public"."positions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."fixtures" ADD CONSTRAINT "fixtures_gameweekId_fkey" FOREIGN KEY ("gameweekId") REFERENCES "public"."gameweeks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."fixtures" ADD CONSTRAINT "fixtures_homeTeamId_fkey" FOREIGN KEY ("homeTeamId") REFERENCES "public"."teams"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."fixtures" ADD CONSTRAINT "fixtures_awayTeamId_fkey" FOREIGN KEY ("awayTeamId") REFERENCES "public"."teams"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."player_gameweek_stats" ADD CONSTRAINT "player_gameweek_stats_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "public"."players"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."player_gameweek_stats" ADD CONSTRAINT "player_gameweek_stats_gameweekId_fkey" FOREIGN KEY ("gameweekId") REFERENCES "public"."gameweeks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."player_gameweek_stats" ADD CONSTRAINT "player_gameweek_stats_fixtureId_fkey" FOREIGN KEY ("fixtureId") REFERENCES "public"."fixtures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."articles" ADD CONSTRAINT "articles_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "public"."categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."articles" ADD CONSTRAINT "articles_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "public"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."article_tags" ADD CONSTRAINT "article_tags_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "public"."articles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."article_tags" ADD CONSTRAINT "article_tags_tagId_fkey" FOREIGN KEY ("tagId") REFERENCES "public"."tags"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."leaks" ADD CONSTRAINT "leaks_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "public"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."leak_players" ADD CONSTRAINT "leak_players_leakId_fkey" FOREIGN KEY ("leakId") REFERENCES "public"."leaks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."leak_players" ADD CONSTRAINT "leak_players_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "public"."players"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."press_conferences" ADD CONSTRAINT "press_conferences_gameweekId_fkey" FOREIGN KEY ("gameweekId") REFERENCES "public"."gameweeks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."press_conferences" ADD CONSTRAINT "press_conferences_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "public"."teams"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."predicted_lineups" ADD CONSTRAINT "predicted_lineups_gameweekId_fkey" FOREIGN KEY ("gameweekId") REFERENCES "public"."gameweeks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."predicted_lineups" ADD CONSTRAINT "predicted_lineups_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "public"."teams"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."predicted_lineup_players" ADD CONSTRAINT "predicted_lineup_players_lineupId_fkey" FOREIGN KEY ("lineupId") REFERENCES "public"."predicted_lineups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."predicted_lineup_players" ADD CONSTRAINT "predicted_lineup_players_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "public"."players"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."teams_of_the_week" ADD CONSTRAINT "teams_of_the_week_gameweekId_fkey" FOREIGN KEY ("gameweekId") REFERENCES "public"."gameweeks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."team_of_the_week_players" ADD CONSTRAINT "team_of_the_week_players_totwId_fkey" FOREIGN KEY ("totwId") REFERENCES "public"."teams_of_the_week"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."team_of_the_week_players" ADD CONSTRAINT "team_of_the_week_players_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "public"."players"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."top_transfers" ADD CONSTRAINT "top_transfers_gameweekId_fkey" FOREIGN KEY ("gameweekId") REFERENCES "public"."gameweeks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."top_transfers" ADD CONSTRAINT "top_transfers_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "public"."players"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."popular_transfers" ADD CONSTRAINT "popular_transfers_gameweekId_fkey" FOREIGN KEY ("gameweekId") REFERENCES "public"."gameweeks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."popular_transfers" ADD CONSTRAINT "popular_transfers_sellPlayerId_fkey" FOREIGN KEY ("sellPlayerId") REFERENCES "public"."players"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."popular_transfers" ADD CONSTRAINT "popular_transfers_buyPlayerId_fkey" FOREIGN KEY ("buyPlayerId") REFERENCES "public"."players"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."expert_entries" ADD CONSTRAINT "expert_entries_expertId_fkey" FOREIGN KEY ("expertId") REFERENCES "public"."experts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."expert_entries" ADD CONSTRAINT "expert_entries_gameweekId_fkey" FOREIGN KEY ("gameweekId") REFERENCES "public"."gameweeks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."expert_entries" ADD CONSTRAINT "expert_entries_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "public"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."expert_entry_players" ADD CONSTRAINT "expert_entry_players_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "public"."expert_entries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."expert_entry_players" ADD CONSTRAINT "expert_entry_players_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "public"."players"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."expert_transfers" ADD CONSTRAINT "expert_transfers_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "public"."expert_entries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."expert_transfers" ADD CONSTRAINT "expert_transfers_sellPlayerId_fkey" FOREIGN KEY ("sellPlayerId") REFERENCES "public"."players"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."expert_transfers" ADD CONSTRAINT "expert_transfers_buyPlayerId_fkey" FOREIGN KEY ("buyPlayerId") REFERENCES "public"."players"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."expert_follows" ADD CONSTRAINT "expert_follows_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."expert_follows" ADD CONSTRAINT "expert_follows_expertId_fkey" FOREIGN KEY ("expertId") REFERENCES "public"."experts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."influencer_entries" ADD CONSTRAINT "influencer_entries_influencerId_fkey" FOREIGN KEY ("influencerId") REFERENCES "public"."influencers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."influencer_entries" ADD CONSTRAINT "influencer_entries_gameweekId_fkey" FOREIGN KEY ("gameweekId") REFERENCES "public"."gameweeks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."influencer_entry_players" ADD CONSTRAINT "influencer_entry_players_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "public"."influencer_entries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."influencer_entry_players" ADD CONSTRAINT "influencer_entry_players_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "public"."players"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."captaincy_candidates" ADD CONSTRAINT "captaincy_candidates_gameweekId_fkey" FOREIGN KEY ("gameweekId") REFERENCES "public"."gameweeks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."captaincy_candidates" ADD CONSTRAINT "captaincy_candidates_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "public"."players"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."captaincy_votes" ADD CONSTRAINT "captaincy_votes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."captaincy_votes" ADD CONSTRAINT "captaincy_votes_gameweekId_fkey" FOREIGN KEY ("gameweekId") REFERENCES "public"."gameweeks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."captaincy_votes" ADD CONSTRAINT "captaincy_votes_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "public"."captaincy_candidates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."saved_squads" ADD CONSTRAINT "saved_squads_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."player_xpts" ADD CONSTRAINT "player_xpts_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "public"."players"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."player_xpts" ADD CONSTRAINT "player_xpts_gameweekId_fkey" FOREIGN KEY ("gameweekId") REFERENCES "public"."gameweeks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."media" ADD CONSTRAINT "media_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "public"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."notification_logs" ADD CONSTRAINT "notification_logs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
