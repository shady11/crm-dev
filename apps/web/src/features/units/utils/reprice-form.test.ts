import {describe, expect, it} from "vitest";
import {EMPTY_REPRICE_FORM, parseRooms, toRepricePayload} from "./reprice-form";

describe("parseRooms", () => {
    it("reads a list written with commas or spaces", () => {
        expect(parseRooms("1, 2 3;4")).toEqual([1, 2, 3, 4]);
        expect(parseRooms("")).toEqual([]);
    });

    it("refuses anything that is not a whole number", () => {
        expect(parseRooms("1, two")).toBeNull();
        expect(parseRooms("1.5")).toBeNull();
    });
});

describe("toRepricePayload", () => {
    it("sends only the filters that were filled in", () => {
        expect(toRepricePayload({...EMPTY_REPRICE_FORM, value: "5"})).toEqual({
            blockIds: undefined,
            floorFrom: undefined,
            floorTo: undefined,
            types: undefined,
            rooms: undefined,
            mode: "PERCENT",
            value: 5,
            rounding: 1,
            note: undefined,
        });
    });

    it("reads a decimal comma and thousands spaces", () => {
        const payload = toRepricePayload({
            ...EMPTY_REPRICE_FORM,
            mode: "PER_SQM_SET",
            value: "1 150,5",
            floorFrom: "10",
            floorTo: "16",
            rooms: "1,2",
            rounding: "100",
            note: "  after slab  ",
        });
        expect(payload).toMatchObject({value: 1150.5, floorFrom: 10, floorTo: 16, rooms: [1, 2], rounding: 100, note: "after slab"});
    });

    it("has nothing to send without a usable value", () => {
        expect(toRepricePayload(EMPTY_REPRICE_FORM)).toBeNull();
        expect(toRepricePayload({...EMPTY_REPRICE_FORM, value: "0"})).toBeNull();
        expect(toRepricePayload({...EMPTY_REPRICE_FORM, value: "abc"})).toBeNull();
        expect(toRepricePayload({...EMPTY_REPRICE_FORM, value: "5", floorFrom: "2.5"})).toBeNull();
    });
});
