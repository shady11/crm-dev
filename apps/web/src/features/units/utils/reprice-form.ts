import type {RepriceMode, RepricePayload} from "@/features/units/api/unit-price-requests.api.ts";
import type {UnitType} from "@/features/units/types/unit.types.ts";

export type RepriceForm = {
    blockIds: string[];
    floorFrom: string;
    floorTo: string;
    types: UnitType[];
    rooms: string;
    mode: RepriceMode;
    value: string;
    rounding: string;
    note: string;
};

export const EMPTY_REPRICE_FORM: RepriceForm = {
    blockIds: [],
    floorFrom: "",
    floorTo: "",
    types: [],
    rooms: "",
    mode: "PERCENT",
    value: "",
    rounding: "1",
    note: "",
};

/** "1, 2,3" → [1, 2, 3]; anything else in the list makes it invalid. */
export function parseRooms(text: string): number[] | null {
    const parts = text.split(/[\s,;]+/).filter(Boolean);
    const rooms = parts.map(Number);
    return rooms.every((n) => Number.isInteger(n) && n >= 0) ? rooms : null;
}

/** Turns a decimal written with a comma or spaces into a number. */
function parseAmount(text: string): number {
    const cleaned = text.replace(/\s/g, "").replace(",", ".");
    return cleaned === "" ? NaN : Number(cleaned);
}

export function toRepricePayload(form: RepriceForm): RepricePayload | null {
    const value = parseAmount(form.value);
    const rooms = parseRooms(form.rooms);
    const floorFrom = form.floorFrom === "" ? undefined : Number(form.floorFrom);
    const floorTo = form.floorTo === "" ? undefined : Number(form.floorTo);
    if (!Number.isFinite(value) || value === 0 || rooms === null) return null;
    if ((floorFrom !== undefined && !Number.isInteger(floorFrom)) || (floorTo !== undefined && !Number.isInteger(floorTo))) {
        return null;
    }
    return {
        blockIds: form.blockIds.length ? form.blockIds : undefined,
        floorFrom,
        floorTo,
        types: form.types.length ? form.types : undefined,
        rooms: rooms.length ? rooms : undefined,
        mode: form.mode,
        value: Math.round(value * 100) / 100,
        rounding: Number(form.rounding),
        note: form.note.trim() || undefined,
    };
}
