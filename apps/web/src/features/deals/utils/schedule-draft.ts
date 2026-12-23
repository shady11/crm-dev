import {addMonths, buildPaymentPlan} from "@/features/units/utils/payment-plan";

export type ScheduleDraftRow = {
    /** Stable across sorting, for React keys. */
    id: number;
    /** YYYY-MM-DD */
    dueDay: string;
    amount: number;
    /** Set by hand (or the first payment): spreading the balance leaves it alone. */
    fixed: boolean;
};

export type ScheduleTerms = {
    /** What is left to pay on the deal: the schedule covers exactly this. */
    total: number;
    /** 0 when there is no separate first payment. */
    firstAmount: number;
    firstDay: string;
    installments: number;
    startDay: string;
    intervalMonths: number;
};

const cents = (amount: number) => Math.round(amount * 100);

/** The first payment, if there is one, then the rest in equal installments. */
export function draftSchedule(terms: ScheduleTerms): ScheduleDraftRow[] {
    const first = Math.min(Math.max(cents(terms.firstAmount), 0), cents(terms.total)) / 100;
    const rest = buildPaymentPlan({
        price: (cents(terms.total) - cents(first)) / 100,
        downPaymentPercent: 0,
        installments: terms.installments,
        intervalMonths: terms.intervalMonths,
        firstPaymentDay: terms.startDay,
    }).rows.map((row) => ({dueDay: row.dueDay, amount: row.amount, fixed: false}));
    const rows = first > 0 ? [{dueDay: terms.firstDay, amount: first, fixed: true}, ...rest] : rest;
    return sortDraft(rows.map((row, id) => ({...row, id})));
}

/** By date: payments received are applied to the earliest installment first. */
export function sortDraft(rows: ScheduleDraftRow[]): ScheduleDraftRow[] {
    return [...rows].sort((a, b) => a.dueDay.localeCompare(b.dueDay));
}

/** What the rows leave uncovered; negative when they add up to too much. */
export function draftBalance(rows: ScheduleDraftRow[], total: number): number {
    return (cents(total) - rows.reduce((sum, row) => sum + cents(row.amount), 0)) / 100;
}

/**
 * Splits what the fixed rows leave equally across the others, the last one
 * taking the rounding. Null when there is nothing to split or no row to take it.
 */
export function spreadBalance(rows: ScheduleDraftRow[], total: number): ScheduleDraftRow[] | null {
    const open = rows.filter((row) => !row.fixed);
    const left = cents(draftBalance(rows.filter((row) => row.fixed), total));
    if (open.length === 0 || left < open.length) return null;
    const base = Math.floor(left / open.length);
    const lastId = open[open.length - 1].id;
    return rows.map((row) => {
        if (row.fixed) return row;
        const amount = row.id === lastId ? left - base * (open.length - 1) : base;
        return {...row, amount: amount / 100};
    });
}

/** One more payment after the last, for whatever is still uncovered. */
export function appendRow(rows: ScheduleDraftRow[], total: number, intervalMonths: number, today: string): ScheduleDraftRow[] {
    const last = rows[rows.length - 1];
    return [...rows, {
        id: Math.max(-1, ...rows.map((row) => row.id)) + 1,
        dueDay: last ? addMonths(last.dueDay, intervalMonths) : today,
        amount: Math.max(draftBalance(rows, total), 0),
        fixed: false,
    }];
}
