import {describe, expect, it} from "vitest";
import {companyToday} from "./company-day";

describe("companyToday", () => {
    // 2026-12-11 20:30 UTC is already 2026-12-12 in Bishkek (UTC+6).
    const instant = new Date("2026-12-11T20:30:00Z");

    it("uses the company's time zone, not the browser's", () => {
        expect(companyToday("Asia/Bishkek", instant)).toBe("2026-12-12");
        expect(companyToday("UTC", instant)).toBe("2026-12-11");
    });

    it("falls back to the browser's day for an unknown zone", () => {
        expect(companyToday("Not/AZone", instant)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });
});
