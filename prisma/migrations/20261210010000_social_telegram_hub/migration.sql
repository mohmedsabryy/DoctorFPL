-- AlterEnum
ALTER TYPE "NotifyType" ADD VALUE IF NOT EXISTS 'PRICE_CHANGE';
ALTER TYPE "NotifyType" ADD VALUE IF NOT EXISTS 'PRICE_PREDICTION';
ALTER TYPE "NotifyType" ADD VALUE IF NOT EXISTS 'CUSTOM_BROADCAST';

-- AlterTable
ALTER TABLE "user_preferences"
  ADD COLUMN IF NOT EXISTS "notifyPriceChanges" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "notifyPricePredictions" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE IF NOT EXISTS "social_broadcast_logs" (
    "id" TEXT NOT NULL,
    "dedupKey" TEXT,
    "type" "NotifyType" NOT NULL,
    "target" TEXT NOT NULL,
    "locale" "Locale" NOT NULL DEFAULT 'AR',
    "title" TEXT,
    "summary" TEXT,
    "sentCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "status" "NotifyStatus" NOT NULL DEFAULT 'SENT',
    "error" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "social_broadcast_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "social_broadcast_logs_dedupKey_key" ON "social_broadcast_logs"("dedupKey");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "social_broadcast_logs_type_createdAt_idx" ON "social_broadcast_logs"("type", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "social_broadcast_logs_createdAt_idx" ON "social_broadcast_logs"("createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "notification_logs_userId_type_sentAt_idx" ON "notification_logs"("userId", "type", "sentAt");
