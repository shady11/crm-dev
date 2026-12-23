import {memo, useCallback, useState} from "react";
import {TrashIcon} from "@phosphor-icons/react";
import {useTranslation} from "react-i18next";
import {DateField} from "@/components/shared/date-field.tsx";
import {Button} from "@/components/ui/button";
import {Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader} from "@/components/ui/dialog";
import {Field, FieldDescription, FieldLabel} from "@/components/ui/field.tsx";
import {PlusIcon} from "@/components/ui/line-icons.tsx";
import {NumberInput, NumberInputGroup, NumberInputInput} from "@/components/ui/number-input";
import {useAuth} from "@/features/auth/hooks/use-auth.ts";
import {useCompanyFormatters} from "@/features/auth/hooks/use-company-formatters.ts";
import type {DealActions} from "@/features/deals/hooks/use-deal-actions";
import type {DealMoney} from "@/features/deals/utils/deal-money.ts";
import {
    appendRow,
    draftBalance,
    draftSchedule,
    type ScheduleDraftRow,
    sortDraft,
    spreadBalance
} from "@/features/deals/utils/schedule-draft.ts";
import {addMonths} from "@/features/units/utils/payment-plan.ts";
import {companyToday} from "@/lib/company-day.ts";

/** Kept in sync with MAX_INSTALLMENTS in the API's generate-payment-schedule.dto.ts. */
const MAX_PAYMENTS = 360;
const DEFAULT_INSTALLMENTS = 12;

const round2 = (value: number) => Math.round(value * 100) / 100;

interface GenerateScheduleDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    salePrice: number;
    money: DealMoney;
    generateSchedule: DealActions["generateSchedule"];
}

export function GenerateScheduleDialog({ open, onOpenChange, ...form }: GenerateScheduleDialogProps) {
    const { t } = useTranslation("deals");
    return (
        <Dialog open={open} onOpenChange={(details) => onOpenChange(details.open)}>
            <DialogContent size="xl">
                <DialogHeader title={t("detailsPage.scheduleDialogTitle")} description={t("scheduleForm.description")} />
                {/* Unmounted with the dialog, so each opening starts afresh. */}
                <ScheduleForm {...form} onClose={() => onOpenChange(false)} />
            </DialogContent>
        </Dialog>
    );
}

/**
 * The terms on top fill the list of payments below, and every payment can
 * then be changed on its own. The list is what gets saved, and it has to add
 * up to what is left to pay.
 */
function ScheduleForm({ salePrice, money, generateSchedule, onClose }: Pick<GenerateScheduleDialogProps, "salePrice" | "money" | "generateSchedule"> & { onClose: () => void }) {
    const { t } = useTranslation("deals");
    const { user } = useAuth();
    const { formatCurrency } = useCompanyFormatters();
    const today = companyToday(user?.company?.timezone);
    const total = round2(money.remaining);

    const [terms, setTerms] = useState({
        firstAmount: 0,
        firstDay: today,
        installments: DEFAULT_INSTALLMENTS,
        // Empty until picked: follows the first payment.
        startDay: "",
        intervalMonths: 1,
    });
    const hasFirst = terms.firstAmount > 0;
    const startDay = (from: typeof terms) =>
        from.startDay || (from.firstAmount > 0 ? addMonths(from.firstDay, from.intervalMonths) : today);
    const build = (from: typeof terms) => draftSchedule({ ...from, total, startDay: startDay(from) });

    const [rows, setRows] = useState<ScheduleDraftRow[]>(() => build(terms));
    // Changed by hand: new terms no longer overwrite the list by themselves.
    const [edited, setEdited] = useState(false);
    const [termsChanged, setTermsChanged] = useState(false);

    const changeTerms = (change: Partial<typeof terms>) => {
        const next = { ...terms, ...change };
        setTerms(next);
        if (edited) setTermsChanged(true);
        else setRows(build(next));
    };
    const rebuild = () => {
        setRows(build(terms));
        setEdited(false);
        setTermsChanged(false);
    };

    const editRows = useCallback((change: (rows: ScheduleDraftRow[]) => ScheduleDraftRow[]) => {
        setRows(change);
        setEdited(true);
    }, []);
    const setAmount = useCallback((id: number, amount: number) =>
        editRows((all) => all.map((row) => (row.id === id ? { ...row, amount, fixed: true } : row))), [editRows]);
    const setDay = useCallback((id: number, dueDay: string) =>
        editRows((all) => sortDraft(all.map((row) => (row.id === id ? { ...row, dueDay } : row)))), [editRows]);
    const remove = useCallback((id: number) => editRows((all) => all.filter((row) => row.id !== id)), [editRows]);

    const balance = draftBalance(rows, total);
    const spread = balance !== 0 ? spreadBalance(rows, total) : null;
    const pastCount = rows.filter((row) => row.dueDay < today).length;
    const valid = rows.length > 0 && rows.length <= MAX_PAYMENTS && balance === 0 && rows.every((row) => row.amount > 0);

    return (
        <>
            <DialogBody className="flex flex-col gap-5">
                <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
                    <Total label={t("scheduleForm.price")} value={formatCurrency(salePrice)} />
                    <Total label={t("scheduleForm.paid")} value={formatCurrency(money.totalPaid)} />
                    <Total label={t("scheduleForm.toSchedule")} value={formatCurrency(total)} />
                </dl>

                <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-3">
                    <NumberField
                        label={t("scheduleForm.firstAmount")}
                        value={terms.firstAmount}
                        max={total}
                        onChange={(firstAmount) => changeTerms({ firstAmount })}
                    />
                    <NumberField
                        label={t("scheduleForm.firstPercent")}
                        value={round2((terms.firstAmount / salePrice) * 100)}
                        max={100}
                        onChange={(percent) => changeTerms({ firstAmount: Math.min(round2((salePrice * percent) / 100), total) })}
                    />
                    <Field disabled={!hasFirst}>
                        <FieldLabel>{t("scheduleForm.firstDay")}</FieldLabel>
                        <DateField value={terms.firstDay} disabled={!hasFirst} onChange={(day) => day && changeTerms({ firstDay: day })} />
                    </Field>
                    <NumberField
                        label={t(hasFirst ? "scheduleForm.otherInstallments" : "detailsPage.numberOfInstallments")}
                        value={terms.installments}
                        min={1}
                        max={MAX_PAYMENTS - 1}
                        whole
                        onChange={(installments) => changeTerms({ installments })}
                    />
                    <NumberField
                        label={t("scheduleForm.interval")}
                        value={terms.intervalMonths}
                        min={1}
                        max={120}
                        whole
                        onChange={(intervalMonths) => changeTerms({ intervalMonths })}
                    />
                    <Field>
                        <FieldLabel>{t(hasFirst ? "scheduleForm.otherStart" : "scheduleForm.start")}</FieldLabel>
                        <DateField value={startDay(terms)} onChange={(day) => day && changeTerms({ startDay: day })} />
                    </Field>
                </div>
                {termsChanged && (
                    <Notice action={t("scheduleForm.rebuild")} onAction={rebuild}>{t("scheduleForm.termsChanged")}</Notice>
                )}

                <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-3">
                        <p className="text-sm font-medium">{t("scheduleForm.payments", { count: rows.length })}</p>
                        <Button
                            variant="secondary"
                            size="xs"
                            disabled={rows.length >= MAX_PAYMENTS}
                            onClick={() => editRows((all) => appendRow(all, total, terms.intervalMonths, today))}
                        >
                            <PlusIcon />
                            {t("scheduleForm.addPayment")}
                        </Button>
                    </div>
                    <ol className="flex flex-col gap-2">
                        {rows.map((row, i) => (
                            <PaymentRow key={row.id} row={row} order={i + 1} onAmount={setAmount} onDay={setDay} onRemove={remove} />
                        ))}
                    </ol>
                    {pastCount > 0 && <FieldDescription>{t("scheduleForm.pastDates", { count: pastCount })}</FieldDescription>}
                </div>
            </DialogBody>

            <DialogFooter className="flex-col gap-3 sm:flex-col">
                {balance !== 0 && (
                    <Notice
                        action={spread ? t("scheduleForm.spread") : undefined}
                        onAction={() => spread && editRows(() => spread)}
                    >
                        {t(balance > 0 ? "scheduleForm.short" : "scheduleForm.over", { amount: formatCurrency(Math.abs(balance)) })}
                    </Notice>
                )}
                <div className="flex w-full justify-end gap-2">
                    <Button variant="secondary" onClick={onClose}>{t("detailsPage.back")}</Button>
                    <Button
                        disabled={!valid || generateSchedule.isPending}
                        isLoading={generateSchedule.isPending}
                        onClick={() =>
                            generateSchedule.mutate(
                                { rows: rows.map(({ dueDay, amount }) => ({ dueDate: dueDay, amount })) },
                                { onSuccess: onClose },
                            )
                        }
                    >
                        {t("detailsPage.generate")}
                    </Button>
                </div>
            </DialogFooter>
        </>
    );
}

interface PaymentRowProps {
    row: ScheduleDraftRow;
    order: number;
    onAmount: (id: number, amount: number) => void;
    onDay: (id: number, day: string) => void;
    onRemove: (id: number) => void;
}

/** Memoised: a long schedule has a calendar and a number field per payment. */
const PaymentRow = memo(function PaymentRow({ row, order, onAmount, onDay, onRemove }: PaymentRowProps) {
    const { t } = useTranslation("deals");
    return (
        <li className="grid grid-cols-[1.75rem_minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2">
            <span className="text-sm text-muted-foreground tabular-nums">{order}</span>
            {/* On a phone the whole date fits only without the calendar icon. */}
            <DateField className="max-sm:[&_svg]:hidden" value={row.dueDay} onChange={(day) => day && onDay(row.id, day)} />
            <AmountInput
                label={t("scheduleForm.amountOf", { order })}
                value={row.amount}
                onChange={(amount) => onAmount(row.id, amount)}
            />
            <Button variant="ghost" size="icon-sm" aria-label={t("scheduleForm.removePayment", { order })} onClick={() => onRemove(row.id)}>
                <TrashIcon />
            </Button>
        </li>
    );
});

interface AmountInputProps {
    value: number;
    onChange: (value: number) => void;
    label?: string;
    min?: number;
    max?: number;
    whole?: boolean;
}

function AmountInput({ value, onChange, label, min = 0, max, whole = false }: AmountInputProps) {
    return (
        <NumberInput
            value={String(value)}
            min={min}
            max={max}
            formatOptions={{ maximumFractionDigits: whole ? 0 : 2 }}
            onValueChange={({ valueAsNumber }) => {
                const next = Number.isNaN(valueAsNumber) ? min : Math.min(Math.max(valueAsNumber, min), max ?? Infinity);
                const rounded = whole ? Math.round(next) : round2(next);
                // Also fires when the value is set from outside or only reformatted.
                if (rounded !== value) onChange(rounded);
            }}
        >
            <NumberInputGroup><NumberInputInput aria-label={label} /></NumberInputGroup>
        </NumberInput>
    );
}

function NumberField({ label, ...input }: AmountInputProps & { label: string }) {
    return (
        <Field>
            <FieldLabel>{label}</FieldLabel>
            <AmountInput {...input} />
        </Field>
    );
}

function Total({ label, value }: { label: string; value: string }) {
    return (
        <div>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="font-medium tabular-nums">{value}</dd>
        </div>
    );
}

function Notice({ children, action, onAction }: { children: string; action?: string; onAction: () => void }) {
    return (
        <div role="status" className="flex w-full flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-400 px-3 py-2 text-sm">
            <span>{children}</span>
            {action && <Button variant="secondary" size="xs" onClick={onAction}>{action}</Button>}
        </div>
    );
}
