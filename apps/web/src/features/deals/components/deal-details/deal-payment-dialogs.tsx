import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {createListCollection, parseDate} from "@ark-ui/react";
import {useTranslation} from "react-i18next";
import {Button} from "@/components/ui/button";
import {Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader} from "@/components/ui/dialog";
import {Field, FieldDescription, FieldLabel} from "@/components/ui/field.tsx";
import {Input} from "@/components/ui/input";
import {NumberInput, NumberInputGroup, NumberInputInput} from "@/components/ui/number-input";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select.tsx";
import {Textarea} from "@/components/ui/textarea";
import type {DealDetails, PaymentMethod, PaymentType} from "@/features/deals/api/deals.api";
import type {DealActions} from "@/features/deals/hooks/use-deal-actions";
import type {PaymentForm} from "@/features/deals/hooks/use-payment-form.ts";
import type {DealMoney} from "@/features/deals/utils/deal-money.ts";
import {PAYMENT_METHOD_LABEL_KEYS, PAYMENT_TYPE_LABEL_KEYS} from "@/features/payments/utils/payment-labels.ts";
import {useCompanyFormatters} from "@/features/auth/hooks/use-company-formatters.ts";
import {useAuth} from "@/features/auth/hooks/use-auth.ts";
import {companyToday} from "@/lib/company-day.ts";
import {formatDate} from "@/utils/date-formatter.ts";
import {DealDatePicker} from "./deal-date-picker.tsx";
import {getExchangeRates} from "@/features/payments/api/payments.api.ts";
import {rateQuote} from "@/features/payments/utils/fx.ts";
import {formatMoneyIn} from "@/lib/i18n/formatters.ts";

interface GenerateScheduleDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    generateSchedule: DealActions["generateSchedule"];
}

export function GenerateScheduleDialog({ open, onOpenChange, generateSchedule }: GenerateScheduleDialogProps) {
    const { t } = useTranslation(["deals", "payments"]);
    const { user } = useAuth();
    const [installments, setInstallments] = useState(1);
    const [firstPaymentDate, setFirstPaymentDate] = useState(() => [parseDate(companyToday(user?.company?.timezone))]);
    const [intervalMonths, setIntervalMonths] = useState(1);
    return (
        <Dialog open={open} onOpenChange={(details) => onOpenChange(details.open)}>
            <DialogContent size="sm">
                <DialogHeader title={t("detailsPage.scheduleDialogTitle")}/>
                <DialogBody className="flex flex-col gap-3">
                    <Field>
                        <FieldLabel>{t("detailsPage.numberOfInstallments")}</FieldLabel>
                        <NumberInput
                            value={String(installments)}
                            min={1}
                            onValueChange={({ valueAsNumber }) => setInstallments(Number.isNaN(valueAsNumber) ? 1 : valueAsNumber)}
                        >
                            <NumberInputGroup><NumberInputInput /></NumberInputGroup>
                        </NumberInput>
                    </Field>
                    <Field>
                        <FieldLabel>{t("detailsPage.firstPaymentDate")}</FieldLabel>
                        <DealDatePicker value={firstPaymentDate} onValueChange={setFirstPaymentDate} />
                    </Field>
                    <Field>
                        <FieldLabel>{t("detailsPage.intervalMonths")}</FieldLabel>
                        <NumberInput
                            value={String(intervalMonths)}
                            min={1}
                            onValueChange={({ valueAsNumber }) => setIntervalMonths(Number.isNaN(valueAsNumber) ? 1 : valueAsNumber)}
                        >
                            <NumberInputGroup><NumberInputInput /></NumberInputGroup>
                        </NumberInput>
                    </Field>
                </DialogBody>
                <DialogFooter>
                    <Button variant="secondary" onClick={() => onOpenChange(false)}>{t("detailsPage.back")}</Button>
                    <Button
                        disabled={!installments || !firstPaymentDate || generateSchedule.isPending}
                        isLoading={generateSchedule.isPending}
                        onClick={() =>
                            generateSchedule.mutate(
                                { installments, firstPaymentDate: new Date(firstPaymentDate[0].toString()).toISOString(), intervalMonths },
                                { onSuccess: () => onOpenChange(false) },
                            )
                        }
                    >
                        {t("detailsPage.generate")}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

interface VoidPaymentDialogProps {
    /** The payment to void; the dialog is open while it is set. */
    target: DealDetails["payments"][number] | null;
    onClose: () => void;
    voidPayment: DealActions["voidPayment"];
}

/** Void a payment (FIN-3). Mount it with a fresh key per payment, so the reason starts empty. */
export function VoidPaymentDialog({ target, onClose, voidPayment }: VoidPaymentDialogProps) {
    const { t } = useTranslation(["deals", "payments"]);
    const { formatCurrency } = useCompanyFormatters();
    const [reason, setReason] = useState("");
    return (
        <Dialog open={target !== null} onOpenChange={({ open }) => { if (!open) onClose(); }}>
            <DialogContent size="sm">
                <DialogHeader
                    title={t("detailsPage.voidDialogTitle", { amount: target ? formatCurrency(target.amount) : "" })}
                    description={t("detailsPage.voidDialogDescription")}
                />
                <DialogBody className="flex flex-col gap-3">
                    <Field>
                        <FieldLabel>{t("detailsPage.voidReason")}</FieldLabel>
                        <Textarea
                            rows={3}
                            maxLength={500}
                            placeholder={t("detailsPage.voidReasonPlaceholder")}
                            value={reason}
                            onChange={(e) => setReason(e.target.value)}
                        />
                        <FieldDescription>{t("detailsPage.voidReasonHint")}</FieldDescription>
                    </Field>
                </DialogBody>
                <DialogFooter>
                    <Button variant="secondary" onClick={onClose}>{t("detailsPage.back")}</Button>
                    <Button
                        variant="destructive"
                        disabled={reason.trim().length < 5 || voidPayment.isPending}
                        isLoading={voidPayment.isPending}
                        onClick={() =>
                            target && voidPayment.mutate(
                                { paymentId: target.id, reason: reason.trim() },
                                { onSuccess: onClose },
                            )
                        }
                    >
                        {t("detailsPage.voidConfirm")}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

interface RecordPaymentDialogProps {
    form: PaymentForm;
    money: DealMoney;
    /** Cancelled or expired: only a refund can be recorded. */
    refundOnly: boolean;
    recordPayment: DealActions["recordPayment"];
}

export function RecordPaymentDialog({ form, money, refundOnly, recordPayment }: RecordPaymentDialogProps) {
    const { t, i18n } = useTranslation(["deals", "payments"]);
    const { formatCurrency } = useCompanyFormatters();
    const { user } = useAuth();
    const { nextInstallment } = money;
    const rates = useQuery({ queryKey: ["payment-exchange-rates"], queryFn: getExchangeRates, enabled: form.open, staleTime: 60_000 });
    const own = rates.data?.companyCurrency ?? user?.company?.currency ?? "KGS";
    const foreign = rates.data?.currencies ?? [];
    const quote = form.currency ? rateQuote(own, form.currency) : null;
    // A set-off: paid in goods, work or property at an agreed value, in the
    // company currency, with a note saying what was taken.
    const offset = form.method === "OFFSET";
    const offsetNoteMissing = offset && form.note.trim().length < 3;
    const currencyCollection = createListCollection({
        items: [{ label: own, value: "" }, ...foreign.map((c) => ({ label: c.code, value: c.code }))],
    });

    const methodCollection = createListCollection({
        items: Object.entries(PAYMENT_METHOD_LABEL_KEYS).map(([value, key]) => ({ label: t(key), value })),
    });
    const typeCollection = createListCollection({
        items: Object.entries(PAYMENT_TYPE_LABEL_KEYS)
            .filter(([value]) => !refundOnly || value === "REFUND")
            .map(([value, key]) => ({ label: t(key), value })),
    });

    return (
        <Dialog open={form.open} onOpenChange={({ open }) => form.setOpen(open)}>
            <DialogContent size="sm">
                <DialogHeader title={t(form.type === "REFUND" ? "detailsPage.refundDialogTitle" : "detailsPage.paymentDialogTitle")}/>
                <DialogBody className="flex flex-col gap-3">
                    {foreign.length > 0 && !offset && (
                        <Field>
                            <FieldLabel>{t("detailsPage.fx.currency")}</FieldLabel>
                            <Select
                                collection={currencyCollection}
                                value={[form.currency]}
                                onValueChange={({ value }) => {
                                    const code = value[0] ?? "";
                                    form.setCurrency(code, own, foreign.find((c) => c.code === code)?.lastRate ?? null);
                                }}
                            >
                                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                    {currencyCollection.items.map((item) => (
                                        <SelectItem key={item.value || "own"} item={item}>{item.label}</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </Field>
                    )}
                    {quote && (
                        <div className="grid grid-cols-2 gap-3">
                            <Field>
                                <FieldLabel>{t("detailsPage.fx.received", { currency: form.currency })}</FieldLabel>
                                <NumberInput
                                    value={String(form.received)}
                                    min={0}
                                    onValueChange={({ valueAsNumber }) => form.setReceived(Number.isNaN(valueAsNumber) ? 0 : valueAsNumber, own)}
                                >
                                    <NumberInputGroup><NumberInputInput /></NumberInputGroup>
                                </NumberInput>
                            </Field>
                            <Field>
                                <FieldLabel>{t("detailsPage.fx.rate", { base: quote.base, quote: quote.quote })}</FieldLabel>
                                <NumberInput
                                    value={String(form.rate)}
                                    min={0}
                                    formatOptions={{ maximumFractionDigits: 6 }}
                                    onValueChange={({ valueAsNumber }) => form.setRate(Number.isNaN(valueAsNumber) ? 0 : valueAsNumber, own)}
                                >
                                    <NumberInputGroup><NumberInputInput /></NumberInputGroup>
                                </NumberInput>
                            </Field>
                        </div>
                    )}
                    <Field>
                        <FieldLabel>{t(quote ? "detailsPage.fx.credited" : "detailsPage.amount", { currency: own })}</FieldLabel>
                        {quote ? (
                            <p className="rounded-md border bg-muted/40 px-3 py-2 text-sm font-medium tabular-nums">
                                {formatMoneyIn(form.amount, own)}
                            </p>
                        ) : (
                            <NumberInput
                                value={String(form.amount)}
                                min={0}
                                onValueChange={({ valueAsNumber }) => form.setAmount(Number.isNaN(valueAsNumber) ? 0 : valueAsNumber)}
                            >
                                <NumberInputGroup><NumberInputInput /></NumberInputGroup>
                            </NumberInput>
                        )}
                        <FieldDescription>
                            {form.type === "REFUND"
                                ? t("detailsPage.amountHintRefund", { paid: formatCurrency(money.totalPaid) })
                                : [
                                    t("detailsPage.amountHintRemaining", { remaining: formatCurrency(money.remaining) }),
                                    nextInstallment && t("detailsPage.amountHintNext", {
                                        amount: formatCurrency(money.nextInstallmentDue),
                                        date: formatDate(nextInstallment.dueDate, i18n.language).date,
                                    }),
                                ].filter(Boolean).join(" · ")}
                        </FieldDescription>
                    </Field>
                    <Field>
                        <FieldLabel>{t("detailsPage.paymentMethodLabel")}</FieldLabel>
                        <Select
                            collection={methodCollection}
                            value={form.method ? [form.method] : []}
                            onValueChange={({ value }) => {
                                const method = (value[0] as PaymentMethod) ?? "";
                                form.setMethod(method);
                                if (method === "OFFSET" && form.currency) form.setCurrency("", own, null);
                            }}
                        >
                            <SelectTrigger className="w-full"><SelectValue placeholder={t("detailsPage.selectMethod")} /></SelectTrigger>
                            <SelectContent>
                                {methodCollection.items.map((item) => (
                                    <SelectItem key={item.value} item={item}>{item.label}</SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </Field>
                    <Field>
                        <FieldLabel>{t("detailsPage.paymentTypeLabel")}</FieldLabel>
                        <Select
                            collection={typeCollection}
                            value={form.type ? [form.type] : []}
                            onValueChange={({ value }) => form.setType((value[0] as PaymentType) ?? "")}
                        >
                            <SelectTrigger className="w-full"><SelectValue placeholder={t("detailsPage.selectType")} /></SelectTrigger>
                            <SelectContent>
                                {typeCollection.items.map((item) => (
                                    <SelectItem key={item.value} item={item}>{item.label}</SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </Field>
                    <Field>
                        <FieldLabel>{t("detailsPage.paymentDate")}</FieldLabel>
                        {/* Only money already received: the API refuses later dates. */}
                        <DealDatePicker
                            value={form.paidAt}
                            onValueChange={form.setPaidAt}
                            max={parseDate(companyToday(user?.company?.timezone))}
                        />
                    </Field>
                    <Field>
                        <FieldLabel>{t("detailsPage.reference")}</FieldLabel>
                        <Input placeholder={t("detailsPage.referencePlaceholder")} value={form.reference} onChange={(e) => form.setReference(e.target.value)} />
                    </Field>
                    <Field required={offset}>
                        <FieldLabel>{t(offset ? "detailsPage.offset.noteLabel" : "detailsPage.paymentNote")}</FieldLabel>
                        <Textarea
                            rows={2}
                            maxLength={2000}
                            placeholder={t(offset ? "detailsPage.offset.notePlaceholder" : "detailsPage.paymentNotePlaceholder")}
                            value={form.note}
                            onChange={(e) => form.setNote(e.target.value)}
                        />
                        {offset && <FieldDescription>{t("detailsPage.offset.hint")}</FieldDescription>}
                    </Field>
                </DialogBody>
                <DialogFooter>
                    <Button variant="secondary" onClick={() => form.setOpen(false)}>{t("detailsPage.back")}</Button>
                    <Button
                        disabled={!form.amount || (quote !== null && (!form.received || !form.rate)) || !form.method || !form.type || !form.paidAt || offsetNoteMissing || recordPayment.isPending}
                        isLoading={recordPayment.isPending}
                        onClick={() =>
                            recordPayment.mutate(
                                {
                                    amount: form.amount,
                                    paymentMethod: form.method as PaymentMethod,
                                    paymentType: form.type as PaymentType,
                                    paidAt: new Date(form.paidAt[0].toString()).toISOString(),
                                    reference: form.reference || undefined,
                                    note: form.note.trim() || undefined,
                                    ...(quote && { receivedCurrency: form.currency, receivedAmount: form.received }),
                                },
                                { onSuccess: form.reset },
                            )
                        }
                    >
                        {t("detailsPage.record")}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
