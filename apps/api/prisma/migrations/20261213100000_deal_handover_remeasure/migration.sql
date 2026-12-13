
-- AlterTable
ALTER TABLE "Deal" ADD COLUMN     "handedOverAt" TIMESTAMP(3),
ADD COLUMN     "handedOverById" TEXT,
ADD COLUMN     "handoverNote" TEXT;

-- CreateTable
CREATE TABLE "DealRemeasure" (
    "id" TEXT NOT NULL,
    "dealId" TEXT NOT NULL,
    "contractArea" DECIMAL(10,2) NOT NULL,
    "actualArea" DECIMAL(10,2) NOT NULL,
    "pricePerSqm" DECIMAL(14,2) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "measuredAt" TIMESTAMP(3) NOT NULL,
    "note" TEXT,
    "recordedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DealRemeasure_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DealRemeasure_dealId_key" ON "DealRemeasure"("dealId");

-- AddForeignKey
ALTER TABLE "DealRemeasure" ADD CONSTRAINT "DealRemeasure_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "Deal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DealRemeasure" ADD CONSTRAINT "DealRemeasure_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Deal" ADD CONSTRAINT "Deal_handedOverById_fkey" FOREIGN KEY ("handedOverById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

