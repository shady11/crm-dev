-- Billing plans and the plan each company is on. See prisma/models/plan.prisma.
-- CreateEnum
CREATE TYPE "BillingCycle" AS ENUM ('MONTHLY', 'YEARLY');

-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('TRIAL', 'ACTIVE', 'PAST_DUE', 'CANCELED');

-- AlterEnum


ALTER TYPE "AuditAction" ADD VALUE 'PLAN_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'PLAN_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'PLAN_DELETED';
ALTER TYPE "AuditAction" ADD VALUE 'SUBSCRIPTION_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'SUBSCRIPTION_REMOVED';

-- CreateTable
CREATE TABLE "Plan" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "priceMonthly" DECIMAL(12,2) NOT NULL,
    "priceYearly" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "maxProjects" INTEGER,
    "maxUsers" INTEGER,
    "extraProjectPrice" DECIMAL(12,2),
    "extraUserPrice" DECIMAL(12,2),
    "features" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "highlights" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Subscription" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'ACTIVE',
    "billingCycle" "BillingCycle" NOT NULL DEFAULT 'MONTHLY',
    "extraProjects" INTEGER NOT NULL DEFAULT 0,
    "extraUsers" INTEGER NOT NULL DEFAULT 0,
    "currentPeriodEnd" TIMESTAMP(3),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Subscription_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Plan_name_key" ON "Plan"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Subscription_companyId_key" ON "Subscription"("companyId");

-- CreateIndex
CREATE INDEX "Subscription_planId_idx" ON "Subscription"("planId");

-- AddForeignKey
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- The starting plans. Ordinary rows: every field is edited from the Plans
-- screen afterwards. No company is put on a plan here, so every existing
-- tenant stays unrestricted until the operator assigns one.
INSERT INTO "Plan" ("id", "name", "description", "priceMonthly", "priceYearly", "currency", "maxProjects", "maxUsers", "extraProjectPrice", "extraUserPrice", "features", "highlights", "sortOrder", "updatedAt") VALUES
(gen_random_uuid()::text, 'Start', 'Small developer, one building in sale', 155, 1548, 'USD', 1, 5, NULL, 12,
  ARRAY[]::TEXT[],
  ARRAY['Chessboard, leads, clients, deals and payments', 'Standard document templates', 'Email payment reminders', 'Chat support in business hours'], 10, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'Business', 'Growing developer with a few buildings in sale', 395, 3948, 'USD', 3, 15, 89, 10,
  ARRAY['custom_roles', 'custom_document_templates', 'multiple_branches', 'excel_export']::TEXT[],
  ARRAY['Discount approval limits per role', 'WhatsApp and SMS payment reminders', '500 message credits a month', 'Chat and phone support'], 20, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'Pro', 'Large developer with branches', 899, 8988, 'USD', 10, 40, 69, 8,
  ARRAY['custom_roles', 'custom_document_templates', 'multiple_branches', 'excel_export', 'bulk_import']::TEXT[],
  ARRAY['2,000 message credits a month', 'API access and 1C integration', 'Priority support with a named manager'], 30, CURRENT_TIMESTAMP),
(gen_random_uuid()::text, 'Enterprise', 'Holding or group of companies; price by agreement', 1500, 18000, 'USD', NULL, NULL, NULL, NULL,
  ARRAY['custom_roles', 'custom_document_templates', 'multiple_branches', 'excel_export', 'bulk_import']::TEXT[],
  ARRAY['Several legal entities in one account', 'SSO, IP allowlist and SLA', 'Dedicated manager'], 40, CURRENT_TIMESTAMP);
