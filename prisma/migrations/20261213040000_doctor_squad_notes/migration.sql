-- AlterEnum
ALTER TYPE "NotifyType" ADD VALUE IF NOT EXISTS 'DOCTOR_NOTE';

-- AlterTable
ALTER TABLE "user_preferences"
  ADD COLUMN IF NOT EXISTS "notifyDoctorNotes" BOOLEAN NOT NULL DEFAULT true;
