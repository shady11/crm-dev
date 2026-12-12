import type {UnitFinishing, UnitStatus, UnitType, UnitView} from "./unit.types";

/** The unit card's details; null clears a value. */
export type UnitDetailsPayload = {
    finishing?: UnitFinishing | null;
    views?: UnitView[];
    ceilingHeight?: number | null;
    balconyArea?: number | null;
    cadastralNumber?: string | null;
    layoutId?: string | null;
};

export type CreateUnitPayload = {
    number: string;
    type?: UnitType;
    status?: UnitStatus;
    rooms?: number;
    area: number;
    price: number;
} & UnitDetailsPayload;

export type UpdateUnitPayload = Partial<CreateUnitPayload>;
