/** The co-buyers dialog's rows, and the checks the API would make anyway. */
export type CoBuyerDraft = {
    clientId: string;
    fullName: string;
    /** Text as typed, so "" and "12," can sit in the input. */
    share: string;
};

export type CoBuyersError = "sharesTooHigh" | "shareInvalid" | null;

const parseShare = (value: string) => Number(value.replace(",", ".").trim());

/** What the main buyer keeps in shared ownership, or null if a share doesn't parse. */
export function mainBuyerShare(rows: CoBuyerDraft[]): number | null {
    let sum = 0;
    for (const row of rows) {
        const share = parseShare(row.share);
        if (!Number.isFinite(share) || row.share.trim() === "") return null;
        sum += share;
    }
    return Math.round((100 - sum) * 100) / 100;
}

export function coBuyersError(rows: CoBuyerDraft[], shared: boolean): CoBuyersError {
    if (!shared || rows.length === 0) return null;
    for (const row of rows) {
        const share = parseShare(row.share);
        if (row.share.trim() === "" || !Number.isFinite(share) || share <= 0 || share >= 100) return "shareInvalid";
    }
    const main = mainBuyerShare(rows);
    return main == null || main <= 0 ? "sharesTooHigh" : null;
}

export function coBuyersPayload(rows: CoBuyerDraft[], shared: boolean) {
    return {
        coBuyers: rows.map((row) => ({
            clientId: row.clientId,
            sharePercent: shared ? Math.round(parseShare(row.share) * 100) / 100 : null,
        })),
    };
}

/** Equal shares for everyone, the main buyer included, to start from. */
export function equalShares(rows: CoBuyerDraft[]): CoBuyerDraft[] {
    const each = Math.floor((100 / (rows.length + 1)) * 100) / 100;
    return rows.map((row) => ({...row, share: String(each)}));
}
