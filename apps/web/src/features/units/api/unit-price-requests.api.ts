import {api} from "@/lib/api";
import type {PaginatedResponse} from "@/lib/api-types";

export type UnitPriceRequestStatus = "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";

/** SH-2: a list-price change, pending or decided. */
export type UnitPriceRequest = {
    id: string;
    status: UnitPriceRequestStatus;
    currentPrice: number;
    requestedPrice: number;
    rejectionReason: string | null;
    // G10: the reason a bulk repricing gave, and the repricing it came from.
    note: string | null;
    batchId: string | null;
    createdAt: string;
    decidedAt: string | null;
    unit: {
        id: string; number: string; price: number; status: string;
        project: { id: string; name: string };
        block: { id: string; name: string };
    };
    requestedBy: { id: string; fullName: string } | null;
    decidedBy: { id: string; fullName: string } | null;
};

export async function getUnitPriceRequests(params: {status?: UnitPriceRequestStatus; page?: number; limit?: number}) {
    const response = await api.get<PaginatedResponse<UnitPriceRequest>>("/unit-price-requests", {params});
    return response.data;
}

export async function approveUnitPriceRequest(id: string) {
    const response = await api.post<UnitPriceRequest>(`/unit-price-requests/${id}/approve`);
    return response.data;
}

export async function rejectUnitPriceRequest(id: string, reason: string) {
    const response = await api.post<UnitPriceRequest>(`/unit-price-requests/${id}/reject`, {reason});
    return response.data;
}

/** The change as a share of the old price: −50 for a price cut in half. */
export function priceChangePercent(from: number, to: number) {
    if (!from) return 0;
    return Math.round(((to - from) / from) * 1000) / 10;
}

/** G10: one change in a unit's list price that took effect. */
export type UnitPriceHistoryEntry = {
    id: string;
    fromPrice: number;
    toPrice: number;
    effectiveAt: string;
    note: string | null;
    batchId: string | null;
    requestedBy: { id: string; fullName: string } | null;
    decidedBy: { id: string; fullName: string } | null;
};

export async function getUnitPriceHistory(unitId: string) {
    const response = await api.get<UnitPriceHistoryEntry[]>(`/units/${unitId}/price-history`);
    return response.data;
}

export const REPRICE_MODES = ["PERCENT", "AMOUNT", "PER_SQM_DELTA", "PER_SQM_SET"] as const;
export type RepriceMode = (typeof REPRICE_MODES)[number];
export const REPRICE_ROUNDING_STEPS = [0.01, 1, 10, 100, 1000] as const;

export type RepricePayload = {
    blockIds?: string[];
    floorFrom?: number;
    floorTo?: number;
    types?: string[];
    rooms?: number[];
    mode: RepriceMode;
    value: number;
    rounding?: number;
    note?: string;
};

export type RepriceItem = {
    unitId: string;
    number: string;
    block: string;
    floor: number;
    type: string;
    rooms: number | null;
    area: number;
    status: string;
    currentPrice: number;
    newPrice: number;
    outcome: "change" | "unchanged" | "skipped";
    skipReason?: "underDeal" | "invalidPrice" | "changed";
};

export type RepriceResult = {
    preview: boolean;
    batchId: string | null;
    needsApproval: boolean;
    summary: {
        matched: number;
        toChange: number;
        unchanged: number;
        skipped: number;
        applied: number;
        requested: number;
        totalBefore: number;
        totalAfter: number;
    };
    items: RepriceItem[];
};

export async function repriceUnits(projectId: string, payload: RepricePayload, preview: boolean) {
    const response = await api.post<RepriceResult>(`/projects/${projectId}/units/reprice`, payload, {
        params: preview ? {preview: "true"} : undefined,
    });
    return response.data;
}

export async function approveUnitPriceBatch(batchId: string) {
    const response = await api.post<{decided: number}>(`/unit-price-requests/batches/${batchId}/approve`);
    return response.data;
}

export async function rejectUnitPriceBatch(batchId: string, reason: string) {
    const response = await api.post<{decided: number}>(`/unit-price-requests/batches/${batchId}/reject`, {reason});
    return response.data;
}
