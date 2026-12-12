import {useState} from "react";
import {parseDate} from "@ark-ui/react";
import type {PaymentMethod, PaymentType} from "@/features/deals/api/deals.api";
import {companyToday} from "@/lib/company-day.ts";

/**
 * The record-payment dialog's state, kept on the page: the header, the
 * payments tab and the money-held banner each open it with their own
 * amount and type, while the method, date and reference carry over
 * between openings until a payment is saved.
 */
export function usePaymentForm(timeZone?: string | null) {
    const today = () => [parseDate(companyToday(timeZone))];
    const [open, setOpen] = useState(false);
    const [amount, setAmount] = useState(0);
    const [method, setMethod] = useState<PaymentMethod | "">("");
    const [type, setType] = useState<PaymentType | "">("");
    const [paidAt, setPaidAt] = useState(today);
    const [reference, setReference] = useState("");
    const [note, setNote] = useState("");

    return {
        open, setOpen,
        amount, setAmount,
        method, setMethod,
        type, setType,
        paidAt, setPaidAt,
        reference, setReference,
        note, setNote,
        /** Opens the dialog pre-filled with this amount and type. */
        openWith(preset: { amount: number; type: PaymentType }) {
            setAmount(preset.amount);
            setType(preset.type);
            setOpen(true);
        },
        /** After a saved payment: closed and empty, dated today. */
        reset() {
            setOpen(false);
            setAmount(0);
            setMethod("");
            setType("");
            setReference("");
            setNote("");
            setPaidAt(today());
        },
    };
}

export type PaymentForm = ReturnType<typeof usePaymentForm>;
