import {describe, expect, it} from "vitest";
import {comparedDays, formatDays} from "./compared-days";

const days = (from: string, to: string) => comparedDays(from, to).map((d) => d.toISOString().slice(0, 10));

describe("comparedDays", () => {
    it("ends on the last day whose midnight was counted", () => {
        expect(days("2026-11-01T00:00:00.000Z", "2026-11-22T23:20:00.000Z")).toEqual(["2026-11-01", "2026-11-22"]);
    });

    it("stops at the month's end when the previous month is shorter", () => {
        expect(days("2026-02-01T00:00:00.000Z", "2026-03-01T00:00:00.000Z")).toEqual(["2026-02-01", "2026-02-28"]);
    });

    it("reads the same days from a server running on Bishkek time", () => {
        expect(days("2026-10-31T18:00:00.000Z", "2026-11-23T05:00:00.000Z")).toEqual(["2026-11-01", "2026-11-23"]);
    });

    it("is a single day at the very start of a period", () => {
        expect(days("2026-11-01T00:00:00.000Z", "2026-11-01T00:00:00.000Z")).toEqual(["2026-11-01", "2026-11-01"]);
    });
});

describe("formatDays", () => {
    const now = new Date(2026, 11, 23);

    it("leaves the year out when it is the current one", () => {
        const text = formatDays(comparedDays("2026-11-01T00:00:00.000Z", "2026-11-22T23:20:00.000Z"), "ru", now);
        expect(text).toMatch(/^1\s?–\s?22 ноября$/);
    });

    it("names the year when it is another one", () => {
        const text = formatDays(comparedDays("2025-01-01T00:00:00.000Z", "2025-12-22T23:20:00.000Z"), "ru", now);
        expect(text).toContain("2025");
    });

    it("uses numbers for a language without month names", () => {
        // A private-use tag no engine supports, as Kyrgyz is in Chrome.
        expect(formatDays(comparedDays("2026-11-01T00:00:00.000Z", "2026-11-22T23:20:00.000Z"), "qaa", now))
            .toBe("01/11/2026 – 22/11/2026");
    });
});
