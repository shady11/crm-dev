import {useCallback, useState} from "react";
import {useTranslation} from "react-i18next";
import {Dialog, DialogContent, DialogHeader} from "@/components/ui/dialog";
import {useAuth} from "@/features/auth/hooks/use-auth.ts";
import type {DealDetails} from "@/features/deals/api/deals.api";
import type {DealActions} from "@/features/deals/hooks/use-deal-actions";
import type {DealMoney} from "@/features/deals/utils/deal-money.ts";
import {draftFromSchedule, type ScheduleDraftRow} from "@/features/deals/utils/schedule-draft.ts";
import {companyToday} from "@/lib/company-day.ts";
import {ScheduleEditor, ScheduleTotals} from "./schedule-editor.tsx";

interface EditScheduleDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    deal: DealDetails;
    money: DealMoney;
    updateSchedule: DealActions["updateSchedule"];
}

export function EditScheduleDialog({ open, onOpenChange, deal, ...form }: EditScheduleDialogProps) {
    const { t } = useTranslation("deals");
    return (
        <Dialog open={open} onOpenChange={(details) => onOpenChange(details.open)}>
            <DialogContent size="xl">
                <DialogHeader title={t("scheduleForm.editTitle")} description={t("scheduleForm.editDescription")} />
                {/* Starts over when the saved schedule changes underneath, by a payment or by someone else's edit. */}
                <EditScheduleForm
                    key={deal.paymentSchedules.map((s) => `${s.id}:${s.dueDate}:${s.amount}:${s.paidAmount}`).join()}
                    deal={deal}
                    {...form}
                    onClose={() => onOpenChange(false)}
                />
            </DialogContent>
        </Dialog>
    );
}

function EditScheduleForm({ deal, money, updateSchedule, onClose }: Omit<EditScheduleDialogProps, "open" | "onOpenChange"> & { onClose: () => void }) {
    const { t } = useTranslation("deals");
    const { user } = useAuth();
    const total = Math.round(money.remaining * 100) / 100;
    const paidCount = deal.paymentSchedules.filter((s) => s.status === "PAID").length;

    const [rows, setRows] = useState<ScheduleDraftRow[]>(() => draftFromSchedule(deal.paymentSchedules));
    const onEdit = useCallback((change: (rows: ScheduleDraftRow[]) => ScheduleDraftRow[]) => setRows(change), []);
    const changed = rows.length !== deal.paymentSchedules.length - paidCount
        || rows.some((row) => row.dueDay !== row.saved?.dueDay || row.amount !== row.saved.amount);

    return (
        <ScheduleEditor
            rows={rows}
            total={total}
            today={companyToday(user?.company?.timezone)}
            intervalMonths={1}
            onEdit={onEdit}
            firstOrder={paidCount + 1}
            submitLabel={t("scheduleForm.save")}
            canSubmit={changed}
            isPending={updateSchedule.isPending}
            onSubmit={() =>
                updateSchedule.mutate(
                    { rows: rows.map(({ saved, dueDay, amount }) => ({ id: saved?.id, dueDate: dueDay, amount })) },
                    { onSuccess: onClose },
                )
            }
            onClose={onClose}
        >
            <ScheduleTotals salePrice={deal.salePrice} paid={money.totalPaid} toSchedule={total} />
            {paidCount > 0 && <p className="text-sm text-muted-foreground">{t("scheduleForm.paidLocked", { count: paidCount })}</p>}
        </ScheduleEditor>
    );
}
