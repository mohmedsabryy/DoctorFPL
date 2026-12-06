-- Add QUICK_POST content kind, HAHA reaction type, and explicit showFullInFeed toggle on articles
ALTER TYPE "ContentKind" ADD VALUE IF NOT EXISTS 'QUICK_POST';
ALTER TYPE "ReactionType" ADD VALUE IF NOT EXISTS 'HAHA';
ALTER TABLE "articles" ADD COLUMN IF NOT EXISTS "showFullInFeed" BOOLEAN NOT NULL DEFAULT false;
