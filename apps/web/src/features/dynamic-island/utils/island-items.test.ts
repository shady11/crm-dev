import {describe, expect, it} from "vitest";
import {EMPTY_ATTENTION_ITEMS} from "@/features/dashboard/api/dashboard.api.ts";
import {islandItems, pillItems} from "./island-items.ts";

const deal = (n: number) => ({
    id: `d${n}`,
    dealNumber: `D-${n}`,
    reservationExpiresAt: "2026-12-24",
    client: {fullName: `Client ${n}`},
});

describe("islandItems", () => {
    it("is empty when nothing is waiting", () => {
        expect(islandItems(EMPTY_ATTENTION_ITEMS)).toEqual([]);
    });

    it("puts overdue payments first and leaves empty kinds out", () => {
        const items = islandItems({
            ...EMPTY_ATTENTION_ITEMS,
            expiringDeals: [deal(1)],
            expiringDealsTotal: 1,
            overduePayments: {
                installments: 7,
                dealsTotal: 1,
                amount: 900,
                deals: [{...deal(2), manager: null, installments: 7, amount: 900, oldestDueDate: "2026-11-23"}],
            },
        });

        expect(items.map((i) => i.key)).toEqual(["overduePayments", "reservations"]);
        expect(items[0]).toMatchObject({count: 7, amount: 900, deals: 1});
    });

    it("counts everything, not just the first few the API sends", () => {
        const items = islandItems({...EMPTY_ATTENTION_ITEMS, expiringDeals: [1, 2, 3, 4, 5].map(deal), expiringDealsTotal: 8, urgentTasksTotal: 14});

        expect(items.map((i) => [i.key, i.count])).toEqual([["reservations", 8], ["tasks", 14]]);
    });
});

describe("islandItems links", () => {
    const data = {...EMPTY_ATTENTION_ITEMS, expiringDealsTotal: 1, overdueFollowUps: {total: 1, leads: []}};

    it("opens only the viewer's own records when the numbers are their own", () => {
        expect(islandItems(data, "u1").map((i) => i.to)).toEqual([
            "/deals?attention=expiring_reservations&managerId=u1",
            "/leads?status=FOLLOW_UP_OVERDUE&managerId=u1",
        ]);
        expect(islandItems(data)[0].to).toBe("/deals?attention=expiring_reservations");
    });
});

describe("pillItems", () => {
    it("always has the tasks, before the three most urgent kinds", () => {
        const items = islandItems({
            ...EMPTY_ATTENTION_ITEMS,
            overduePayments: {installments: 2, dealsTotal: 1, amount: 10, deals: []},
            expiringDealsTotal: 1,
            overdueFollowUps: {total: 1, leads: []},
            pendingApprovals: {total: 1, deals: []},
            urgentTasksTotal: 3,
        });

        expect(pillItems(items).map((i) => i.key)).toEqual(["tasks", "overduePayments", "reservations", "followUps"]);
    });
});
