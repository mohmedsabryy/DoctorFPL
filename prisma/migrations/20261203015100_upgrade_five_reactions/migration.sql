-- Upgrade ReactionType enum to 5 global reactions (LIKE, LOVE, FIRE, WOW, SAD)
DELETE FROM "content_reactions" WHERE "type"::text NOT IN ('LIKE', 'FIRE');
ALTER TYPE "ReactionType" RENAME TO "ReactionType_old";
CREATE TYPE "ReactionType" AS ENUM ('LIKE', 'LOVE', 'FIRE', 'WOW', 'SAD');
ALTER TABLE "content_reactions" ALTER COLUMN "type" TYPE "ReactionType" USING ("type"::text::"ReactionType");
DROP TYPE "ReactionType_old";
