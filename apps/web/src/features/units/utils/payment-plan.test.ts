import {describe, expect, it} from "vitest";
import {addDays, addMonths, buildPaymentPlan} from "./payment-plan";

describe("addMonths", () => {
    it("moves by whole months", () => {
        expect(addMonths("2026-01-15", 1)).toBe("2026-02-15");
        expect(addMonths("2026-11-15", 3)).toBe("2027-02-15");
    });

    it("clamps to the last day of a shorter month", () => {
        expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
        expect(addMonths("2028-01-31", 1)).toBe("2028-02-29");
    });
});

describe("addDays", () => {
    it("crosses month and year ends", () => {
        expect(addDays(new Date(2026, 11, 30), 3)).toBe("2027-01-02");
    });
});

describe("buildPaymentPlan", () => {
    const base = {price: 100_000, downPaymentPercent: 30, installments: 3, intervalMonths: 1, firstPaymentDay: "2026-01-31"};

    it("splits the financed part into equal installments, the last one taking the remainder", () => {
        const plan = buildPaymentPlan(base);
        expect(plan.downPayment).toBe(30_000);
        expect(plan.financed).toBe(70_000);
        expect(plan.rows.map((r) => r.amount)).toEqual([23_333.33, 23_333.33, 23_333.34]);
        expect(plan.rows.map((r) => r.dueDay)).toEqual(["2026-01-31", "2026-02-28", "2026-03-31"]);
    });

    it("always adds up to the financed amount", () => {
        for (const installments of [1, 7, 11, 36]) {
            const plan = buildPaymentPlan({...base, price: 1_234_567.89, installments});
            const total = plan.rows.reduce((sum, r) => sum + r.amount, 0);
            expect(Math.round(total * 100) / 100).toBe(plan.financed);
        }
    });

    it("has no installments when paying in full", () => {
        expect(buildPaymentPlan({...base, downPaymentPercent: 100})).toEqual({downPayment: 100_000, financed: 0, rows: []});
        expect(buildPaymentPlan({...base, downPaymentPercent: 150}).rows).toEqual([]);
    });
});
