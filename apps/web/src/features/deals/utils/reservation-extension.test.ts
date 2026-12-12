import {describe, expect, it} from "vitest";
import type {ReservationPolicy} from "@/features/deals/api/deals.api";
import {reservationExtension} from "./reservation-extension";

const policy: ReservationPolicy = { reservationDefaultDays: 3, reservationMaxDays: 14, reservationMaxExtensions: 2 };
const now = new Date("2026-12-12T10:00:00Z");

describe("reservationExtension", () => {
    it("offers from the day after the current expiry to the term limit", () => {
        const rules = reservationExtension({ reservationExpiresAt: "2026-12-15T00:00:00Z", reservationExtensionCount: 0 }, policy, false, now);
        expect(rules).toMatchObject({ min: "2026-12-16", max: "2026-12-26", extensionsLeft: 2, canExtend: true, canAskForExtension: false, pastLimit: false });
    });

    it("starts from tomorrow when the reservation already lapsed", () => {
        const rules = reservationExtension({ reservationExpiresAt: "2026-12-01T00:00:00Z", reservationExtensionCount: 0 }, policy, false, now);
        expect(rules.min).toBe("2026-12-13");
    });

    it("at the count limit, asks unless the user may pass it with a reason", () => {
        const deal = { reservationExpiresAt: "2026-12-15T00:00:00Z", reservationExtensionCount: 2 };
        expect(reservationExtension(deal, policy, false, now)).toMatchObject({ canExtend: false, canAskForExtension: true, pastLimit: false });
        expect(reservationExtension(deal, policy, true, now)).toMatchObject({ canExtend: true, canAskForExtension: false, pastLimit: true });
    });

    it("refuses everyone once the term limit leaves no day to pick", () => {
        const deal = { reservationExpiresAt: "2026-12-26T00:00:00Z", reservationExtensionCount: 2 };
        expect(reservationExtension(deal, policy, true, now)).toMatchObject({ canExtend: false, canAskForExtension: false });
    });

    it("without a policy, allows a later date with no upper bound", () => {
        const rules = reservationExtension({ reservationExpiresAt: "2026-12-15T00:00:00Z", reservationExtensionCount: 5 }, undefined, false, now);
        expect(rules).toMatchObject({ extensionsLeft: null, min: "2026-12-16", max: undefined, canExtend: true });
    });
});
