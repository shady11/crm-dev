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
    to: string;
    /** The one to look at first. Tasks have none: their titles need translating. */
    first?: string;
    /** The whole sum, shown instead of the first one. */
    amount?: number;
    /** With the sum: how many deals its link opens, as the count is of payments. */
    deals?: number;
};

const dealName = (deal?: {dealNumber: string; client: {fullName: string}}) =>
    deal ? `${deal.dealNumber} · ${deal.client.fullName}` : undefined;

/**
 * What the island lists, most urgent first; anything empty is left out. Each
 * link opens the list behind its number: for someone whose numbers are only
 * their own (`ownId`), only their own part of it, as the lists show the branch.
 */
export function islandItems(data: AttentionItems, ownId?: string): IslandItem[] {
    const {overduePayments, expiringDeals, overdueFollowUps, pendingApprovals, pendingPriceChanges, scheduleNeeded} = data;
    const priceChange = pendingPriceChanges?.requests[0];

    const items: IslandItem[] = [
        {
            key: "overduePayments",
            feature: "deals",
            count: overduePayments.installments,
            to: paths.deals.attention("overdue_payments", ownId),
            amount: overduePayments.amount,
            deals: overduePayments.dealsTotal,
        },
        {
            key: "reservations",
            feature: "deals",
            count: data.expiringDealsTotal,
            to: paths.deals.attention("expiring_reservations", ownId),
            first: dealName(expiringDeals[0]),
        },
        {
            key: "followUps",
            feature: "leads",
            count: overdueFollowUps.total,
            to: paths.overdueFollowUps(ownId),
            first: overdueFollowUps.leads[0]?.fullName,
        },
        {
            key: "discounts",
            feature: "deals",
            count: pendingApprovals.total,
            to: paths.deals.attention("discount_pending", ownId),
            first: dealName(pendingApprovals.deals[0]),
        },
        {
            key: "priceChanges",
            feature: "priceChanges",
            count: pendingPriceChanges?.total ?? 0,
            to: paths.priceChanges,
            first: priceChange ? `№${priceChange.unit.number} · ${priceChange.unit.project.name}` : undefined,
        },
        {
            key: "schedules",
            feature: "deals",
            count: scheduleNeeded?.total ?? 0,
            to: paths.deals.attention("schedule_needed", ownId),
            first: dealName(scheduleNeeded?.deals[0]),
        },
        {
            key: "tasks",
            feature: "tasks",
            count: data.urgentTasksTotal,
            to: paths.tasks.root,
        },
    ];

    return items.filter((item) => item.count > 0);
}

// How many kinds the closed pill counts besides tasks.
const PILL_KINDS = 3;

/** What the closed pill counts: tasks whenever there are any, then the most urgent kinds. */
export function pillItems(items: IslandItem[]): IslandItem[] {
    const tasks = items.filter((item) => item.key === "tasks");
    return [...tasks, ...items.filter((item) => item.key !== "tasks").slice(0, PILL_KINDS)];
}
