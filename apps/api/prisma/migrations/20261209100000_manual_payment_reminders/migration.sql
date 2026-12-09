-- Payment reminders without WhatsApp/SMS gateways: a reminder no channel
-- can send goes to the deal's manager as a task, to send from their own
-- WhatsApp or phone (see OutboundMessageService).

-- AlterEnum
ALTER TYPE "OutboundChannel" ADD VALUE 'PHONE_CALL';
ALTER TYPE "OutboundChannel" ADD VALUE 'OTHER';

-- AlterEnum
ALTER TYPE "OutboundMessageStatus" ADD VALUE 'AWAITING_MANAGER';
ALTER TYPE "OutboundMessageStatus" ADD VALUE 'SKIPPED';

-- AlterTable
ALTER TABLE "OutboundMessage" ADD COLUMN     "sentById" TEXT,
ADD COLUMN     "taskId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "OutboundMessage_taskId_key" ON "OutboundMessage"("taskId");

-- AddForeignKey
ALTER TABLE "OutboundMessage" ADD CONSTRAINT "OutboundMessage_sentById_fkey" FOREIGN KEY ("sentById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutboundMessage" ADD CONSTRAINT "OutboundMessage_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Reminders "sent" before this only reached the server log: SMS had no
-- gateway, and WhatsApp none until configured. A real send always has the
-- gateway's message id, so the rows without one were never delivered.
UPDATE "OutboundMessage"
SET "status" = 'FAILED', "failureReason" = 'Never delivered: no gateway was configured for this channel'
WHERE "status" = 'SENT' AND "providerMessageId" IS NULL AND "channel" IN ('SMS', 'WHATSAPP');

-- The plans promised what isn't there yet.
UPDATE "Plan" SET "highlights" = array_replace("highlights", 'WhatsApp and SMS payment reminders', 'Payment reminders: automatic email and one-click WhatsApp');
UPDATE "Plan" SET "highlights" = array_remove(array_remove("highlights", '500 message credits a month'), '2,000 message credits a month');
