import {useCallback, useState} from "react";
import {useTranslation} from "react-i18next";
import {DateField} from "@/components/shared/date-field.tsx";
import {Dialog, DialogContent, DialogHeader} from "@/components/ui/dialog";
import {Field, FieldLabel} from "@/components/ui/field.tsx";
import {useAuth} from "@/features/auth/hooks/use-auth.ts";
import type {DealActions} from "@/features/deals/hooks/use-deal-actions";
import type {DealMoney} from "@/features/deals/utils/deal-money.ts";
import {draftSchedule, MAX_PAYMENTS, type ScheduleDraftRow} from "@/features/deals/utils/schedule-draft.ts";
import {addMonths} from "@/features/units/utils/payment-plan.ts";
import {companyToday} from "@/lib/company-day.ts";
import {NumberField, ScheduleEditor, ScheduleNotice, ScheduleTotals} from "./schedule-editor.tsx";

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

    return (
        <ScheduleEditor
            rows={rows}
            total={total}
            today={today}
            intervalMonths={terms.intervalMonths}
            onEdit={editRows}
            submitLabel={t("detailsPage.generate")}
            isPending={generateSchedule.isPending}
            onSubmit={() =>
                generateSchedule.mutate(
                    { rows: rows.map(({ dueDay, amount }) => ({ dueDate: dueDay, amount })) },
                    { onSuccess: onClose },
                )
            }
            onClose={onClose}
        >
            <ScheduleTotals salePrice={salePrice} paid={money.totalPaid} toSchedule={total} />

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
                <ScheduleNotice action={t("scheduleForm.rebuild")} onAction={rebuild}>{t("scheduleForm.termsChanged")}</ScheduleNotice>
            )}
        </ScheduleEditor>
    );
}
