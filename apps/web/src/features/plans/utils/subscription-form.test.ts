import {describe, expect, it} from "vitest";
import type {Plan, Subscription} from "../types/plan.types";
import {exceededLimits, initialForm, periodEnd, withBillingCycle, withStatus} from "./subscription-form";

const today = "2026-12-24";
const subscription = (over: Partial<Subscription>) =>
    ({
        planId: "business",
        status: "TRIAL",
        billingCycle: "MONTHLY",
        extraProjects: 0,
        extraUsers: 0,
        currentPeriodEnd: "2026-12-20T05:00:00.000Z",
        note: null,
        ...over,
    }) as Subscription;

describe("subscription form", () => {
    it("applying a request of an ended trial starts a paid period", () => {
        expect(initialForm(subscription({}), "business", today)).toMatchObject({
            planId: "business",
            status: "ACTIVE",
            currentPeriodEnd: "2027-01-24",
        });
    });

    it("applying a request in the middle of a paid period keeps its date", () => {
        const active = subscription({status: "ACTIVE", currentPeriodEnd: "2027-06-01T00:00:00.000Z"});
        expect(initialForm(active, "pro", today)).toMatchObject({planId: "pro", currentPeriodEnd: "2027-06-01"});
    });

    it("plain editing changes nothing by itself", () => {
        expect(initialForm(subscription({}), null, today)).toMatchObject({status: "TRIAL", currentPeriodEnd: "2026-12-20"});
    });

    it("switching to Active by hand renews the date, unless one was picked", () => {
        const trial = subscription({});
        const form = initialForm(trial, null, today);
        expect(withStatus(form, "ACTIVE", trial, today).currentPeriodEnd).toBe("2027-01-24");
        const picked = {...form, currentPeriodEnd: "2027-03-01"};
        expect(withStatus(picked, "ACTIVE", trial, today).currentPeriodEnd).toBe("2027-03-01");
    });

    it("a suggested period follows the billing cycle", () => {
        const form = initialForm(subscription({}), "business", today);
        expect(withBillingCycle(form, "YEARLY", today).currentPeriodEnd).toBe("2027-12-24");
        const picked = {...form, currentPeriodEnd: "2027-03-01"};
        expect(withBillingCycle(picked, "YEARLY", today).currentPeriodEnd).toBe("2027-03-01");
    });

    it("a month from the 31st ends on the shorter month's last day", () => {
        expect(periodEnd("MONTHLY", "2027-01-31")).toBe("2027-02-28");
        expect(periodEnd("YEARLY", "2028-02-29")).toBe("2029-02-28");
    });

    it("finds the limits a downgrade would exceed, add-ons counted", () => {
        const start = {maxProjects: 1, maxUsers: 5} as Plan;
        const form = initialForm(subscription({}), null, today);
        expect(exceededLimits(start, form, {projects: 2, users: 7})).toEqual([
            {resource: "projects", used: 2, limit: 1},
            {resource: "users", used: 7, limit: 5},
        ]);
        expect(exceededLimits(start, {...form, extraProjects: "1", extraUsers: "2"}, {projects: 2, users: 7})).toEqual([]);
        expect(exceededLimits({maxProjects: null, maxUsers: null} as Plan, form, {projects: 9, users: 99})).toEqual([]);
    });
});
