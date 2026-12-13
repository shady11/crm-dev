import {api} from "@/lib/api";
import type {DealStatus} from "@/features/deals/types/deal.types";
import type {PaymentMethod, PaymentType} from "@/features/deals/api/deals.api";
import type {Document} from "@/features/documents/api/documents.api";

export type PaymentRegisterFilters = {
    /** Calendar days, both inclusive, as YYYY-MM-DD. */
    from?: string;
    to?: string;
    paymentMethod?: PaymentMethod;
    paymentType?: PaymentType;
    branchId?: string;
    projectId?: string;
    search?: string;
};

export type PaymentRegisterItem = {
    id: string;
    paidAt: string;
    /** Signed: a refund is negative. */
    amount: number;
    paymentMethod: PaymentMethod;
    paymentType: PaymentType;
    reference: string | null;
    note: string | null;
    /** R-YYYY-NNNN; null for a refund. */
    receiptNumber: string | null;
    /** FX: what was handed over in another currency; null for a plain payment. */
    receivedAmount: number | null;
    receivedCurrency: string | null;
    /** receivedCurrency units per one company-currency unit. */
    exchangeRate: number | null;
    recordedBy: {id: string; fullName: string} | null;
    deal: {id: string; dealNumber: string; status: DealStatus};
    client: {id: string; fullName: string};
    unitNumber: string;
    blockName: string | null;
    projectName: string;
    branchName: string | null;
};

export type PaymentRegisterTotals = {
    count: number;
    received: number;
    refunded: number;
    net: number;
    /** Set-offs in the filter: paid in goods, work or property, so not in received or net. */
    offset?: number;
    byMethod: {method: PaymentMethod; amount: number}[];
    /** FX: per currency, what was physically received and what it was credited as. */
    byReceivedCurrency: {currency: string; receivedAmount: number; amount: number}[];
};

export type ExchangeRates = {
    companyCurrency: string;
    currencies: {code: string; label: string; lastRate: number | null; lastRateAt: string | null}[];
};

export async function getExchangeRates() {
    const response = await api.get<ExchangeRates>("/payments/exchange-rates");
    return response.data;
}

export type PaymentRegisterResponse = {
    items: PaymentRegisterItem[];
    meta: {page: number; limit: number; total: number; pages: number};
    totals: PaymentRegisterTotals;
};

export async function getPaymentRegister(filters: PaymentRegisterFilters & {page: number; limit: number}) {
    const response = await api.get<PaymentRegisterResponse>("/payments", {params: filters});
    return response.data;
}

export async function downloadPaymentsExport(filters: PaymentRegisterFilters) {
    const period = [filters.from, filters.to].filter(Boolean).join("_");
    await downloadXlsx("/payments/export", filters, `payments-${period || today()}.xlsx`);
}

export async function downloadReceivablesExport(filters: Pick<PaymentRegisterFilters, "branchId" | "projectId">) {
    await downloadXlsx("/payments/receivables/export", filters, `receivables-${today()}.xlsx`);
}

async function downloadXlsx(path: string, params: object, filename: string) {
    const response = await api.get<Blob>(path, {params, responseType: "blob"});
    const url = URL.createObjectURL(response.data);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
}

function today() {
    return new Date().toISOString().slice(0, 10);
}

/**
 * FIN-8: the payment's receipt, generated the first time and reused after
 * that. Returns the stored Document; the file comes from its download URL.
 */
export async function issueReceipt(dealId: string, paymentId: string) {
    const response = await api.post<Document>(`/deals/${dealId}/payments/${paymentId}/receipt`);
    return response.data;
}
