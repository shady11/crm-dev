-- Notifications for the platform operator: plan requests, plan limits, paid periods ending.
-- AlterEnum


ALTER TYPE "NotificationEntityType" ADD VALUE 'COMPANY';
ALTER TYPE "NotificationEntityType" ADD VALUE 'PLAN_REQUEST';

-- AlterEnum


ALTER TYPE "NotificationType" ADD VALUE 'PLAN_REQUESTED';
ALTER TYPE "NotificationType" ADD VALUE 'PLAN_REQUEST_RESOLVED';
ALTER TYPE "NotificationType" ADD VALUE 'PLAN_LIMIT_REACHED';
ALTER TYPE "NotificationType" ADD VALUE 'SUBSCRIPTION_ENDING';
ALTER TYPE "NotificationType" ADD VALUE 'SUBSCRIPTION_EXPIRED';

