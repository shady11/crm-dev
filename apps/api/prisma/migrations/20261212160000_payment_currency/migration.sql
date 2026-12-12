-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "exchangeRate" DECIMAL(18,8),
ADD COLUMN     "receivedAmount" DECIMAL(16,2),
ADD COLUMN     "receivedCurrency" TEXT;
