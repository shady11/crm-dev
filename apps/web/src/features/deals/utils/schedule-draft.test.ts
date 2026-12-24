import {describe, expect, it} from "vitest";
import type {DealDetails} from "@/features/deals/api/deals.api";
import {appendRow, draftBalance, draftFromSchedule, draftSchedule, sortDraft, spreadBalance} from "./schedule-draft";

const terms = {total: 1000, firstAmount: 0, firstDay: "2027-01-10", installments: 3, startDay: "2027-02-28", intervalMonths: 1};
const amounts = (rows: {amount: number}[]) => rows.map((r) => r.amount);

describe("draftSchedule", () => {
    it("splits equally without a first payment", () => {
        const rows = draftSchedule(terms);
        expect(amounts(rows)).toEqual([333.33, 333.33, 333.34]);
        expect(rows[0].dueDay).toBe("2027-02-28");
    });

    it("puts the first payment on its own date and splits the rest", () => {
        const rows = draftSchedule({...terms, firstAmount: 400.1});
        expect(amounts(rows)).toEqual([400.1, 199.96, 199.96, 199.98]);
        expect(rows.map((r) => r.dueDay)).toEqual(["2027-01-10", "2027-02-28", "2027-03-28", "2027-04-28"]);
        expect(draftBalance(rows, 1000)).toBe(0);
    });

    it("is one payment when the first one covers everything", () => {
        expect(amounts(draftSchedule({...terms, firstAmount: 5000}))).toEqual([1000]);
    });
});

describe("spreadBalance", () => {
    it("keeps the fixed amounts and splits what they leave", () => {
        const rows = draftSchedule({...terms, installments: 4}).map((r, i) => i === 1 ? {...r, amount: 500, fixed: true} : r);
        expect(draftBalance(rows, 1000)).toBe(-250);
        expect(amounts(spreadBalance(rows, 1000)!)).toEqual([166.66, 500, 166.66, 166.68]);
    });

    it("gives up when the fixed amounts leave nothing, or no row is free", () => {
        const rows = draftSchedule(terms);
        expect(spreadBalance(rows.map((r, i) => i === 0 ? {...r, amount: 1000, fixed: true} : r), 1000)).toBeNull();
        expect(spreadBalance(rows.map((r) => ({...r, fixed: true})), 1000)).toBeNull();
    });
});

describe("appendRow", () => {
    it("adds a payment for the uncovered part, one interval after the last", () => {
        const rows = appendRow(draftSchedule(terms).slice(0, 2), 1000, 2, "2027-01-01");
        expect(rows[2]).toEqual({id: 2, dueDay: "2027-05-28", amount: 333.34, fixed: false, paid: 0});
        expect(appendRow([], 1000, 1, "2027-01-01")[0]).toMatchObject({dueDay: "2027-01-01", amount: 1000});
    });
});

describe("sortDraft", () => {
    it("orders by date", () => {
        const [a, b, c] = draftSchedule(terms);
        expect(sortDraft([c, a, b])).toEqual([a, b, c]);
    });
});

describe("draftFromSchedule", () => {
    const saved = (id: string, amount: number, paidAmount: number, status: string) =>
        ({id, amount, paidAmount, status, dueDate: "2027-02-01T00:00:00.000Z"}) as DealDetails["paymentSchedules"][number];

    it("leaves out paid installments and counts only the unpaid part of the others", () => {
        const rows = draftFromSchedule([saved("a", 100, 100, "PAID"), saved("b", 100, 40, "PARTIAL"), saved("c", 100, 0, "PENDING")]);
        expect(rows.map((r) => r.saved?.id)).toEqual(["b", "c"]);
        expect(rows[0].dueDay).toBe("2027-02-01");
        expect(draftBalance(rows, 160)).toBe(0);
        // The part-paid one keeps its amount when the balance is spread.
        expect(amounts(spreadBalance(rows, 200)!)).toEqual([100, 140]);
    });
});
