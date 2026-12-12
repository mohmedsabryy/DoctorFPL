-- AlterEnum
ALTER TYPE "NotifyType" ADD VALUE IF NOT EXISTS 'LIVE_MATCH_ALERT';

-- AlterTable
ALTER TABLE "user_preferences"
  ADD COLUMN IF NOT EXISTS "notifyLiveMatchAlerts" BOOLEAN NOT NULL DEFAULT true;
