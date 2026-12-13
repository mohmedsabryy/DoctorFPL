-- AlterTable: press_conferences (rich bilingual body, optional cover image, author & Telegram tracking)
ALTER TABLE "public"."press_conferences"
  ADD COLUMN IF NOT EXISTS "authorId" TEXT,
  ADD COLUMN IF NOT EXISTS "bodyEn" TEXT,
  ADD COLUMN IF NOT EXISTS "bodyAr" TEXT,
  ADD COLUMN IF NOT EXISTS "coverImageUrl" TEXT,
  ADD COLUMN IF NOT EXISTS "telegramNotifiedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable: content_reactions (support reactions on press conferences)
ALTER TABLE "public"."content_reactions"
  ADD COLUMN IF NOT EXISTS "pressConferenceId" TEXT;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "press_conferences_gameweekId_status_publishedAt_idx"
  ON "public"."press_conferences"("gameweekId", "status", "publishedAt");

CREATE INDEX IF NOT EXISTS "content_reactions_pressConferenceId_type_idx"
  ON "public"."content_reactions"("pressConferenceId", "type");

CREATE UNIQUE INDEX IF NOT EXISTS "content_reactions_pressConferenceId_visitorKey_key"
  ON "public"."content_reactions"("pressConferenceId", "visitorKey");

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'press_conferences_authorId_fkey'
  ) THEN
    ALTER TABLE "public"."press_conferences"
      ADD CONSTRAINT "press_conferences_authorId_fkey"
      FOREIGN KEY ("authorId") REFERENCES "public"."users"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'content_reactions_pressConferenceId_fkey'
  ) THEN
    ALTER TABLE "public"."content_reactions"
      ADD CONSTRAINT "content_reactions_pressConferenceId_fkey"
      FOREIGN KEY ("pressConferenceId") REFERENCES "public"."press_conferences"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
