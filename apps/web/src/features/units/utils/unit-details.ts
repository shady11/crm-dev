import type {Unit, UnitFinishing, UnitView} from "@/features/units/types/unit.types.ts";
import type {UnitDetailsPayload} from "@/features/units/types/unit-payload.ts";

/** The unit card's details as the form edits them: text for numbers. */
export type UnitDetailsDraft = {
    finishing: UnitFinishing | "";
    views: UnitView[];
    ceilingHeight: string;
    balconyArea: string;
    cadastralNumber: string;
    layoutId: string;
};

export const EMPTY_UNIT_DETAILS: UnitDetailsDraft = {
    finishing: "",
    views: [],
    ceilingHeight: "",
    balconyArea: "",
    cadastralNumber: "",
    layoutId: "",
};

export function unitDetailsDraft(unit?: Unit | null): UnitDetailsDraft {
    if (!unit) return EMPTY_UNIT_DETAILS;
    return {
        finishing: unit.finishing ?? "",
        views: unit.views ?? [],
        ceilingHeight: unit.ceilingHeight != null ? String(Number(unit.ceilingHeight)) : "",
        balconyArea: unit.balconyArea != null ? String(Number(unit.balconyArea)) : "",
        cadastralNumber: unit.cadastralNumber ?? "",
        layoutId: unit.layout?.id ?? unit.layoutId ?? "",
    };
}

/** "2,8" → 2.8; empty → null; anything else → NaN. */
function decimal(text: string): number | null {
    const cleaned = text.trim().replace(/\s/g, "").replace(",", ".");
    return cleaned === "" ? null : Number(cleaned);
}

export type UnitDetailsError = "ceilingHeight" | "balconyArea";

/** The fields that can't be saved as typed. */
export function unitDetailsErrors(draft: UnitDetailsDraft): UnitDetailsError[] {
    const errors: UnitDetailsError[] = [];
    const ceiling = decimal(draft.ceilingHeight);
    if (ceiling !== null && !(ceiling >= 1 && ceiling <= 20)) errors.push("ceilingHeight");
    const balcony = decimal(draft.balconyArea);
    if (balcony !== null && !(balcony >= 0)) errors.push("balconyArea");
    return errors;
}

export function unitDetailsPayload(draft: UnitDetailsDraft): UnitDetailsPayload {
    const round = (value: number | null) => (value === null ? null : Math.round(value * 100) / 100);
    return {
        finishing: draft.finishing || null,
        views: draft.views,
        ceilingHeight: round(decimal(draft.ceilingHeight)),
        balconyArea: round(decimal(draft.balconyArea)),
        cadastralNumber: draft.cadastralNumber.trim() || null,
        layoutId: draft.layoutId || null,
    };
}
