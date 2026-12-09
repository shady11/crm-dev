import {Prisma, SubscriptionStatus} from "@/generated/prisma/client";

const DAY = 24 * 60 * 60 * 1000;

/**
 * Puts a new company on the trial plan (the active plan with trialDays set)
 * until its trial ends. Returns null, leaving the company unrestricted, when
 * no plan offers a trial.
 *
 * Takes the transaction the company is created in, so a company never
 * exists without the trial it was meant to start on.
 */
export async function startTrial(db: Prisma.TransactionClient, companyId: string, now = new Date()) {
    const plan = await db.plan.findFirst({
        where: {isActive: true, trialDays: {not: null}},
        select: {id: true, name: true, trialDays: true},
    });
    if (!plan?.trialDays) return null;

    const endsAt = new Date(now.getTime() + plan.trialDays * DAY);
    await db.subscription.create({
        data: {
            companyId,
            planId: plan.id,
            status: SubscriptionStatus.TRIAL,
            currentPeriodEnd: endsAt,
            note: `${plan.trialDays}-day trial, started automatically`,
        },
    });

    return {plan: plan.name, endsAt};
}

type SubscriptionState = {status: SubscriptionStatus; currentPeriodEnd: Date | null} | null | undefined;

/** A trial whose end date has passed. Only the operator moving the company to a paid status, or the date on, lifts it. */
export function isTrialOver(subscription: SubscriptionState, now = new Date()): boolean {
    return (
        subscription?.status === SubscriptionStatus.TRIAL &&
        subscription.currentPeriodEnd !== null &&
        subscription.currentPeriodEnd.getTime() <= now.getTime()
    );
}

/** When a running trial ends; null when the company isn't on a running trial. */
export function trialEndsAt(subscription: SubscriptionState, now = new Date()): string | null {
    if (subscription?.status !== SubscriptionStatus.TRIAL || !subscription.currentPeriodEnd) return null;
    if (isTrialOver(subscription, now)) return null;
    return subscription.currentPeriodEnd.toISOString();
}

/**
 * What a user of a read-only company keeps of their role: looking. Every
 * permission that adds, changes or removes something goes, so the API
 * refuses it (PermissionsGuard) and the web app hides its button, from the
 * one list the web app already reads.
 */
export function readOnlyPermissions(permissions: string[]): string[] {
    return permissions.filter(
        (key) => key.endsWith(".view") || key.endsWith(".view_own") || key.startsWith("dashboard."),
    );
}
