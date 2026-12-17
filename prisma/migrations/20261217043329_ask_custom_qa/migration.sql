-- CreateEnum
CREATE TYPE "public"."AskFaqCategory" AS ENUM ('MY_TEAM', 'MARKET', 'FIXTURES_CLUBS', 'INTEL', 'EXCLUSIVE', 'SITE_GUIDE');

-- CreateTable
CREATE TABLE "public"."ask_custom_faqs" (
    "id" TEXT NOT NULL,
    "category" "public"."AskFaqCategory" NOT NULL DEFAULT 'SITE_GUIDE',
    "questionAr" TEXT NOT NULL,
    "questionEn" TEXT NOT NULL,
    "answerAr" TEXT NOT NULL,
    "answerEn" TEXT NOT NULL,
    "ctaLabelAr" TEXT,
    "ctaLabelEn" TEXT,
    "ctaHref" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ask_custom_faqs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ask_custom_faqs_active_category_sortOrder_idx" ON "public"."ask_custom_faqs"("active", "category", "sortOrder");
