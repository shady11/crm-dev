import {describe, expect, it} from "vitest";
import {EMPTY_ATTENTION_ITEMS} from "@/features/dashboard/api/dashboard.api.ts";
import {islandItems} from "./island-items.ts";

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
            overduePayments: {
                installments: 7,
                amount: 900,
                deals: [{...deal(2), manager: null, installments: 7, amount: 900, oldestDueDate: "2026-11-23"}],
            },
        });

        expect(items.map((i) => i.key)).toEqual(["overduePayments", "reservations"]);
        expect(items[0]).toMatchObject({count: 7, amount: 900});
    });

    it("marks a list the API cut short as at least that many", () => {
        const four = islandItems({...EMPTY_ATTENTION_ITEMS, expiringDeals: [1, 2, 3, 4].map(deal)});
        const five = islandItems({...EMPTY_ATTENTION_ITEMS, expiringDeals: [1, 2, 3, 4, 5].map(deal)});

        expect(four[0]).toMatchObject({count: 4, atLeast: false});
        expect(five[0]).toMatchObject({count: 5, atLeast: true});
    });
});
