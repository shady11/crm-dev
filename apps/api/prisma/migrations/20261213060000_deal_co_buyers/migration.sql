-- CreateTable
CREATE TABLE "DealBuyer" (
    "id" TEXT NOT NULL,
    "dealId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "sharePercent" DECIMAL(5,2),
    "order" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DealBuyer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DealBuyer_clientId_idx" ON "DealBuyer"("clientId");

-- CreateIndex
CREATE UNIQUE INDEX "DealBuyer_dealId_clientId_key" ON "DealBuyer"("dealId", "clientId");

-- AddForeignKey
ALTER TABLE "DealBuyer" ADD CONSTRAINT "DealBuyer_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "Deal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DealBuyer" ADD CONSTRAINT "DealBuyer_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

