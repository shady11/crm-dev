import {memo, type ReactNode, useCallback} from "react";
import {TrashIcon} from "@phosphor-icons/react";
import {useTranslation} from "react-i18next";
import {DateField} from "@/components/shared/date-field.tsx";
import {Button} from "@/components/ui/button";
import {DialogBody, DialogFooter} from "@/components/ui/dialog";
import {Field, FieldDescription, FieldLabel} from "@/components/ui/field.tsx";
import {PlusIcon} from "@/components/ui/line-icons.tsx";
import {NumberInput, NumberInputGroup, NumberInputInput} from "@/components/ui/number-input";
import {useCompanyFormatters} from "@/features/auth/hooks/use-company-formatters.ts";
import {
    appendRow,
    draftBalance,
    MAX_PAYMENTS,
    type ScheduleDraftRow,
    sortDraft,
    spreadBalance
} from "@/features/deals/utils/schedule-draft.ts";
import {cn} from "@/lib/utils";

const round2 = (value: number) => Math.round(value * 100) / 100;

interface ScheduleEditorProps {
    rows: ScheduleDraftRow[];
    /** What is left to pay: the rows have to cover exactly this. */
    total: number;
    today: string;
    /** Between the last payment and one added after it. */
    intervalMonths: number;
    /** Stable, so typing in one row doesn't redraw the others. */
    onEdit: (change: (rows: ScheduleDraftRow[]) => ScheduleDraftRow[]) => void;
    /** Numbers the list from here on, after payments that can't be changed. */
    firstOrder?: number;
    submitLabel: string;
    canSubmit?: boolean;
    isPending: boolean;
    onSubmit: () => void;
    onClose: () => void;
    /** Shown above the list. */
    children: ReactNode;
}

/** The body and footer of the schedule dialogs: the payments one by one, and whether they add up. */
export function ScheduleEditor({ rows, total, today, intervalMonths, onEdit, firstOrder = 1, submitLabel, canSubmit = true, isPending, onSubmit, onClose, children }: ScheduleEditorProps) {
    const { t } = useTranslation("deals");
    const { formatCurrency } = useCompanyFormatters();

    const setAmount = useCallback((id: number, amount: number) =>
        onEdit((all) => all.map((row) => (row.id === id ? { ...row, amount, fixed: true } : row))), [onEdit]);
    const setDay = useCallback((id: number, dueDay: string) =>
        onEdit((all) => sortDraft(all.map((row) => (row.id === id ? { ...row, dueDay } : row)))), [onEdit]);
    const remove = useCallback((id: number) => onEdit((all) => all.filter((row) => row.id !== id)), [onEdit]);

    const balance = draftBalance(rows, total);
    const spread = balance !== 0 ? spreadBalance(rows, total) : null;
    // One that was saved with this date is no news.
    const pastCount = rows.filter((row) => row.dueDay < today && row.dueDay !== row.saved?.dueDay).length;
    const valid = rows.length > 0 && rows.length <= MAX_PAYMENTS && balance === 0
        && rows.every((row) => row.amount > 0 && row.amount >= row.paid);

    return (
        <>
            <DialogBody className="flex flex-col gap-5">
                {children}

                <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-3">
                        <p className="text-sm font-medium">{t("scheduleForm.payments", { count: rows.length })}</p>
                        <Button
                            variant="secondary"
                            size="xs"
                            disabled={rows.length >= MAX_PAYMENTS}
                            onClick={() => onEdit((all) => appendRow(all, total, intervalMonths, today))}
                        >
                            <PlusIcon />
                            {t("scheduleForm.addPayment")}
                        </Button>
                    </div>
                    <ol className="flex flex-col gap-2">
                        {rows.map((row, i) => (
                            <PaymentRow key={row.id} row={row} order={firstOrder + i} onAmount={setAmount} onDay={setDay} onRemove={remove} />
                        ))}
                    </ol>
                    {pastCount > 0 && <FieldDescription>{t("scheduleForm.pastDates", { count: pastCount })}</FieldDescription>}
                </div>
            </DialogBody>

            <DialogFooter className="flex-col gap-3 sm:flex-col">
                {balance !== 0 && (
                    <ScheduleNotice
                        action={spread ? t("scheduleForm.spread") : undefined}
                        onAction={() => spread && onEdit(() => spread)}
                    >
                        {t(balance > 0 ? "scheduleForm.short" : "scheduleForm.over", { amount: formatCurrency(Math.abs(balance)) })}
                    </ScheduleNotice>
                )}
                <div className="flex w-full justify-end gap-2">
                    <Button variant="secondary" onClick={onClose}>{t("detailsPage.back")}</Button>
                    <Button
                        disabled={!valid || !canSubmit || isPending}
                        isLoading={isPending}
                        onClick={onSubmit}
                    >
                        {submitLabel}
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
    const { formatCurrency } = useCompanyFormatters();
    return (
        <li className="grid grid-cols-[1.5rem_minmax(0,1fr)_minmax(0,1.15fr)_auto] items-center gap-1.5 sm:grid-cols-[1.75rem_minmax(0,1fr)_minmax(0,1fr)_auto] sm:gap-2">
            <span className="text-sm text-muted-foreground tabular-nums">{order}</span>
            {/* On a phone the whole date fits only without the calendar icon. */}
            <DateField className="max-sm:[&_svg]:hidden" value={row.dueDay} onChange={(day) => day && onDay(row.id, day)} />
            <AmountInput
                label={t("scheduleForm.amountOf", { order })}
                value={row.amount}
                onChange={(amount) => onAmount(row.id, amount)}
            />
            {/* Money is already on it: it can move or shrink, not go. */}
            <Button variant="ghost" size="icon-sm" disabled={row.paid > 0} aria-label={t("scheduleForm.removePayment", { order })} onClick={() => onRemove(row.id)}>
                <TrashIcon />
            </Button>
            {row.paid > 0 && (
                <p className={cn("col-start-3 text-xs", row.amount < row.paid ? "text-destructive" : "text-muted-foreground")}>
                    {t(row.amount < row.paid ? "scheduleForm.belowPaid" : "scheduleForm.paidOnIt", { amount: formatCurrency(row.paid) })}
                </p>
            )}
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

export function NumberField({ label, ...input }: AmountInputProps & { label: string }) {
    return (
        <Field>
            <FieldLabel>{label}</FieldLabel>
            <AmountInput {...input} />
        </Field>
    );
}

export function ScheduleTotals({ salePrice, paid, toSchedule }: { salePrice: number; paid: number; toSchedule: number }) {
    const { t } = useTranslation("deals");
    const { formatCurrency } = useCompanyFormatters();
    return (
        <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
            <Total label={t("scheduleForm.price")} value={formatCurrency(salePrice)} />
            <Total label={t("scheduleForm.paid")} value={formatCurrency(paid)} />
            <Total label={t("scheduleForm.toSchedule")} value={formatCurrency(toSchedule)} />
        </dl>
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

export function ScheduleNotice({ children, action, onAction }: { children: string; action?: string; onAction: () => void }) {
    return (
        <div role="status" className="flex w-full flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-400 px-3 py-2 text-sm">
            <span>{children}</span>
            {action && <Button variant="secondary" size="xs" onClick={onAction}>{action}</Button>}
        </div>
    );
}
