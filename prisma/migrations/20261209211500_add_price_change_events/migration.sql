-- CreateTable
CREATE TABLE "price_change_events" (
    "id" TEXT NOT NULL,
    "playerId" INTEGER NOT NULL,
    "gameweekId" INTEGER,
    "changeDate" TEXT NOT NULL,
    "oldCost" INTEGER NOT NULL,
    "newCost" INTEGER NOT NULL,
    "delta" INTEGER NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "price_change_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "price_change_events_changeDate_idx" ON "price_change_events"("changeDate");

-- CreateIndex
CREATE INDEX "price_change_events_gameweekId_changeDate_idx" ON "price_change_events"("gameweekId", "changeDate");

-- CreateIndex
CREATE UNIQUE INDEX "price_change_events_playerId_changeDate_key" ON "price_change_events"("playerId", "changeDate");

-- AddForeignKey
ALTER TABLE "price_change_events" ADD CONSTRAINT "price_change_events_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "players"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_change_events" ADD CONSTRAINT "price_change_events_gameweekId_fkey" FOREIGN KEY ("gameweekId") REFERENCES "gameweeks"("id") ON DELETE SET NULL ON UPDATE CASCADE;
