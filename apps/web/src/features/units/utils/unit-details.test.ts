import {describe, expect, it} from "vitest";
import {EMPTY_UNIT_DETAILS, unitDetailsDraft, unitDetailsErrors, unitDetailsPayload} from "./unit-details";
import type {Unit} from "@/features/units/types/unit.types.ts";

describe("unit details", () => {
    it("reads a unit into the form and back", () => {
        const draft = unitDetailsDraft({
            finishing: "WHITE_BOX",
            views: ["MOUNTAINS"],
            ceilingHeight: "2.80",
            balconyArea: null,
            cadastralNumber: "1-02",
            layout: {id: "l1", name: "2B"},
        } as Unit);
        expect(draft).toEqual({
            finishing: "WHITE_BOX",
            views: ["MOUNTAINS"],
            ceilingHeight: "2.8",
            balconyArea: "",
            cadastralNumber: "1-02",
            layoutId: "l1",
        });
        expect(unitDetailsPayload(draft)).toEqual({
            finishing: "WHITE_BOX",
            views: ["MOUNTAINS"],
            ceilingHeight: 2.8,
            balconyArea: null,
            cadastralNumber: "1-02",
            layoutId: "l1",
        });
    });

    it("sends empty fields as cleared and reads a decimal comma", () => {
        expect(unitDetailsPayload({...EMPTY_UNIT_DETAILS, balconyArea: "4,25", cadastralNumber: "  "})).toEqual({
            finishing: null,
            views: [],
            ceilingHeight: null,
            balconyArea: 4.25,
            cadastralNumber: null,
            layoutId: null,
        });
    });

    it("flags values that can't be saved", () => {
        expect(unitDetailsErrors({...EMPTY_UNIT_DETAILS, ceilingHeight: "280", balconyArea: "abc"})).toEqual([
            "ceilingHeight",
            "balconyArea",
        ]);
        expect(unitDetailsErrors({...EMPTY_UNIT_DETAILS, ceilingHeight: "2,7"})).toEqual([]);
    });
});
