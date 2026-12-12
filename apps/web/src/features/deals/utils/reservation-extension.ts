import type {DealDetails, ReservationPolicy} from "@/features/deals/api/deals.api";
import {reservationDateBounds} from "./reservation-dates";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Whether and how far a reservation can be extended. Mirrors
 * DealDomainService.ensureCanExtendReservation: a limited number of
 * extensions, each to a later date within the company's maximum term.
 * The term limit binds everyone; the count limit stops at
 * deals.extend_beyond_limit (SH-11), with a reason.
 */
export function reservationExtension(
    deal: Pick<DealDetails, "reservationExpiresAt" | "reservationExtensionCount">,
    policy: ReservationPolicy | undefined,
    canExtendPastLimit: boolean,
    now: Date = new Date(),
) {
    const extensionsLeft = policy
        ? Math.max(policy.reservationMaxExtensions - deal.reservationExtensionCount, 0)
        : null;
    const bounds = policy ? reservationDateBounds(policy, now) : null;
    const dayAfterCurrentExpiry = deal.reservationExpiresAt
        // UTC day, like reservationDateBounds — the picked day is sent as midnight UTC.
        ? new Date(new Date(deal.reservationExpiresAt).getTime() + DAY_MS).toISOString().slice(0, 10)
        : null;
    const min = [bounds?.min, dayAfterCurrentExpiry]
        .filter((value): value is string => !!value)
        .sort()
        .at(-1);
    const max = bounds?.max;
    const termRoom = !(min && max && min > max);
    const atLimit = extensionsLeft === 0;
    return {
        extensionsLeft,
        min,
        max,
        /** Extending past the count limit, which needs a reason. */
        pastLimit: atLimit && canExtendPastLimit,
        canExtend: termRoom && (!atLimit || canExtendPastLimit),
        /** At the limit without the right to pass it: ask someone who has it. */
        canAskForExtension: termRoom && atLimit && !canExtendPastLimit,
    };
}

export type ReservationExtension = ReturnType<typeof reservationExtension>;
