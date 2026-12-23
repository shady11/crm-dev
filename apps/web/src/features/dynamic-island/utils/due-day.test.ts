import {describe, expect, it} from "vitest";
import {dueDay} from "./due-day.ts";

describe("dueDay", () => {
    // 23 December 19:30 UTC is already 1:30 on the 24th in Bishkek.
    const now = new Date("2026-12-23T19:30:00Z");

    it("counts days by the company's calendar, not by hours", () => {
        expect(dueDay("2026-12-23T00:00:00Z", "Asia/Bishkek", now)).toEqual({date: "23/12/2026", days: -1});
        expect(dueDay("2026-12-23T00:00:00Z", "UTC", now).days).toBe(0);
    });

    it("keeps a task due today until the day ends", () => {
        expect(dueDay("2026-12-24T00:00:00Z", "Asia/Bishkek", now).days).toBe(0);
        expect(dueDay("2026-12-26T00:00:00Z", "Asia/Bishkek", now)).toEqual({date: "26/12/2026", days: 2});
    });
});
