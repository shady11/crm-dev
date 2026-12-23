import {FileTextIcon} from "@phosphor-icons/react";
import {DotsThreeVerticalIcon} from "@/components/ui/line-icons.tsx";
import {useTranslation} from "react-i18next";
import {Button} from "@/components/ui/button";
import {Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger} from "@/components/ui/menu.tsx";
import type {DealDetails} from "@/features/deals/api/deals.api";
import type {DealActions} from "@/features/deals/hooks/use-deal-actions";
import type {ReservationExtension} from "@/features/deals/utils/reservation-extension.ts";

interface DealHeaderActionsProps {
    deal: DealDetails;
    can: {
        /** Extend, sign, activate and complete: the deal's own lifecycle. */
        manage: boolean;
        managePayments: boolean;
        cancel: boolean;
        /** E2E-21: a new discount on a reservation with none waiting for a decision. */
        changeDiscount: boolean;
    };
    extension: Pick<ReservationExtension, "canExtend" | "canAskForExtension">;
    requestExtension: DealActions["requestExtension"];
    complete: DealActions["complete"];
    onExtend: () => void;
    onSign: () => void;
    onActivate: () => void;
    onRecordPayment: () => void;
    onGenerateSchedule: () => void;
    onChangeDiscount: () => void;
    onCancel: () => void;
}

/**
 * The deal header's actions: the stage's next steps (buttons from md up,
 * in ⋮ on phones) and the rarer ones (always in ⋮).
 */
export function DealHeaderActions({
    deal,
    can,
    extension: { canExtend, canAskForExtension },
    requestExtension,
    complete,
    onExtend,
    onSign,
    onActivate,
    onRecordPayment,
    onGenerateSchedule,
    onChangeDiscount,
    onCancel,
}: DealHeaderActionsProps) {
    const { t } = useTranslation(["deals", "payments"]);
    const isOpen = ["RESERVED", "CONTRACT_SIGNED", "ACTIVE"].includes(deal.status);
    const signBlocked = deal.discountApprovalStatus === "PENDING";

    const stageItems = (
        <>
            {deal.status === "RESERVED" && can.manage && (
                <>
                    <MenuItem value="sign" disabled={signBlocked} onSelect={onSign}>
                        {t("detailsPage.signContract")}
                    </MenuItem>
                    {canAskForExtension ? (
                        <MenuItem
                            value="askExtension"
                            disabled={requestExtension.isPending || requestExtension.isSuccess}
                            onSelect={() => requestExtension.mutate()}
                        >
                            {requestExtension.isSuccess ? t("detailsPage.askedToExtend") : t("detailsPage.askToExtend")}
                        </MenuItem>
                    ) : (
                        <MenuItem value="extend" disabled={!canExtend} onSelect={onExtend}>
                            {t("detailsPage.extendReservation")}
                        </MenuItem>
                    )}
                </>
            )}
            {deal.status === "CONTRACT_SIGNED" && can.manage && (
                <MenuItem value="activate" onSelect={onActivate}>
                    {t("detailsPage.activateDeal")}
                </MenuItem>
            )}
            {deal.status === "ACTIVE" && can.managePayments && (
                <>
                    <MenuItem value="recordPayment" onSelect={onRecordPayment}>
                        {t("paymentsHistory.record")}
                    </MenuItem>
                    {deal.paymentSchedules.length === 0 && (
                        <MenuItem value="schedule" onSelect={onGenerateSchedule}>
                            {t("paymentSchedule.generate")}
                        </MenuItem>
                    )}
                </>
            )}
        </>
    );
    const hasStageItems =
        (deal.status === "RESERVED" && can.manage) ||
        (deal.status === "CONTRACT_SIGNED" && can.manage) ||
        (deal.status === "ACTIVE" && can.managePayments);
    const hasMoreItems = isOpen && (can.cancel || (deal.status === "ACTIVE" && can.manage) || can.changeDiscount);
    const moreItems = (
        <>
            {can.changeDiscount && (
                <MenuItem value="discount" onSelect={onChangeDiscount}>
                    {t("requestDiscount.menuItem")}
                </MenuItem>
            )}
            {can.changeDiscount && can.cancel && <MenuSeparator />}
            {deal.status === "ACTIVE" && can.manage && (
                <MenuItem value="complete" onSelect={() => complete.mutate()}>
                    {t("detailsPage.markCompleted")}
                </MenuItem>
            )}
            {deal.status === "ACTIVE" && can.manage && can.cancel && <MenuSeparator />}
            {can.cancel && (
                <MenuItem value="cancel" variant="destructive" onSelect={onCancel}>
                    {t("detailsPage.cancelDeal")}
                </MenuItem>
            )}
        </>
    );

    return (
        <>
            {/* From md up the stage actions as buttons beside ⋮; on phones everything is in one ⋮ menu. */}
            <div className="hidden items-center gap-2 md:flex">
                {deal.status === "RESERVED" && can.manage && (
                    <>
                        {canAskForExtension ? (
                            <Button
                                variant="secondary"
                                disabled={requestExtension.isPending || requestExtension.isSuccess}
                                isLoading={requestExtension.isPending}
                                title={t("detailsPage.askToExtendHint")}
                                onClick={() => requestExtension.mutate()}
                            >
                                {requestExtension.isSuccess ? t("detailsPage.askedToExtend") : t("detailsPage.askToExtend")}
                            </Button>
                        ) : (
                            <Button
                                variant="secondary"
                                disabled={!canExtend}
                                title={!canExtend ? t("detailsPage.extendUnavailable") : undefined}
                                onClick={onExtend}
                            >
                                {t("detailsPage.extendReservation")}
                            </Button>
                        )}
                        <Button
                            onClick={onSign}
                            disabled={signBlocked}
                            title={signBlocked ? t("discountBanner.signBlocked") : undefined}
                        >
                            {t("detailsPage.signContract")}
                        </Button>
                    </>
                )}
                {deal.status === "CONTRACT_SIGNED" && can.manage && (
                    <Button onClick={onActivate}>
                        {t("detailsPage.activateDeal")}
                    </Button>
                )}
                {deal.status === "ACTIVE" && can.managePayments && deal.paymentSchedules.length === 0 && (
                    <Button variant="secondary" onClick={onGenerateSchedule}>
                        {t("paymentSchedule.generate")}
                    </Button>
                )}
                {deal.status === "ACTIVE" && can.managePayments && (
                    <Button onClick={onRecordPayment}>{t("paymentsHistory.record")}</Button>
                )}
            </div>
            {hasMoreItems && (
                <Menu>
                    <MenuTrigger asChild>
                        <Button variant="outline" size="icon-sm" className="hidden md:inline-flex" aria-label={t("detailsPage.moreActions")}>
                            <DotsThreeVerticalIcon className="size-4" />
                        </Button>
                    </MenuTrigger>
                    <MenuContent>{moreItems}</MenuContent>
                </Menu>
            )}
            {(hasStageItems || hasMoreItems) && (
                <Menu positioning={{placement: "bottom-end"}}>
                    <MenuTrigger asChild>
                        <Button variant="outline" size="icon-sm" className="md:hidden" aria-label={t("detailsPage.moreActions")}>
                            <DotsThreeVerticalIcon className="size-4" />
                        </Button>
                    </MenuTrigger>
                    <MenuContent className="w-60">
                        {stageItems}
                        {hasStageItems && hasMoreItems && <MenuSeparator />}
                        {moreItems}
                    </MenuContent>
                </Menu>
            )}
        </>
    );
}

interface DealGenerateDocumentMenuProps {
    status: DealDetails["status"];
    hasSchedule: boolean;
    generateDocument: DealActions["generateDocument"];
}

/** The Documents tab's "generate" menu: the printable documents this stage has. */
export function DealGenerateDocumentMenu({ status, hasSchedule, generateDocument }: DealGenerateDocumentMenuProps) {
    const { t } = useTranslation(["deals", "payments"]);
    return (
        <Menu>
            <MenuTrigger asChild>
                <Button
                    variant="secondary"
                    size="sm"
                    disabled={generateDocument.isPending}
                    isLoading={generateDocument.isPending}
                >
                    <FileTextIcon className="size-3.5" />
                    {t("detailsPage.generateDocument")}
                </Button>
            </MenuTrigger>
            <MenuContent>
                <MenuItem value="reservation" onSelect={() => generateDocument.mutate("RESERVATION")}>
                    {t("detailsPage.generateReservation")}
                </MenuItem>
                {/* The contract template prints the contract number and date. */}
                {["CONTRACT_SIGNED", "ACTIVE", "COMPLETED"].includes(status) && (
                    <MenuItem value="contract" onSelect={() => generateDocument.mutate("CONTRACT")}>
                        {t("detailsPage.generateContract")}
                    </MenuItem>
                )}
                {/* E2E-5: the contract's annex, printed from the schedule. */}
                {hasSchedule && (
                    <MenuItem value="schedule" onSelect={() => generateDocument.mutate("PAYMENT_SCHEDULE")}>
                        {t("detailsPage.generateSchedule")}
                    </MenuItem>
                )}
            </MenuContent>
        </Menu>
    );
}
