import type {SubscriptionPayload} from "../api/plans.api";
import type {BillingCycle, CompanyPlan, Plan, Subscription, SubscriptionStatus} from "../types/plan.types";

export type SubscriptionForm = {
    planId: string;
    status: SubscriptionStatus;
    billingCycle: BillingCycle;
    extraProjects: string;
    extraUsers: string;
    currentPeriodEnd: string;
    note: string;
};

/** One billing period on from a day (YYYY-MM-DD); a month's last day stays its last day. */
export function periodEnd(cycle: BillingCycle, today: string): string {
    const [year, month, day] = today.split("-").map(Number);
    const monthIndex = month - 1 + (cycle === "YEARLY" ? 12 : 1);
    const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
    return new Date(Date.UTC(year, monthIndex, Math.min(day, lastDay))).toISOString().slice(0, 10);
}

/** Whether the company's date can't stand as a paid-until date: it was a trial's end, or has passed. */
function needsNewPeriod(subscription: Subscription | null, today: string): boolean {
    if (!subscription) return true;
    if (subscription.status !== "ACTIVE") return true;
    const end = subscription.currentPeriodEnd?.slice(0, 10);
    return end !== undefined && end <= today;
}

/**
 * What the sheet opens with. Applying a company's request (requestedPlanId)
 * means it is moving to a paid plan, so the status starts as Active with a
 * fresh period: left on an ended trial, the company would stay read-only.
 */
export function initialForm(
    subscription: Subscription | null,
    requestedPlanId: string | null,
    today: string,
): SubscriptionForm {
    const billingCycle = subscription?.billingCycle ?? "MONTHLY";
    const form: SubscriptionForm = {
        planId: requestedPlanId ?? subscription?.planId ?? "",
        status: subscription?.status ?? "ACTIVE",
        billingCycle,
        extraProjects: String(subscription?.extraProjects ?? 0),
        extraUsers: String(subscription?.extraUsers ?? 0),
        currentPeriodEnd: subscription?.currentPeriodEnd?.slice(0, 10) ?? "",
        note: subscription?.note ?? "",
    };
    return requestedPlanId ? withStatus(form, "ACTIVE", subscription, today) : form;
}

/** Changes the status; becoming Active swaps a trial's or a passed date for a fresh period. */
export function withStatus(
    form: SubscriptionForm,
    status: SubscriptionStatus,
    subscription: Subscription | null,
    today: string,
): SubscriptionForm {
    const untouched = form.currentPeriodEnd === (subscription?.currentPeriodEnd?.slice(0, 10) ?? "");
    const renew = status === "ACTIVE" && untouched && needsNewPeriod(subscription, today);
    return {...form, status, currentPeriodEnd: renew ? periodEnd(form.billingCycle, today) : form.currentPeriodEnd};
}

/** Changes the billing cycle; a suggested period follows it, a date someone picked stays. */
export function withBillingCycle(form: SubscriptionForm, billingCycle: BillingCycle, today: string): SubscriptionForm {
    const suggested = form.currentPeriodEnd === periodEnd(form.billingCycle, today);
    return {...form, billingCycle, currentPeriodEnd: suggested ? periodEnd(billingCycle, today) : form.currentPeriodEnd};
}

/** The limits the company already exceeds on the chosen plan, add-ons included. */
export function exceededLimits(plan: Plan | undefined, form: SubscriptionForm, usage: CompanyPlan["usage"]) {
    if (!plan) return [];
    const limits = [
        {resource: "projects" as const, used: usage.projects, max: plan.maxProjects, extra: form.extraProjects},
        {resource: "users" as const, used: usage.users, max: plan.maxUsers, extra: form.extraUsers},
    ];
    return limits.flatMap(({resource, used, max, extra}) => {
        if (max === null) return [];
        const limit = max + Number(extra || 0);
        return used > limit ? [{resource, used, limit}] : [];
    });
}

export function toPayload(form: SubscriptionForm): SubscriptionPayload {
    return {
        planId: form.planId,
        status: form.status,
        billingCycle: form.billingCycle,
        extraProjects: Number(form.extraProjects || 0),
        extraUsers: Number(form.extraUsers || 0),
        currentPeriodEnd: form.currentPeriodEnd || null,
        note: form.note.trim() || null,
    };
}
