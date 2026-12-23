import type {AttentionItems} from "@/features/dashboard/api/dashboard.api.ts";
import type {Feature} from "@/features/auth/access.ts";
import {paths} from "@/routes/paths.ts";

export type IslandItemKey =
    | "overduePayments"
    | "reservations"
    | "followUps"
    | "discounts"
    | "priceChanges"
    | "schedules"
    | "tasks";

export type IslandItem = {
    key: IslandItemKey;
    /** The feature its link opens, so nobody is sent to a page they can't see. */
    feature: Feature;
    count: number;
    /** The API sent only the first few, so the real number may be higher. */
    atLeast: boolean;
    to: string;
    /** The one to look at first. Tasks have none: their titles need translating. */
    first?: string;
    /** The whole sum, shown instead of the first one. */
    amount?: number;
};

// The API caps expiring reservations and due tasks at this many and sends no
// total for them.
const CAPPED_AT = 5;

const dealName = (deal?: {dealNumber: string; client: {fullName: string}}) =>
    deal ? `${deal.dealNumber} · ${deal.client.fullName}` : undefined;

/**
 * What the island lists, most urgent first; anything empty is left out. The
 * numbers are the dashboard's "Needs attention" ones, and each link opens the
 * list behind them.
 */
export function islandItems(data: AttentionItems): IslandItem[] {
    const {overduePayments, expiringDeals, overdueFollowUps, pendingApprovals, pendingPriceChanges, scheduleNeeded, urgentTasks} = data;
    const priceChange = pendingPriceChanges?.requests[0];

    const items: IslandItem[] = [
        {
            key: "overduePayments",
            feature: "deals",
            count: overduePayments.installments,
            atLeast: false,
            to: paths.deals.attention("overdue_payments"),
            amount: overduePayments.amount,
        },
        {
            key: "reservations",
            feature: "deals",
            count: expiringDeals.length,
            atLeast: expiringDeals.length >= CAPPED_AT,
            to: paths.deals.byStatus("RESERVED"),
            first: dealName(expiringDeals[0]),
        },
        {
            key: "followUps",
            feature: "leads",
            count: overdueFollowUps.total,
            atLeast: false,
            to: paths.overdueFollowUps(),
            first: overdueFollowUps.leads[0]?.fullName,
        },
        {
            key: "discounts",
            feature: "deals",
            count: pendingApprovals.total,
            atLeast: false,
            to: paths.deals.attention("discount_pending"),
            first: dealName(pendingApprovals.deals[0]),
        },
        {
            key: "priceChanges",
            feature: "priceChanges",
            count: pendingPriceChanges?.total ?? 0,
            atLeast: false,
            to: paths.priceChanges,
            first: priceChange ? `№${priceChange.unit.number} · ${priceChange.unit.project.name}` : undefined,
        },
        {
            key: "schedules",
            feature: "deals",
            count: scheduleNeeded?.total ?? 0,
            atLeast: false,
            to: paths.deals.attention("schedule_needed"),
            first: dealName(scheduleNeeded?.deals[0]),
        },
        {
            key: "tasks",
            feature: "tasks",
            count: urgentTasks.length,
            atLeast: urgentTasks.length >= CAPPED_AT,
            to: paths.tasks.root,
        },
    ];

    return items.filter((item) => item.count > 0);
}
