import type {DealDetails} from "@/features/deals/api/deals.api";
import {addMonths, buildPaymentPlan} from "@/features/units/utils/payment-plan";

/** Kept in sync with MAX_INSTALLMENTS in the API's generate-payment-schedule.dto.ts. */
export const MAX_PAYMENTS = 360;

export type ScheduleDraftRow = {
    /** Stable across sorting, for React keys. */
    id: number;
    /** YYYY-MM-DD */
    dueDay: string;
    amount: number;
    /** Set by hand (or the first payment): spreading the balance leaves it alone. */
    fixed: boolean;
    /** Already received on it. */
    paid: number;
    /** The saved installment it started from; none for a new one. */
    saved?: { id: string; dueDay: string; amount: number };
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
    }).rows.map((row) => ({dueDay: row.dueDay, amount: row.amount, fixed: false, paid: 0}));
    const rows = first > 0 ? [{dueDay: terms.firstDay, amount: first, fixed: true, paid: 0}, ...rest] : rest;
    return sortDraft(rows.map((row, id) => ({...row, id})));
}

/** The installments of a saved schedule that can still change; the paid ones can't. */
export function draftFromSchedule(schedule: DealDetails["paymentSchedules"]): ScheduleDraftRow[] {
    return sortDraft(schedule.filter((s) => s.status !== "PAID").map((s, id) => {
        const dueDay = s.dueDate.slice(0, 10);
        return {id, dueDay, amount: s.amount, fixed: s.paidAmount > 0, paid: s.paidAmount, saved: {id: s.id, dueDay, amount: s.amount}};
    }));
}

/** By date: payments received are applied to the earliest installment first. */
export function sortDraft(rows: ScheduleDraftRow[]): ScheduleDraftRow[] {
    return [...rows].sort((a, b) => a.dueDay.localeCompare(b.dueDay));
}

/** What the rows leave uncovered; negative when they add up to too much. */
export function draftBalance(rows: ScheduleDraftRow[], total: number): number {
    return (cents(total) - rows.reduce((sum, row) => sum + cents(row.amount) - cents(row.paid), 0)) / 100;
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
        paid: 0,
    }];
}
