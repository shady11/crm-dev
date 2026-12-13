import {describe, expect, it} from "vitest";
import type {DealDetails} from "@/features/deals/api/deals.api";
import {dealMoney, suggestedPayment} from "./deal-money";

type MoneyDeal = Parameters<typeof dealMoney>[0];

const payment = (amount: number) => ({ amount }) as DealDetails["payments"][number];
const installment = (amount: number, paidAmount: number, status: "PENDING" | "PARTIAL" | "PAID") =>
    ({ amount, paidAmount, status, dueDate: "2027-01-01" }) as DealDetails["paymentSchedules"][number];

const deal = (overrides: Partial<MoneyDeal> = {}): MoneyDeal => ({
    status: "ACTIVE",
    salePrice: 1000,
    payments: [],
    paymentSchedules: [],
    ...overrides,
});

describe("dealMoney", () => {
    it("nets refunds, which are stored as negative payments", () => {
        const money = dealMoney(deal({ payments: [payment(400), payment(-100)] }));
        expect(money.totalPaid).toBe(300);
        expect(money.remaining).toBe(700);
    });

    it("never shows a negative remainder on an overpaid deal", () => {
        expect(dealMoney(deal({ payments: [payment(1200)] })).remaining).toBe(0);
    });

    it("finds the first unpaid installment and its unpaid part", () => {
        const money = dealMoney(deal({
            paymentSchedules: [installment(300, 300, "PAID"), installment(300, 120, "PARTIAL"), installment(400, 0, "PENDING")],
        }));
        expect(money.nextInstallment?.amount).toBe(300);
        expect(money.nextInstallmentDue).toBe(180);
    });

    it("takes payments only on open deals and refunds only where money can go back", () => {
        expect(dealMoney(deal({ status: "RESERVED" })).takesPayments).toBe(true);
        expect(dealMoney(deal({ status: "CANCELLED" })).takesPayments).toBe(false);
        expect(dealMoney(deal({ status: "CANCELLED", payments: [payment(50)] })).refundable).toBe(true);
        expect(dealMoney(deal({ status: "CANCELLED" })).refundable).toBe(false);
        expect(dealMoney(deal({ status: "ACTIVE", payments: [payment(50)] })).refundable).toBe(false);
    });

    it("lets a completed deal refund only what was paid beyond a remeasured price", () => {
        const paidOff = dealMoney(deal({ status: "COMPLETED", salePrice: 1000, payments: [payment(1000)] }));
        expect(paidOff.overpaid).toBe(0);
        expect(paidOff.refundable).toBe(false);
        const shrunk = dealMoney(deal({ status: "COMPLETED", salePrice: 970, payments: [payment(1000)] }));
        expect(shrunk.overpaid).toBe(30);
        expect(shrunk.refundable).toBe(true);
    });
});

describe("suggestedPayment", () => {
    it("leaves the amount to the cashier before activation", () => {
        const reserved = deal({ status: "RESERVED" });
        expect(suggestedPayment("RESERVED", dealMoney(reserved))).toEqual({ amount: 0, type: "DEPOSIT" });
        expect(suggestedPayment("CONTRACT_SIGNED", dealMoney(reserved))).toEqual({ amount: 0, type: "INSTALLMENT" });
    });

    it("suggests the next installment's unpaid part", () => {
        const money = dealMoney(deal({ paymentSchedules: [installment(300, 100, "PARTIAL"), installment(700, 0, "PENDING")] }));
        expect(suggestedPayment("ACTIVE", money)).toEqual({ amount: 200, type: "INSTALLMENT" });
    });

    it("calls the payment that settles the deal FINAL", () => {
        const money = dealMoney(deal({ payments: [payment(800)], paymentSchedules: [installment(500, 0, "PENDING")] }));
        expect(suggestedPayment("ACTIVE", money)).toEqual({ amount: 200, type: "FINAL" });
    });

    it("falls back to what's left when there is no schedule", () => {
        const money = dealMoney(deal({ payments: [payment(250.555)] }));
        expect(suggestedPayment("ACTIVE", money)).toEqual({ amount: 749.45, type: "FINAL" });
    });
});
