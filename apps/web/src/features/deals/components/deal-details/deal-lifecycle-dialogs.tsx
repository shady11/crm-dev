import {useState} from "react";
import {parseDate} from "@ark-ui/react";
import {useTranslation} from "react-i18next";
import {Button} from "@/components/ui/button";
import {Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader} from "@/components/ui/dialog";
import {Field, FieldDescription, FieldGroup, FieldLabel, FieldSet} from "@/components/ui/field.tsx";
import {Input} from "@/components/ui/input";
import {Textarea} from "@/components/ui/textarea";
import type {ReservationPolicy} from "@/features/deals/api/deals.api";
import type {DealActions} from "@/features/deals/hooks/use-deal-actions";
import type {ReservationExtension} from "@/features/deals/utils/reservation-extension.ts";
import {formatDate} from "@/utils/date-formatter.ts";
import {companyToday} from "@/lib/company-day.ts";
import {useAuth} from "@/features/auth/hooks/use-auth.ts";
import {DealDatePicker} from "./deal-date-picker.tsx";

interface DialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
}

/** Activate: there is no way back to CONTRACT_SIGNED. */
export function ActivateDealDialog({ open, onOpenChange, activate }: DialogProps & { activate: DealActions["activate"] }) {
    const { t } = useTranslation(["deals", "payments"]);
    return (
        <Dialog open={open} onOpenChange={(details) => onOpenChange(details.open)}>
            <DialogContent size="sm">
                <DialogHeader title={t("detailsPage.activateDialogTitle")} description={t("detailsPage.activateDialogDescription")} />
                <DialogFooter>
                    <Button variant="secondary" onClick={() => onOpenChange(false)}>
                        {t("detailsPage.back")}
                    </Button>
                    <Button
                        disabled={activate.isPending}
                        isLoading={activate.isPending}
                        onClick={() => activate.mutate(undefined, { onSuccess: () => onOpenChange(false) })}
                    >
                        {t("detailsPage.activateDeal")}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

export function RejectDiscountDialog({ open, onOpenChange, rejectDiscount }: DialogProps & { rejectDiscount: DealActions["rejectDiscount"] }) {
    const { t } = useTranslation(["deals", "payments"]);
    const [reason, setReason] = useState("");
    return (
        <Dialog open={open} onOpenChange={(details) => onOpenChange(details.open)}>
            <DialogContent size="sm">
                <DialogHeader title={t("discountBanner.rejectDialogTitle")} description={t("discountBanner.rejectDialogDescription")} />
                <DialogBody>
                    <FieldSet className="pt-4">
                        <FieldGroup>
                            <Field>
                                <FieldLabel>{t("discountBanner.rejectReason")}</FieldLabel>
                                <Textarea value={reason} onChange={(e) => setReason(e.target.value)} />
                            </Field>
                        </FieldGroup>
                    </FieldSet>
                </DialogBody>
                <DialogFooter>
                    <Button variant="secondary" onClick={() => onOpenChange(false)}>
                        {t("detailsPage.back")}
                    </Button>
                    <Button
                        variant="destructive"
                        disabled={reason.trim().length < 2 || rejectDiscount.isPending}
                        isLoading={rejectDiscount.isPending}
                        onClick={() =>
                            rejectDiscount.mutate(reason.trim(), {
                                onSuccess: () => {
                                    onOpenChange(false);
                                    setReason("");
                                },
                            })
                        }
                    >
                        {t("discountBanner.reject")}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

export function CancelDealDialog({ open, onOpenChange, cancel }: DialogProps & { cancel: DealActions["cancel"] }) {
    const { t } = useTranslation(["deals", "payments"]);
    const [reason, setReason] = useState("");
    return (
        <Dialog open={open} onOpenChange={(details) => onOpenChange(details.open)}>
            <DialogContent size="sm">
                <DialogHeader title={t("detailsPage.cancelDialogTitle")} description={t("detailsPage.cancelDialogDescription")} />
                <DialogBody>
                    <FieldSet className="pt-4">
                        <FieldGroup>
                            <Field>
                                <FieldLabel>{t("detailsPage.reasonOptional")}</FieldLabel>
                                <Textarea value={reason} onChange={(e) => setReason(e.target.value)} />
                            </Field>
                        </FieldGroup>
                    </FieldSet>
                </DialogBody>
                <DialogFooter>
                    <Button variant="secondary" onClick={() => onOpenChange(false)}>
                        {t("detailsPage.back")}
                    </Button>
                    <Button
                        variant="destructive"
                        disabled={cancel.isPending}
                        isLoading={cancel.isPending}
                        onClick={() =>
                            cancel.mutate(reason || undefined, {
                                onSuccess: () => {
                                    onOpenChange(false);
                                    setReason("");
                                },
                            })
                        }
                    >
                        {t("detailsPage.confirmCancellation")}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

interface ExtendReservationDialogProps extends DialogProps {
    reservationExpiresAt: string | null;
    policy: ReservationPolicy | undefined;
    rules: ReservationExtension;
    extend: DealActions["extend"];
}

/** Mount it with a fresh key on each opening: the date starts at the earliest allowed day, the reason empty. */
export function ExtendReservationDialog({ open, onOpenChange, reservationExpiresAt, policy, rules, extend }: ExtendReservationDialogProps) {
    const { t, i18n } = useTranslation(["deals", "payments"]);
    const { user } = useAuth();
    const [newExpiry, setNewExpiry] = useState(() => [parseDate(rules.min ?? companyToday(user?.company?.timezone))]);
    const [reason, setReason] = useState("");
    const { pastLimit, extensionsLeft } = rules;
    return (
        <Dialog open={open} onOpenChange={(details) => onOpenChange(details.open)}>
            <DialogContent size="sm">
                <DialogHeader
                    description={reservationExpiresAt ? t("detailsPage.currentlyExpires", { date: formatDate(reservationExpiresAt, i18n.language).date }) : undefined}
                    title={t("detailsPage.extendDialogTitle")}
                />
                <DialogBody>
                    <FieldSet className="pt-4">
                        <FieldGroup>
                            <Field>
                                <FieldLabel>{t("detailsPage.newDate")}</FieldLabel>
                                <DealDatePicker
                                    value={newExpiry}
                                    onValueChange={setNewExpiry}
                                    min={rules.min ? parseDate(rules.min) : undefined}
                                    max={rules.max ? parseDate(rules.max) : undefined}
                                />
                                {policy && pastLimit && (
                                    <FieldDescription>
                                        {t("detailsPage.extendingPastLimit", {
                                            max: policy.reservationMaxExtensions,
                                            maxDays: policy.reservationMaxDays,
                                        })}
                                    </FieldDescription>
                                )}
                                {policy && extensionsLeft !== null && !pastLimit && (
                                    <FieldDescription>
                                        {t("detailsPage.extensionsLeft", {
                                            left: extensionsLeft,
                                            max: policy.reservationMaxExtensions,
                                            maxDays: policy.reservationMaxDays,
                                        })}
                                    </FieldDescription>
                                )}
                            </Field>
                            {pastLimit && (
                                <Field>
                                    <FieldLabel>{t("detailsPage.extendReason")}</FieldLabel>
                                    <Textarea
                                        value={reason}
                                        onChange={(e) => setReason(e.target.value)}
                                        rows={2}
                                        maxLength={500}
                                        placeholder={t("detailsPage.extendReasonPlaceholder")}
                                    />
                                </Field>
                            )}
                        </FieldGroup>
                    </FieldSet>
                </DialogBody>
                <DialogFooter>
                    <Button variant="secondary" onClick={() => onOpenChange(false)}>
                        {t("detailsPage.back")}
                    </Button>
                    <Button
                        disabled={!newExpiry || extend.isPending || (pastLimit && !reason.trim())}
                        isLoading={extend.isPending}
                        onClick={() =>
                            extend.mutate({
                                reservationExpiresAt: new Date(newExpiry[0].toString()).toISOString(),
                                reason: pastLimit ? reason.trim() : undefined,
                            }, {
                                onSuccess: () => onOpenChange(false),
                            })
                        }
                    >
                        {t("detailsPage.extend")}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

export function SignContractDialog({ open, onOpenChange, sign }: DialogProps & { sign: DealActions["sign"] }) {
    const { t } = useTranslation(["deals", "payments"]);
    const { user } = useAuth();
    const today = () => [parseDate(companyToday(user?.company?.timezone))];
    const [contractNumber, setContractNumber] = useState("");
    const [contractDate, setContractDate] = useState(today);
    return (
        <Dialog open={open} onOpenChange={(details) => onOpenChange(details.open)}>
            <DialogContent size="sm">
                <DialogHeader title={t("detailsPage.signDialogTitle")}/>
                <DialogBody className="flex flex-col gap-3">
                    <FieldSet className="pt-4">
                        <FieldGroup>
                            <Field>
                                <FieldLabel>{t("detailsPage.contractNumberLabel")}</FieldLabel>
                                <Input
                                    placeholder={t("detailsPage.contractNumberLabel")}
                                    value={contractNumber}
                                    onChange={(e) => setContractNumber(e.target.value)}
                                />
                            </Field>
                            <Field>
                                <FieldLabel>{t("detailsPage.contractDateLabel")}</FieldLabel>
                                {/* Signed already: the API refuses later dates. */}
                                <DealDatePicker
                                    value={contractDate}
                                    onValueChange={setContractDate}
                                    max={parseDate(companyToday(user?.company?.timezone))}
                                />
                            </Field>
                        </FieldGroup>
                    </FieldSet>
                </DialogBody>
                <DialogFooter>
                    <Button variant="secondary" onClick={() => onOpenChange(false)}>
                        {t("detailsPage.back")}
                    </Button>
                    <Button
                        disabled={!contractNumber || !contractDate || sign.isPending}
                        isLoading={sign.isPending}
                        onClick={() =>
                            sign.mutate(
                                { contractNumber, contractDate: new Date(contractDate[0].toString()).toISOString() },
                                {
                                    onSuccess: () => {
                                        onOpenChange(false);
                                        setContractNumber("");
                                        setContractDate(today());
                                    }
                                },
                            )
                        }
                    >
                        {t("detailsPage.sign")}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
