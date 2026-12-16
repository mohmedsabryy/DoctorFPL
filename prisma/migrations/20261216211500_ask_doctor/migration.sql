-- CreateEnum: AskMessageRole
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE t.typname = 'AskMessageRole' AND n.nspname = 'public'
  ) THEN
    CREATE TYPE "public"."AskMessageRole" AS ENUM ('USER', 'ASSISTANT');
  END IF;
END
$$;

-- CreateTable: ask_threads
CREATE TABLE IF NOT EXISTS "public"."ask_threads" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "locale" "public"."Locale" NOT NULL DEFAULT 'AR',
  "fplManagerId" INTEGER,
  "lastActiveAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "ask_threads_pkey" PRIMARY KEY ("id")
);

-- CreateTable: ask_messages
CREATE TABLE IF NOT EXISTS "public"."ask_messages" (
  "id" TEXT NOT NULL,
  "threadId" TEXT NOT NULL,
  "role" "public"."AskMessageRole" NOT NULL,
  "content" TEXT NOT NULL,
  "blocksJson" JSONB,
  "followUpsJson" JSONB,
  "toolsUsed" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "locale" "public"."Locale" NOT NULL DEFAULT 'AR',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "ask_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable: ask_feedbacks
CREATE TABLE IF NOT EXISTS "public"."ask_feedbacks" (
  "id" TEXT NOT NULL,
  "messageId" TEXT NOT NULL,
  "userId" TEXT,
  "helpful" BOOLEAN NOT NULL,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "ask_feedbacks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ask_threads_userId_lastActiveAt_idx" ON "public"."ask_threads"("userId", "lastActiveAt");
CREATE INDEX IF NOT EXISTS "ask_threads_lastActiveAt_idx" ON "public"."ask_threads"("lastActiveAt");
CREATE INDEX IF NOT EXISTS "ask_messages_threadId_createdAt_idx" ON "public"."ask_messages"("threadId", "createdAt");
CREATE UNIQUE INDEX IF NOT EXISTS "ask_feedbacks_messageId_userId_key" ON "public"."ask_feedbacks"("messageId", "userId");
CREATE INDEX IF NOT EXISTS "ask_feedbacks_messageId_idx" ON "public"."ask_feedbacks"("messageId");
CREATE INDEX IF NOT EXISTS "ask_feedbacks_createdAt_idx" ON "public"."ask_feedbacks"("createdAt");

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ask_threads_userId_fkey'
  ) THEN
    ALTER TABLE "public"."ask_threads"
      ADD CONSTRAINT "ask_threads_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ask_messages_threadId_fkey'
  ) THEN
    ALTER TABLE "public"."ask_messages"
      ADD CONSTRAINT "ask_messages_threadId_fkey"
      FOREIGN KEY ("threadId") REFERENCES "public"."ask_threads"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ask_feedbacks_messageId_fkey'
  ) THEN
    ALTER TABLE "public"."ask_feedbacks"
      ADD CONSTRAINT "ask_feedbacks_messageId_fkey"
      FOREIGN KEY ("messageId") REFERENCES "public"."ask_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ask_feedbacks_userId_fkey'
  ) THEN
    ALTER TABLE "public"."ask_feedbacks"
      ADD CONSTRAINT "ask_feedbacks_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END
$$;
