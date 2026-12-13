import {useState} from "react";
import {type DateValue, parseDate} from "@ark-ui/react";
import {KeyRoundIcon, RulerIcon} from "lucide-react";
import {useTranslation} from "react-i18next";
import {Button} from "@/components/ui/button.tsx";
import {Card} from "@/components/ui/card.tsx";
import {Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader} from "@/components/ui/dialog.tsx";
import {Field, FieldDescription, FieldGroup, FieldLabel, FieldSet} from "@/components/ui/field.tsx";
import {Input} from "@/components/ui/input.tsx";
import {Textarea} from "@/components/ui/textarea.tsx";
import type {DealDetails} from "@/features/deals/api/deals.api.ts";
import type {DealActions} from "@/features/deals/hooks/use-deal-actions.ts";
import {DealStatus} from "@/features/deals/types/deal.types.ts";
import {useCompanyFormatters} from "@/features/auth/hooks/use-company-formatters.ts";
import {useAuth} from "@/features/auth/hooks/use-auth.ts";
import {companyToday} from "@/lib/company-day.ts";
import {formatDate} from "@/utils/date-formatter.ts";
import {dealMoney} from "@/features/deals/utils/deal-money.ts";
import {DealDatePicker} from "./deal-date-picker.tsx";

const SIGNED: string[] = [DealStatus.CONTRACT_SIGNED, DealStatus.ACTIVE, DealStatus.COMPLETED];

const round2 = (n: number) => Math.round(n * 100) / 100;
const toIso = (value: DateValue[]) => new Date(value[0].toString()).toISOString();

/** "1,5" or "1.5": the decimal point people type. */
function parseDecimal(text: string): number | null {
    const n = Number(text.replace(/\s/g, "").replace(",", "."));
    return text.trim() !== "" && Number.isFinite(n) ? n : null;
}

interface DealHandoverCardProps {
    deal: DealDetails;
    onRemeasure?: () => void;
    onHandOver?: () => void;
    /** Set when a refund of the overpaid part can be recorded. */
    onRefundOverpaid?: () => void;
}

/**
 * After signing: the surveyed area (and the price change it makes) and the day the
 * keys went to the buyer. Hidden before the contract is signed.
 */
export function DealHandoverCard({deal, onRemeasure, onHandOver, onRefundOverpaid}: DealHandoverCardProps) {
    const {t, i18n} = useTranslation("deals");
    const {formatCurrency, formatArea, formatPricePerSqm} = useCompanyFormatters();
    if (!SIGNED.includes(deal.status)) return null;
    const date = (iso: string) => formatDate(iso, i18n.language).date;
    const remeasure = deal.remeasure;
    const {overpaid} = dealMoney(deal);

    return (
        <Card className="gap-0 py-0">
            <div className="flex min-h-14 items-center gap-2.5 border-b px-5 py-3">
                <span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <KeyRoundIcon className="size-4" />
                </span>
                <h3 className="text-sm font-semibold">{t("handover.title")}</h3>
            </div>
            <div className="flex flex-col divide-y px-5">
                <section className="flex flex-col gap-2 py-4">
                    <div className="flex items-center justify-between gap-2">
                        <p className="flex items-center gap-1.5 text-sm font-medium">
                            <RulerIcon className="size-3.5 text-muted-foreground" />
                            {t("handover.remeasure")}
                        </p>
                        {!remeasure && onRemeasure && (
                            <Button variant="ghost" size="xs" onClick={onRemeasure}>{t("handover.recordRemeasure")}</Button>
                        )}
                    </div>
                    {remeasure ? (
                        <dl className="flex flex-col gap-1.5 text-sm">
                            <div className="flex justify-between gap-4">
                                <dt className="text-muted-foreground">{t("handover.area")}</dt>
                                <dd className="text-right font-medium tabular-nums">
                                    {formatArea(remeasure.contractArea)} → {formatArea(remeasure.actualArea)}
                                </dd>
                            </div>
                            <div className="flex justify-between gap-4">
                                <dt className="text-muted-foreground">{t("handover.pricePerSqm")}</dt>
                                <dd className="text-right font-medium tabular-nums">{formatPricePerSqm(remeasure.pricePerSqm)}</dd>
                            </div>
                            <div className="flex justify-between gap-4">
                                <dt className="text-muted-foreground">{t("handover.priceChange")}</dt>
                                <dd className={`text-right font-semibold tabular-nums ${remeasure.amount > 0 ? "text-warning-foreground" : remeasure.amount < 0 ? "text-success-foreground" : ""}`}>
                                    {remeasure.amount > 0 ? "+" : ""}{formatCurrency(remeasure.amount)}
                                </dd>
                            </div>
                            <p className="text-xs text-muted-foreground">
                                {[date(remeasure.measuredAt), remeasure.recordedBy?.fullName].filter(Boolean).join(" · ")}
                            </p>
                            {remeasure.note && <p className="whitespace-pre-line text-xs text-muted-foreground">{remeasure.note}</p>}
                            {overpaid > 0 && (
                                <div className="mt-1 flex items-center justify-between gap-2 rounded-lg bg-warning/15 px-3 py-2 text-xs text-warning-foreground">
                                    <span>{t("handover.overpaid", {amount: formatCurrency(overpaid)})}</span>
                                    {onRefundOverpaid && (
                                        <Button size="xs" variant="outline" onClick={onRefundOverpaid}>{t("paymentsHistory.recordRefund")}</Button>
                                    )}
                                </div>
                            )}
                        </dl>
                    ) : (
                        <p className="text-sm text-muted-foreground">{t("handover.noRemeasure")}</p>
                    )}
                </section>

                <section className="flex flex-col gap-2 py-4">
                    <div className="flex items-center justify-between gap-2">
                        <p className="flex items-center gap-1.5 text-sm font-medium">
                            <KeyRoundIcon className="size-3.5 text-muted-foreground" />
                            {t("handover.keys")}
                        </p>
                        {!deal.handedOverAt && onHandOver && (
                            <Button variant="ghost" size="xs" onClick={onHandOver}>{t("handover.handOver")}</Button>
                        )}
                    </div>
                    {deal.handedOverAt ? (
                        <div className="flex flex-col gap-1 text-sm">
                            <p className="font-medium">{t("handover.handedOverOn", {date: date(deal.handedOverAt)})}</p>
                            {deal.handedOverBy && <p className="text-xs text-muted-foreground">{deal.handedOverBy.fullName}</p>}
                            {deal.handoverNote && <p className="whitespace-pre-line text-xs text-muted-foreground">{deal.handoverNote}</p>}
                        </div>
                    ) : (
                        <p className="text-sm text-muted-foreground">{t("handover.notHandedOver")}</p>
                    )}
                </section>
            </div>
        </Card>
    );
}

interface DialogProps {
    deal: DealDetails;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}

/** Mount with a fresh key per opening, so the fields start from the deal. */
export function RemeasureDialog({deal, open, onOpenChange, remeasure}: DialogProps & {remeasure: DealActions["remeasure"]}) {
    const {t} = useTranslation("deals");
    const {formatCurrency, formatArea} = useCompanyFormatters();
    const {user} = useAuth();
    const today = parseDate(companyToday(user?.company?.timezone));
    const contractArea = deal.unit.area;
    const [area, setArea] = useState("");
    const [price, setPrice] = useState(() => (contractArea > 0 ? String(round2(deal.salePrice / contractArea)) : ""));
    const [measuredAt, setMeasuredAt] = useState<DateValue[]>([today]);
    const [dueDate, setDueDate] = useState<DateValue[]>([today.add({months: 1})]);
    const [note, setNote] = useState("");

    const actual = parseDecimal(area);
    const perSqm = parseDecimal(price);
    const valid = actual != null && actual > 0 && perSqm != null && perSqm > 0;
    const amount = valid ? round2((actual - contractArea) * perSqm) : null;
    const newPrice = amount == null ? null : round2(deal.salePrice + amount);
    const needsDueDate = amount != null && amount > 0 && deal.paymentSchedules.length > 0;

    return (
        <Dialog open={open} onOpenChange={(details) => onOpenChange(details.open)}>
            <DialogContent size="sm">
                <DialogHeader title={t("handover.remeasureTitle")} description={t("handover.remeasureDescription")} />
                <DialogBody>
                    <FieldSet className="pt-4">
                        <FieldGroup>
                            <Field>
                                <FieldLabel>{t("handover.actualArea")}</FieldLabel>
                                <Input inputMode="decimal" value={area} onChange={(e) => setArea(e.target.value)} placeholder={String(contractArea)} />
                                <FieldDescription>{t("handover.contractArea", {area: formatArea(contractArea)})}</FieldDescription>
                            </Field>
                            <Field>
                                <FieldLabel>{t("handover.pricePerSqm")}</FieldLabel>
                                <Input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
                                <FieldDescription>{t("handover.pricePerSqmHint")}</FieldDescription>
                            </Field>
                            <Field>
                                <FieldLabel>{t("handover.measuredAt")}</FieldLabel>
                                <DealDatePicker value={measuredAt} onValueChange={setMeasuredAt} max={today} />
                            </Field>
                            {amount != null && newPrice != null && (
                                <div className="rounded-lg bg-muted/60 p-3 text-sm">
                                    <div className="flex justify-between gap-4">
                                        <span className="text-muted-foreground">{t("handover.priceChange")}</span>
                                        <span className="font-semibold tabular-nums">{amount > 0 ? "+" : ""}{formatCurrency(amount)}</span>
                                    </div>
                                    <div className="flex justify-between gap-4">
                                        <span className="text-muted-foreground">{t("handover.newPrice")}</span>
                                        <span className="font-medium tabular-nums">{formatCurrency(newPrice)}</span>
                                    </div>
                                    <p className="mt-1.5 text-xs text-muted-foreground">
                                        {amount > 0
                                            ? t(deal.paymentSchedules.length > 0 ? "handover.surchargeScheduled" : "handover.surchargeDebt")
                                            : amount < 0
                                              ? t(deal.paymentSchedules.length > 0 ? "handover.reductionScheduled" : "handover.reductionDebt")
                                              : t("handover.noChange")}
                                    </p>
                                </div>
                            )}
                            {needsDueDate && (
                                <Field>
                                    <FieldLabel>{t("handover.surchargeDueDate")}</FieldLabel>
                                    <DealDatePicker value={dueDate} onValueChange={setDueDate} min={today} />
                                </Field>
                            )}
                            <Field>
                                <FieldLabel>{t("handover.note")}</FieldLabel>
                                <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("handover.remeasureNotePlaceholder")} />
                            </Field>
                            {newPrice != null && newPrice <= 0 && <p className="text-sm text-destructive">{t("handover.priceTooLow")}</p>}
                        </FieldGroup>
                    </FieldSet>
                </DialogBody>
                <DialogFooter>
                    <Button variant="secondary" onClick={() => onOpenChange(false)}>{t("detailsPage.back")}</Button>
                    <Button
                        disabled={!valid || newPrice == null || newPrice <= 0 || remeasure.isPending}
                        isLoading={remeasure.isPending}
                        onClick={() =>
                            remeasure.mutate(
                                {
                                    actualArea: actual!,
                                    pricePerSqm: perSqm!,
                                    measuredAt: toIso(measuredAt),
                                    surchargeDueDate: needsDueDate ? toIso(dueDate) : undefined,
                                    note: note.trim() || undefined,
                                },
                                {onSuccess: () => onOpenChange(false)},
                            )
                        }
                    >
                        {t("handover.saveRemeasure")}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

/** Mount with a fresh key per opening. */
export function HandOverDialog({deal, open, onOpenChange, handOver}: DialogProps & {handOver: DealActions["handOver"]}) {
    const {t} = useTranslation("deals");
    const {user} = useAuth();
    const today = parseDate(companyToday(user?.company?.timezone));
    const [handedOverAt, setHandedOverAt] = useState<DateValue[]>([today]);
    const [note, setNote] = useState("");
    const {formatCurrency} = useCompanyFormatters();
    const debt = round2(dealMoney(deal).remaining);

    return (
        <Dialog open={open} onOpenChange={(details) => onOpenChange(details.open)}>
            <DialogContent size="sm">
                <DialogHeader title={t("handover.handOverTitle")} description={t("handover.handOverDescription")} />
                <DialogBody>
                    <FieldSet className="pt-4">
                        <FieldGroup>
                            {debt > 0 && (
                                <p className="rounded-lg bg-warning/15 px-3 py-2 text-xs text-warning-foreground">
                                    {t("handover.debtWarning", {amount: formatCurrency(debt)})}
                                </p>
                            )}
                            <Field>
                                <FieldLabel>{t("handover.handedOverAt")}</FieldLabel>
                                <DealDatePicker value={handedOverAt} onValueChange={setHandedOverAt} max={today} />
                            </Field>
                            <Field>
                                <FieldLabel>{t("handover.note")}</FieldLabel>
                                <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("handover.handOverNotePlaceholder")} />
                            </Field>
                        </FieldGroup>
                    </FieldSet>
                </DialogBody>
                <DialogFooter>
                    <Button variant="secondary" onClick={() => onOpenChange(false)}>{t("detailsPage.back")}</Button>
                    <Button
                        disabled={handOver.isPending}
                        isLoading={handOver.isPending}
                        onClick={() =>
                            handOver.mutate(
                                {handedOverAt: toIso(handedOverAt), note: note.trim() || undefined},
                                {onSuccess: () => onOpenChange(false)},
                            )
                        }
                    >
                        {t("handover.confirmHandOver")}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
