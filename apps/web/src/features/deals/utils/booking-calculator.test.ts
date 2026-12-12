import {describe, expect, it} from "vitest";
import {calculateBooking, discountNeedsApproval} from "./booking-calculator";

describe("calculateBooking", () => {
    it("applies the discount and subtracts the deposit", () => {
        expect(calculateBooking({price: 100_000, discountPercent: 5, deposit: 10_000})).toEqual({
            price: 100_000,
            discountAmount: 5_000,
            finalPrice: 95_000,
            deposit: 10_000,
            remaining: 85_000,
        });
    });

    it("never leaves a negative remainder", () => {
        expect(calculateBooking({price: 100, discountPercent: 0, deposit: 500}).remaining).toBe(0);
    });
});

describe("discountNeedsApproval", () => {
    it("needs approval only above the user's own limit", () => {
        expect(discountNeedsApproval(5, 5)).toBe(false);
        expect(discountNeedsApproval(6, 5)).toBe(true);
    });

    it("treats a missing limit as zero and a null limit as unlimited, like the API", () => {
        expect(discountNeedsApproval(1, undefined)).toBe(true);
        expect(discountNeedsApproval(50, null)).toBe(false);
    });

    it("never needs approval without a discount", () => {
        expect(discountNeedsApproval(0, undefined)).toBe(false);
    });
});
