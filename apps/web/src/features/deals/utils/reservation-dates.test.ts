import {describe, expect, it} from "vitest";
import type {ReservationPolicy} from "@/features/deals/api/deals.api";
import {defaultReservationExpiry, reservationDateBounds} from "./reservation-dates";

const policy = {reservationMaxDays: 14, reservationDefaultDays: 3} as ReservationPolicy;
const now = new Date("2026-12-12T23:30:00Z");

describe("reservation dates", () => {
    it("offers from tomorrow to the policy's limit, in UTC days", () => {
        expect(reservationDateBounds(policy, now)).toEqual({min: "2026-12-13", max: "2026-12-26"});
    });

    it("defaults to midnight UTC of the default day", () => {
        expect(defaultReservationExpiry(policy, now).toISOString()).toBe("2026-12-15T00:00:00.000Z");
    });
});
