import {useState} from "react";
import {parseDate} from "@ark-ui/react";
import type {PaymentMethod, PaymentType} from "@/features/deals/api/deals.api";
import {companyToday} from "@/lib/company-day.ts";
import {creditedAmount, quotedFromStored, rateQuote, receivedFor} from "@/features/payments/utils/fx.ts";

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
    // FX: "" is the company's own currency. In another one, `amount` is
    // derived from what was handed over and the rate, as quoted on screen.
    const [currency, setCurrencyState] = useState("");
    const [received, setReceivedState] = useState(0);
    const [rate, setRateState] = useState(0);

    return {
        open, setOpen,
        amount, setAmount,
        method, setMethod,
        type, setType,
        paidAt, setPaidAt,
        reference, setReference,
        note, setNote,
        currency, received, rate,
        /**
         * Switch the currency handed over. The amount already in the form
         * (an installment, say) stays what is credited, and what to hand
         * over is worked out from the rate last used for that currency.
         */
        setCurrency(code: string, own: string, lastRate: number | null) {
            setCurrencyState(code);
            if (!code) {
                setReceivedState(0);
                setRateState(0);
                return;
            }
            const q = rateQuote(own, code);
            const quoted = quotedFromStored(lastRate ?? 0, q);
            setRateState(quoted);
            setReceivedState(receivedFor(amount, quoted, q));
        },
        setReceived(value: number, own: string) {
            setReceivedState(value);
            setAmount(creditedAmount(value, rate, rateQuote(own, currency)));
        },
        setRate(value: number, own: string) {
            setRateState(value);
            setAmount(creditedAmount(received, value, rateQuote(own, currency)));
        },
        /** Opens the dialog pre-filled with this amount and type. */
        openWith(preset: { amount: number; type: PaymentType }) {
            setAmount(preset.amount);
            setType(preset.type);
            setCurrencyState("");
            setReceivedState(0);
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
            setCurrencyState("");
            setReceivedState(0);
            setPaidAt(today());
        },
    };
}

export type PaymentForm = ReturnType<typeof usePaymentForm>;
