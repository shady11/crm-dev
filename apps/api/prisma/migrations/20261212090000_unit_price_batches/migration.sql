-- Bulk repricing: a price change can carry a reason and the id of the
-- repricing it was part of.

-- AlterTable
ALTER TABLE "UnitPriceRequest" ADD COLUMN     "batchId" TEXT,
ADD COLUMN     "note" TEXT;

-- CreateIndex
CREATE INDEX "UnitPriceRequest_batchId_idx" ON "UnitPriceRequest"("batchId");
