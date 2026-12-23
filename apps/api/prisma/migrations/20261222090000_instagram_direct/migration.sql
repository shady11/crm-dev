-- Leads from Instagram Direct: connected accounts, their conversations and
-- messages. A lead from Direct may not have a phone number yet.
-- CreateEnum
CREATE TYPE "InstagramMessageDirection" AS ENUM ('IN', 'OUT');

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'INSTAGRAM_MESSAGE';

-- AlterEnum
ALTER TYPE "NotificationEntityType" ADD VALUE 'INSTAGRAM_CONVERSATION';

-- AlterTable
ALTER TABLE "Lead" ADD COLUMN     "instagramConversationId" TEXT,
ALTER COLUMN "phone" DROP NOT NULL;

-- CreateTable
CREATE TABLE "InstagramAccount" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "igUserId" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "accessToken" TEXT,
    "tokenRefreshedAt" TIMESTAMP(3),
    "tokenExpiresAt" TIMESTAMP(3),
    "branchId" TEXT,
    "managerId" TEXT,
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "disconnectedAt" TIMESTAMP(3),
    "lastSyncedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InstagramAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InstagramConversation" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "igConversationId" TEXT NOT NULL,
    "participantId" TEXT NOT NULL,
    "username" TEXT,
    "lastMessageAt" TIMESTAMP(3),
    "lastInboundAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InstagramConversation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InstagramMessage" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "igMessageId" TEXT NOT NULL,
    "direction" "InstagramMessageDirection" NOT NULL,
    "text" TEXT,
    "sentAt" TIMESTAMP(3) NOT NULL,
    "sentById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InstagramMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "InstagramAccount_companyId_igUserId_key" ON "InstagramAccount"("companyId", "igUserId");

-- CreateIndex
CREATE UNIQUE INDEX "InstagramAccount_igUserId_connected_key" ON "InstagramAccount"("igUserId") WHERE ("disconnectedAt" IS NULL);

-- CreateIndex
CREATE INDEX "InstagramConversation_companyId_lastMessageAt_idx" ON "InstagramConversation"("companyId", "lastMessageAt");

-- CreateIndex
CREATE UNIQUE INDEX "InstagramConversation_accountId_igConversationId_key" ON "InstagramConversation"("accountId", "igConversationId");

-- CreateIndex
CREATE INDEX "InstagramMessage_conversationId_sentAt_idx" ON "InstagramMessage"("conversationId", "sentAt");

-- CreateIndex
CREATE UNIQUE INDEX "InstagramMessage_conversationId_igMessageId_key" ON "InstagramMessage"("conversationId", "igMessageId");

-- CreateIndex
CREATE INDEX "Lead_instagramConversationId_idx" ON "Lead"("instagramConversationId");

-- AddForeignKey
ALTER TABLE "InstagramAccount" ADD CONSTRAINT "InstagramAccount_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InstagramAccount" ADD CONSTRAINT "InstagramAccount_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InstagramAccount" ADD CONSTRAINT "InstagramAccount_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InstagramConversation" ADD CONSTRAINT "InstagramConversation_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InstagramConversation" ADD CONSTRAINT "InstagramConversation_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "InstagramAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InstagramMessage" ADD CONSTRAINT "InstagramMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "InstagramConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InstagramMessage" ADD CONSTRAINT "InstagramMessage_sentById_fkey" FOREIGN KEY ("sentById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_instagramConversationId_fkey" FOREIGN KEY ("instagramConversationId") REFERENCES "InstagramConversation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

