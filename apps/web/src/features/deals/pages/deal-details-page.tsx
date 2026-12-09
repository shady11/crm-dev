import {useState} from "react";
import {ScrollArea} from "@/components/ui/scroll-area.tsx";
import {useParams, useSearchParams} from "react-router-dom";
import {CalendarIcon, FileTextIcon, MoreVerticalIcon} from "lucide-react";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {DetailPageHeader} from "@/components/shared/detail-page-header.tsx";
import {Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader} from "@/components/ui/dialog";
import {Input} from "@/components/ui/input";
import {Textarea} from "@/components/ui/textarea";
import {useDeal} from "@/features/deals/hooks/use-deal";
import {useDealActions} from "@/features/deals/hooks/use-deal-actions";
import {DEAL_STATUS_VISUALS} from "@/features/deals/types/deal.types";
import {Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger} from "@/components/ui/menu.tsx";
import {DealHistoryCard} from "@/features/deals/components/deal-details/deal-history-card.tsx";
import {formatDate} from "@/utils/date-formatter.ts";
import {DatePicker, DatePickerContent, DatePickerTrigger} from "@/components/ui/date-picker.tsx";
import {
    CalendarMonthSelect,
    CalendarNextTrigger,
    CalendarPrevTrigger,
    CalendarTable,
    CalendarTableDays,
    CalendarViewControl,
    CalendarWeekDays,
    CalendarYearSelect
} from "@/components/ui/calendar.tsx";
import {createListCollection, parseDate} from "@ark-ui/react";
import {Field, FieldDescription, FieldGroup, FieldLabel, FieldSet} from "@/components/ui/field.tsx";
import {DealPaymentScheduleCard} from "@/features/deals/components/deal-details/deal-payment-schedule-card.tsx";
import {DealPaymentsHistoryCard} from "@/features/deals/components/deal-details/deal-payments-history-card.tsx";
import {NumberInput, NumberInputGroup, NumberInputInput} from "@/components/ui/number-input";
import type {DealDetails, PaymentMethod, PaymentType} from "../api/deals.api";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select.tsx";
import {DealTasksCard} from "@/features/deals/components/deal-tasks-card.tsx";
import {useDealTasks} from "@/features/tasks/hooks/use-deal-tasks.ts";
import {DealDiscountBanner} from "@/features/deals/components/deal-details/deal-discount-banner.tsx";
import {RequestDiscountDialog} from "@/features/deals/components/deal-details/request-discount-dialog.tsx";
import {DealMoneyHeldBanner} from "@/features/deals/components/deal-details/deal-money-held-banner.tsx";
import {DealLegalDetailsBanner} from "@/features/deals/components/deal-details/deal-legal-details-banner.tsx";
import {EntityDocumentsCard} from "@/features/documents/components/entity-documents-card.tsx";
import {useEntityDocuments} from "@/features/documents/hooks/use-entity-documents.ts";
import {Tabs, TabsContent, TabsList, TabsTrigger} from "@/components/ui/tabs.tsx";
import {DealStageTracker} from "@/features/deals/components/deal-details/deal-stage-tracker.tsx";
import {DealKeyFigures} from "@/features/deals/components/deal-details/deal-key-figures.tsx";
import {DealDetailsSidebar} from "@/features/deals/components/deal-details/deal-details-sidebar.tsx";
import {useTranslation} from "react-i18next";
import {DealRemindersCard} from "@/features/payment-reminders/components/deal-reminders-card.tsx";
import {blockLabel} from "@/features/units/utils/block-label.ts";
import {PAYMENT_METHOD_LABEL_KEYS, PAYMENT_TYPE_LABEL_KEYS} from "@/features/deals/components/deal-details/deal-payments-history-card.tsx";
import {companyToday} from "@/lib/company-day.ts";
import {useAuth} from "@/features/auth/hooks/use-auth.ts";
import {useCompanyFormatters} from "@/features/auth/hooks/use-company-formatters.ts";
import {useReservationPolicy} from "@/features/deals/hooks/use-reservation-policy.ts";
import {reservationDateBounds} from "@/features/deals/utils/reservation-dates.ts";
import {hasPermission} from "@/features/auth/access";
import {ReassignManagerDialog} from "@/features/users/components/reassign-manager-dialog.tsx";
import {PageError, PageSkeleton} from "@/components/shared/page-query-state.tsx";

const TAB_VALUES = ["overview", "payments", "documents", "tasks", "activity"] as const;
type DealTab = (typeof TAB_VALUES)[number];

/** Open on the overview: the client, manager, unit and terms used to sit
 *  beside every tab, so they stay the first thing you see. */
const DEFAULT_TAB: DealTab = "overview";

function TabCount({ count }: { count: number }) {
    if (count === 0) return null;
    return <span className="ml-1.5 rounded-full bg-muted px-1.5 text-xs tabular-nums text-muted-foreground">{count}</span>;
}

export function DealDetailsPage() {
    const { t, i18n } = useTranslation(["deals", "payments"]);
    const { formatCurrency } = useCompanyFormatters();
    const { dealId } = useParams<{ dealId: string }>();
    const dealQuery = useDeal(dealId);
    // Same query as the Tasks tab's card, so this only reads the cache for the tab count.
    const { tasks: dealTasks } = useDealTasks(dealId!);
    const actions = useDealActions(dealId!);
    const { user } = useAuth();
    // SH-A1: reassignment is a team-lead action, gated the same way the
    // backend endpoint is (deals.reassign) rather than by a specific role name.
    const canReassign = hasPermission(user, "deals.reassign");
    const canGenerateDocuments = hasPermission(user, "documents.generate");
    const canDecideDiscount = hasPermission(user, "deals.approve_discount");
    const canCancel = hasPermission(user, "deals.cancel");
    const canManagePayments = hasPermission(user, "deals.manage_payments");
    const canVoidPayments = hasPermission(user, "deals.void_payments");
    // Extend, sign, activate and complete: the deal's own lifecycle.
    const canManage = hasPermission(user, "deals.manage");
    const [rejectOpen, setRejectOpen] = useState(false);
    const [discountOpen, setDiscountOpen] = useState(false);
    const [activateOpen, setActivateOpen] = useState(false);
    const [rejectReason, setRejectReason] = useState("");

    const [cancelOpen, setCancelOpen] = useState(false);
    const [cancelReason, setCancelReason] = useState("");

    const [extendOpen, setExtendOpen] = useState(false);
    const [extendReason, setExtendReason] = useState("");
    const [newExpiry, setNewExpiry] = useState([parseDate(companyToday(user?.company?.timezone))]);
    const reservationPolicy = useReservationPolicy(hasPermission(user, "deals.manage")).data;

    const [signOpen, setSignOpen] = useState(false);
    const [contractNumber, setContractNumber] = useState("");
    const [contractDate, setContractDate] = useState([parseDate(companyToday(user?.company?.timezone))]);

    const [scheduleOpen, setScheduleOpen] = useState(false);
    const [installments, setInstallments] = useState(1);
    const [firstPaymentDate, setFirstPaymentDate] = useState([parseDate(companyToday(user?.company?.timezone))]);
    const [intervalMonths, setIntervalMonths] = useState(1);

    const [paymentOpen, setPaymentOpen] = useState(false);
    const [paymentAmount, setPaymentAmount] = useState(0);
    const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | "">("");
    const [paymentType, setPaymentType] = useState<PaymentType | "">("");
    const [paidAt, setPaidAt] = useState([parseDate(companyToday(user?.company?.timezone))]);
    const [reference, setReference] = useState("");
    const [paymentNote, setPaymentNote] = useState("");
    const [voidTarget, setVoidTarget] = useState<DealDetails["payments"][number] | null>(null);
    const [voidReason, setVoidReason] = useState("");

    const [reassignOpen, setReassignOpen] = useState(false);

    // The open tab lives in the URL, so a link can point at a deal's payments or documents.
    const [searchParams, setSearchParams] = useSearchParams();
    const documentsCount = useEntityDocuments("DEAL", dealId!).documents.length;

    const deal = dealQuery.data;
    if (dealQuery.isLoading) return <PageSkeleton />;
    if (dealQuery.isError || !deal) return <PageError onRetry={() => dealQuery.refetch()} />;

    // Payments are stored signed — refunds are negative amounts — so the plain
    // sum is always the correct net figure, with no refund special-casing here
    // or anywhere else. See PaymentService on the API side.
    const totalPaid = deal.payments.reduce((sum, payment) => sum + payment.amount, 0);
    const remaining = Math.max(deal.salePrice - totalPaid, 0);

    const visual = DEAL_STATUS_VISUALS[deal.status];

    // Money comes in from the reservation onwards (FIN-9); once the deal is
    // cancelled or expired only a refund can be recorded. Mirrors
    // DealDomainService.ensureCanRecordPayment.
    const takesPayments = ["RESERVED", "CONTRACT_SIGNED", "ACTIVE"].includes(deal.status);
    const refundOnly = !takesPayments;
    const canRecordRefund = canManagePayments && totalPaid > 0
        && ["RESERVED", "CONTRACT_SIGNED", "CANCELLED", "EXPIRED"].includes(deal.status);
    const openRefundDialog = () => {
        setPaymentType("REFUND");
        setPaymentAmount(totalPaid);
        setPaymentOpen(true);
    };

    // The cashier's usual case is the next installment, so the form starts
    // there: its unpaid part, capped at what's left on the deal.
    const nextInstallment = deal.paymentSchedules.find((s) => s.status !== "PAID");
    const nextInstallmentDue = nextInstallment ? Math.max(nextInstallment.amount - nextInstallment.paidAmount, 0) : 0;
    const openPaymentDialog = () => {
        // Before activation there's no schedule to suggest an amount from:
        // the cashier types it. On a reservation it's usually more deposit.
        if (deal.status !== "ACTIVE") {
            setPaymentAmount(0);
            setPaymentType(deal.status === "RESERVED" ? "DEPOSIT" : "INSTALLMENT");
            setPaymentOpen(true);
            return;
        }
        const amount = Math.min(nextInstallmentDue || remaining, remaining);
        setPaymentAmount(Math.round(amount * 100) / 100);
        setPaymentType(amount > 0 && amount >= remaining ? "FINAL" : "INSTALLMENT");
        setPaymentOpen(true);
    };

    // Mirrors DealDomainService.ensureCanExtendReservation: a limited number
    // of extensions, each to a later date within the company's maximum term.
    const extensionsLeft = reservationPolicy
        ? Math.max(reservationPolicy.reservationMaxExtensions - deal.reservationExtensionCount, 0)
        : null;
    const extendBounds = reservationPolicy ? reservationDateBounds(reservationPolicy) : null;
    const dayAfterCurrentExpiry = deal.reservationExpiresAt
        // UTC day, like reservationDateBounds — the picked day is sent as midnight UTC.
        ? new Date(new Date(deal.reservationExpiresAt).getTime() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
        : null;
    const extendMin = [extendBounds?.min, dayAfterCurrentExpiry]
        .filter((value): value is string => !!value)
        .sort()
        .at(-1);
    const extendMax = extendBounds?.max;
    // The term limit binds everyone; the count limit stops at
    // deals.extend_beyond_limit (SH-11), with a reason.
    const termRoom = !(extendMin && extendMax && extendMin > extendMax);
    const atLimit = extensionsLeft === 0;
    const canExtendPastLimit = hasPermission(user, "deals.extend_beyond_limit");
    const pastLimit = atLimit && canExtendPastLimit;
    const canExtend = termRoom && (!atLimit || canExtendPastLimit);
    const canAskForExtension = termRoom && atLimit && !canExtendPastLimit;

    const openExtendDialog = () => {
        if (extendMin) setNewExpiry([parseDate(extendMin)]);
        setExtendReason("");
        setExtendOpen(true);
    };

    const paymentMethodCollection = createListCollection({
        items: Object.entries(PAYMENT_METHOD_LABEL_KEYS).map(([value, key]) => ({ label: t(key), value })),
    });

    const paymentTypeCollection = createListCollection({
        items: Object.entries(PAYMENT_TYPE_LABEL_KEYS)
            .filter(([value]) => !refundOnly || value === "REFUND")
            .map(([value, key]) => ({ label: t(key), value })),
    });

    const isOpen = ["RESERVED", "CONTRACT_SIGNED", "ACTIVE"].includes(deal.status);
    // E2E-21: a new discount on a reservation with none waiting for a decision.
    const canChangeDiscount = deal.status === "RESERVED" && canManage && deal.discountApprovalStatus !== "PENDING";
    const tab = TAB_VALUES.includes(searchParams.get("tab") as DealTab)
        ? (searchParams.get("tab") as DealTab)
        : DEFAULT_TAB;
    const setTab = (value: string) =>
        setSearchParams((params) => {
            params.set("tab", value);
            return params;
        }, { replace: true });

    const generateMenu = canGenerateDocuments && !["CANCELLED", "EXPIRED"].includes(deal.status) && (
        <Menu>
            <MenuTrigger asChild>
                <Button
                    variant="secondary"
                    size="sm"
                    disabled={actions.generateDocument.isPending}
                    isLoading={actions.generateDocument.isPending}
                >
                    <FileTextIcon className="size-3.5" />
                    {t("detailsPage.generateDocument")}
                </Button>
            </MenuTrigger>
            <MenuContent>
                <MenuItem value="reservation" onSelect={() => actions.generateDocument.mutate("RESERVATION")}>
                    {t("detailsPage.generateReservation")}
                </MenuItem>
                {/* The contract template prints the contract number and date. */}
                {["CONTRACT_SIGNED", "ACTIVE", "COMPLETED"].includes(deal.status) && (
                    <MenuItem value="contract" onSelect={() => actions.generateDocument.mutate("CONTRACT")}>
                        {t("detailsPage.generateContract")}
                    </MenuItem>
                )}
                {/* E2E-5: the contract's annex, printed from the schedule. */}
                {deal.paymentSchedules.length > 0 && (
                    <MenuItem value="schedule" onSelect={() => actions.generateDocument.mutate("PAYMENT_SCHEDULE")}>
                        {t("detailsPage.generateSchedule")}
                    </MenuItem>
                )}
            </MenuContent>
        </Menu>
    );

    // The header's actions, as menu items: the stage's next steps (buttons
    // on desktop, in ⋮ on phones) and the rarer ones (always in ⋮).
    const signBlocked = deal.discountApprovalStatus === "PENDING";
    const stageItems = (
        <>
            {deal.status === "RESERVED" && canManage && (
                <>
                    <MenuItem value="sign" disabled={signBlocked} onSelect={() => setSignOpen(true)}>
                        {t("detailsPage.signContract")}
                    </MenuItem>
                    {canAskForExtension ? (
                        <MenuItem
                            value="askExtension"
                            disabled={actions.requestExtension.isPending || actions.requestExtension.isSuccess}
                            onSelect={() => actions.requestExtension.mutate()}
                        >
                            {actions.requestExtension.isSuccess ? t("detailsPage.askedToExtend") : t("detailsPage.askToExtend")}
                        </MenuItem>
                    ) : (
                        <MenuItem value="extend" disabled={!canExtend} onSelect={openExtendDialog}>
                            {t("detailsPage.extendReservation")}
                        </MenuItem>
                    )}
                </>
            )}
            {deal.status === "CONTRACT_SIGNED" && canManage && (
                <MenuItem value="activate" onSelect={() => setActivateOpen(true)}>
                    {t("detailsPage.activateDeal")}
                </MenuItem>
            )}
            {deal.status === "ACTIVE" && canManagePayments && (
                <>
                    <MenuItem value="recordPayment" onSelect={openPaymentDialog}>
                        {t("paymentsHistory.record")}
                    </MenuItem>
                    {deal.paymentSchedules.length === 0 && (
                        <MenuItem value="schedule" onSelect={() => setScheduleOpen(true)}>
                            {t("paymentSchedule.generate")}
                        </MenuItem>
                    )}
                </>
            )}
        </>
    );
    const hasStageItems =
        (deal.status === "RESERVED" && canManage) ||
        (deal.status === "CONTRACT_SIGNED" && canManage) ||
        (deal.status === "ACTIVE" && canManagePayments);
    const hasMoreItems = isOpen && (canCancel || (deal.status === "ACTIVE" && canManage) || canChangeDiscount);
    const moreItems = (
        <>
            {canChangeDiscount && (
                <MenuItem value="discount" onSelect={() => setDiscountOpen(true)}>
                    {t("requestDiscount.menuItem")}
                </MenuItem>
            )}
            {canChangeDiscount && canCancel && <MenuSeparator />}
            {deal.status === "ACTIVE" && canManage && (
                <MenuItem value="complete" onSelect={() => actions.complete.mutate()}>
                    {t("detailsPage.markCompleted")}
                </MenuItem>
            )}
            {deal.status === "ACTIVE" && canManage && canCancel && <MenuSeparator />}
            {canCancel && (
                <MenuItem value="cancel" variant="destructive" onSelect={() => setCancelOpen(true)}>
                    {t("detailsPage.cancelDeal")}
                </MenuItem>
            )}
        </>
    );

    return (
        <div className="space-y-6">
            {/* Header: who and what at a glance, and the one next step for this stage. */}
            <DetailPageHeader
                backTo="/deals"
                title={t("detailsPage.dealNumber", { number: deal.dealNumber })}
                meta={
                    <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
                        <Badge className={`${visual?.bg} text-white`}>{visual && t(visual.headingKey)}</Badge>
                        <p className="min-w-0 truncate text-sm text-muted-foreground">
                            {[
                                t("unitCard.unitNumber", { number: deal.unit.number }),
                                blockLabel(t, deal.unit.block),
                                deal.project.name,
                                deal.client.fullName,
                            ].filter(Boolean).join(" · ")}
                        </p>
                    </div>
                }
                actions={
                    <>
                        {/* From md up the stage actions as buttons beside ⋮; on phones everything is in one ⋮ menu. */}
                        <div className="hidden items-center gap-2 md:flex">
                            {deal.status === "RESERVED" && canManage && (
                                <>
                                    {canAskForExtension ? (
                                        <Button
                                            variant="secondary"
                                            disabled={actions.requestExtension.isPending || actions.requestExtension.isSuccess}
                                            isLoading={actions.requestExtension.isPending}
                                            title={t("detailsPage.askToExtendHint")}
                                            onClick={() => actions.requestExtension.mutate()}
                                        >
                                            {actions.requestExtension.isSuccess ? t("detailsPage.askedToExtend") : t("detailsPage.askToExtend")}
                                        </Button>
                                    ) : (
                                        <Button
                                            variant="secondary"
                                            disabled={!canExtend}
                                            title={!canExtend ? t("detailsPage.extendUnavailable") : undefined}
                                            onClick={openExtendDialog}
                                        >
                                            {t("detailsPage.extendReservation")}
                                        </Button>
                                    )}
                                    <Button
                                        onClick={() => setSignOpen(true)}
                                        disabled={deal.discountApprovalStatus === "PENDING"}
                                        title={deal.discountApprovalStatus === "PENDING" ? t("discountBanner.signBlocked") : undefined}
                                    >
                                        {t("detailsPage.signContract")}
                                    </Button>
                                </>
                            )}
                            {deal.status === "CONTRACT_SIGNED" && canManage && (
                                <Button onClick={() => setActivateOpen(true)}>
                                    {t("detailsPage.activateDeal")}
                                </Button>
                            )}
                            {deal.status === "ACTIVE" && canManagePayments && (
                                deal.paymentSchedules.length === 0 ? (
                                    <Button variant="secondary" onClick={() => setScheduleOpen(true)}>
                                        {t("paymentSchedule.generate")}
                                    </Button>
                                ) : null
                            )}
                            {deal.status === "ACTIVE" && canManagePayments && (
                                <Button onClick={openPaymentDialog}>{t("paymentsHistory.record")}</Button>
                            )}
                        </div>
                        {hasMoreItems && (
                            <Menu>
                                <MenuTrigger asChild>
                                    <Button variant="outline" size="icon-sm" className="hidden md:inline-flex" aria-label={t("detailsPage.moreActions")}>
                                        <MoreVerticalIcon className="size-4" />
                                    </Button>
                                </MenuTrigger>
                                <MenuContent>{moreItems}</MenuContent>
                            </Menu>
                        )}
                        {(hasStageItems || hasMoreItems) && (
                            <Menu positioning={{placement: "bottom-end"}}>
                                <MenuTrigger asChild>
                                    <Button variant="outline" size="icon-sm" className="md:hidden" aria-label={t("detailsPage.moreActions")}>
                                        <MoreVerticalIcon className="size-4" />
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
                }
            />

            <DealStageTracker deal={deal} />

            <DealDiscountBanner
                deal={deal}
                canApprove={canDecideDiscount}
                decision={deal.discountDecision}
                isDeciding={actions.approveDiscount.isPending || actions.rejectDiscount.isPending}
                onApprove={(percent) => actions.approveDiscount.mutate(percent)}
                onReject={() => setRejectOpen(true)}
                onRequestAgain={deal.status === "RESERVED" && canManage ? () => setDiscountOpen(true) : undefined}
            />

            <RequestDiscountDialog
                key={discountOpen ? "open" : "closed"}
                open={discountOpen}
                onOpenChange={setDiscountOpen}
                listPrice={deal.listPrice}
                clientId={deal.client.id}
                currentPercent={deal.discountApprovalStatus === "REJECTED" ? 0 : (deal.discountPercent ?? 0)}
                isPending={actions.requestDiscount.isPending}
                onSubmit={(values) => actions.requestDiscount.mutate(values, {onSuccess: () => setDiscountOpen(false)})}
            />

            <DealMoneyHeldBanner
                status={deal.status}
                totalPaid={totalPaid}
                canRefund={canManagePayments}
                onRecordRefund={openRefundDialog}
            />

            <DealKeyFigures deal={deal} totalPaid={totalPaid} remaining={remaining} />

            {/* One full-width work area; the reference facts that used to sit in
                a right-hand column live in the Overview tab, tasks in Tasks. */}
            <div className="min-w-0">
                    <Tabs value={tab} onValueChange={({ value }) => setTab(value)} className="gap-4">
                        {/* Scrolls sideways on a phone, in ScrollArea like the other tab strips. */}
                        <ScrollArea className="max-w-full">
                            <TabsList variant="page" className="justify-start">
                                <TabsTrigger value="overview" className="grow-0 px-3">
                                    {t("tabs.overview")}
                                </TabsTrigger>
                                <TabsTrigger value="payments" className="grow-0 px-3">
                                    {t("tabs.payments")}
                                    <TabCount count={deal.payments.length} />
                                </TabsTrigger>
                                <TabsTrigger value="documents" className="grow-0 px-3">
                                    {t("tabs.documents")}
                                    <TabCount count={documentsCount} />
                                </TabsTrigger>
                                <TabsTrigger value="tasks" className="grow-0 px-3">
                                    {t("tabs.tasks")}
                                    <TabCount count={dealTasks.length} />
                                </TabsTrigger>
                                <TabsTrigger value="activity" className="grow-0 px-3">
                                    {t("tabs.activity")}
                                    <TabCount count={deal.activities.length} />
                                </TabsTrigger>
                            </TabsList>
                        </ScrollArea>

                        <TabsContent value="overview">
                            <DealDetailsSidebar
                                deal={deal}
                                canReassign={canReassign}
                                onReassign={() => setReassignOpen(true)}
                            />
                        </TabsContent>

                        <TabsContent value="payments" className="space-y-4">
                            <DealPaymentScheduleCard
                                status={deal.status}
                                schedules={deal.paymentSchedules}
                                onGenerateSchedule={canManagePayments ? () => setScheduleOpen(true) : undefined}
                            />
                            <DealPaymentsHistoryCard
                                payments={deal.payments}
                                canRecordPayment={takesPayments && canManagePayments}
                                onRecordPayment={openPaymentDialog}
                                canRecordRefund={canRecordRefund}
                                onRecordRefund={openRefundDialog}
                                dealId={deal.id}
                                canIssueReceipts={canManagePayments}
                                canVoid={canVoidPayments}
                                onVoid={(payment) => { setVoidReason(""); setVoidTarget(payment); }}
                                voidedPayments={deal.voidedPayments}
                            />
                            <DealRemindersCard dealId={deal.id} />
                        </TabsContent>

                        <TabsContent value="documents" className="space-y-4">
                            {generateMenu && <DealLegalDetailsBanner />}
                            <EntityDocumentsCard ownerType="DEAL" ownerId={deal.id} headerActions={generateMenu} />
                        </TabsContent>

                        <TabsContent value="tasks">
                            <DealTasksCard dealId={deal.id} />
                        </TabsContent>

                        <TabsContent value="activity">
                            <DealHistoryCard activities={deal.activities} />
                        </TabsContent>
                    </Tabs>
            </div>

            {/* Activate dialog: there is no way back to CONTRACT_SIGNED. */}
            <Dialog open={activateOpen} onOpenChange={({ open }) => setActivateOpen(open)}>
                <DialogContent size="sm">
                    <DialogHeader title={t("detailsPage.activateDialogTitle")} description={t("detailsPage.activateDialogDescription")} />
                    <DialogFooter>
                        <Button variant="secondary" onClick={() => setActivateOpen(false)}>
                            {t("detailsPage.back")}
                        </Button>
                        <Button
                            disabled={actions.activate.isPending}
                            isLoading={actions.activate.isPending}
                            onClick={() => actions.activate.mutate(undefined, { onSuccess: () => setActivateOpen(false) })}
                        >
                            {t("detailsPage.activateDeal")}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Reject discount dialog */}
            <Dialog open={rejectOpen} onOpenChange={({ open }) => setRejectOpen(open)}>
                <DialogContent size="sm">
                    <DialogHeader title={t("discountBanner.rejectDialogTitle")} description={t("discountBanner.rejectDialogDescription")} />
                    <DialogBody>
                        <FieldSet className="pt-4">
                            <FieldGroup>
                                <Field>
                                    <FieldLabel>{t("discountBanner.rejectReason")}</FieldLabel>
                                    <Textarea value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} />
                                </Field>
                            </FieldGroup>
                        </FieldSet>
                    </DialogBody>
                    <DialogFooter>
                        <Button variant="secondary" onClick={() => setRejectOpen(false)}>
                            {t("detailsPage.back")}
                        </Button>
                        <Button
                            variant="destructive"
                            disabled={rejectReason.trim().length < 2 || actions.rejectDiscount.isPending}
                            isLoading={actions.rejectDiscount.isPending}
                            onClick={() =>
                                actions.rejectDiscount.mutate(rejectReason.trim(), {
                                    onSuccess: () => {
                                        setRejectOpen(false);
                                        setRejectReason("");
                                    },
                                })
                            }
                        >
                            {t("discountBanner.reject")}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Cancel dialog */}
            <Dialog open={cancelOpen} onOpenChange={({ open }) => setCancelOpen(open)}>
                <DialogContent size="sm">
                    <DialogHeader title={t("detailsPage.cancelDialogTitle")} description={t("detailsPage.cancelDialogDescription")} />
                    <DialogBody>
                        <FieldSet className="pt-4">
                            <FieldGroup>
                                <Field>
                                    <FieldLabel>{t("detailsPage.reasonOptional")}</FieldLabel>
                                    <Textarea
                                        value={cancelReason}
                                        onChange={(e) => setCancelReason(e.target.value)}
                                    />
                                </Field>
                            </FieldGroup>
                        </FieldSet>
                    </DialogBody>
                    <DialogFooter>
                        <Button variant="secondary" onClick={() => setCancelOpen(false)}>
                            {t("detailsPage.back")}
                        </Button>
                        <Button
                            variant="destructive"
                            disabled={actions.cancel.isPending}
                            isLoading={actions.cancel.isPending}
                            onClick={() =>
                                actions.cancel.mutate(cancelReason || undefined, {
                                    onSuccess: () => {
                                        setCancelOpen(false);
                                        setCancelReason("");
                                    },
                                })
                            }
                        >
                            {t("detailsPage.confirmCancellation")}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Extend dialog */}
            <Dialog open={extendOpen} onOpenChange={({ open }) => setExtendOpen(open)}>
                <DialogContent size="sm">
                    <DialogHeader
                        description={deal.reservationExpiresAt ? t("detailsPage.currentlyExpires", { date: formatDate(deal.reservationExpiresAt, i18n.language).date }) : undefined}
                        title={t("detailsPage.extendDialogTitle")}
                    />
                    <DialogBody>
                        <FieldSet className="pt-4">
                            <FieldGroup>
                                <Field>
                                    <FieldLabel>{t("detailsPage.newDate")}</FieldLabel>
                                    <DatePicker
                                        onValueChange={({ value }) => setNewExpiry(value)}
                                        value={newExpiry}
                                        min={extendMin ? parseDate(extendMin) : undefined}
                                        max={extendMax ? parseDate(extendMax) : undefined}
                                    >
                                        <DatePickerTrigger asChild>
                                            <Button className="w-full flex justify-between" variant="outline">
                                                {formatDate(newExpiry[0].toString(), i18n.language).date}
                                                <CalendarIcon />
                                            </Button>
                                        </DatePickerTrigger>
                                        <DatePickerContent>
                                            <CalendarViewControl>
                                                <CalendarPrevTrigger />
                                                <CalendarMonthSelect />
                                                <CalendarYearSelect />
                                                <CalendarNextTrigger />
                                            </CalendarViewControl>
                                            <CalendarTable>
                                                <CalendarWeekDays />
                                                <CalendarTableDays />
                                            </CalendarTable>
                                        </DatePickerContent>
                                    </DatePicker>
                                    {reservationPolicy && pastLimit && (
                                        <FieldDescription>
                                            {t("detailsPage.extendingPastLimit", {
                                                max: reservationPolicy.reservationMaxExtensions,
                                                maxDays: reservationPolicy.reservationMaxDays,
                                            })}
                                        </FieldDescription>
                                    )}
                                    {reservationPolicy && extensionsLeft !== null && !pastLimit && (
                                        <FieldDescription>
                                            {t("detailsPage.extensionsLeft", {
                                                left: extensionsLeft,
                                                max: reservationPolicy.reservationMaxExtensions,
                                                maxDays: reservationPolicy.reservationMaxDays,
                                            })}
                                        </FieldDescription>
                                    )}
                                </Field>
                                {pastLimit && (
                                    <Field>
                                        <FieldLabel>{t("detailsPage.extendReason")}</FieldLabel>
                                        <Textarea
                                            value={extendReason}
                                            onChange={(e) => setExtendReason(e.target.value)}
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
                        <Button variant="secondary" onClick={() => setExtendOpen(false)}>
                            {t("detailsPage.back")}
                        </Button>
                        <Button
                            disabled={!newExpiry || actions.extend.isPending || (pastLimit && !extendReason.trim())}
                            isLoading={actions.extend.isPending}
                            onClick={() =>
                                actions.extend.mutate({
                                    reservationExpiresAt: new Date(newExpiry[0].toString()).toISOString(),
                                    reason: pastLimit ? extendReason.trim() : undefined,
                                }, {
                                    onSuccess: () => {
                                        setExtendOpen(false);
                                        setNewExpiry([parseDate(companyToday(user?.company?.timezone))]);
                                    },
                                })
                            }
                        >
                            {t("detailsPage.extend")}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Sign contract dialog */}
            <Dialog open={signOpen} onOpenChange={({ open }) => setSignOpen(open)}>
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
                                    <DatePicker
                                        onValueChange={({ value }) => setContractDate(value)}
                                        value={contractDate}
                                        max={parseDate(companyToday(user?.company?.timezone))}
                                    >
                                        <DatePickerTrigger asChild>
                                            <Button className="w-full flex justify-between" variant="outline">
                                                {formatDate(contractDate[0].toString(), i18n.language).date}
                                                <CalendarIcon />
                                            </Button>
                                        </DatePickerTrigger>
                                        <DatePickerContent>
                                            <CalendarViewControl>
                                                <CalendarPrevTrigger />
                                                <CalendarMonthSelect />
                                                <CalendarYearSelect />
                                                <CalendarNextTrigger />
                                            </CalendarViewControl>
                                            <CalendarTable>
                                                <CalendarWeekDays />
                                                <CalendarTableDays />
                                            </CalendarTable>
                                        </DatePickerContent>
                                    </DatePicker>
                                </Field>
                            </FieldGroup>
                        </FieldSet>
                    </DialogBody>
                    <DialogFooter>
                        <Button variant="secondary" onClick={() => setSignOpen(false)}>
                            {t("detailsPage.back")}
                        </Button>
                        <Button
                            disabled={!contractNumber || !contractDate || actions.sign.isPending}
                            isLoading={actions.sign.isPending}
                            onClick={() =>

                                actions.sign.mutate(
                                    { contractNumber, contractDate: new Date(contractDate[0].toString()).toISOString() },
                                    {
                                        onSuccess: () => {
                                            setSignOpen(false);
                                            setContractNumber("");
                                            setContractDate([parseDate(companyToday(user?.company?.timezone))]);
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

            {/* Generate payment schedule dialog */}
            <Dialog open={scheduleOpen} onOpenChange={({ open }) => setScheduleOpen(open)}>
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
                            <DatePicker onValueChange={({ value }) => setFirstPaymentDate(value)} value={firstPaymentDate ?? []}>
                                <DatePickerTrigger asChild>
                                    <Button className="w-full flex justify-between" variant="outline">
                                        {formatDate(firstPaymentDate[0].toString(), i18n.language).date}
                                        <CalendarIcon />
                                    </Button>
                                </DatePickerTrigger>
                                <DatePickerContent>
                                    <CalendarViewControl>
                                        <CalendarPrevTrigger />
                                        <CalendarMonthSelect />
                                        <CalendarYearSelect />
                                        <CalendarNextTrigger />
                                    </CalendarViewControl>
                                    <CalendarTable>
                                        <CalendarWeekDays />
                                        <CalendarTableDays />
                                    </CalendarTable>
                                </DatePickerContent>
                            </DatePicker>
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
                        <Button variant="secondary" onClick={() => setScheduleOpen(false)}>{t("detailsPage.back")}</Button>
                        <Button
                            disabled={!installments || !firstPaymentDate || actions.generateSchedule.isPending}
                            isLoading={actions.generateSchedule.isPending}
                            onClick={() =>
                                actions.generateSchedule.mutate(
                                    { installments, firstPaymentDate: new Date(firstPaymentDate[0].toString()).toISOString(), intervalMonths },
                                    { onSuccess: () => setScheduleOpen(false) },
                                )
                            }
                        >
                            {t("detailsPage.generate")}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Void payment dialog (FIN-3) */}
            <Dialog open={voidTarget !== null} onOpenChange={({ open }) => { if (!open) setVoidTarget(null); }}>
                <DialogContent size="sm">
                    <DialogHeader
                        title={t("detailsPage.voidDialogTitle", { amount: voidTarget ? formatCurrency(voidTarget.amount) : "" })}
                        description={t("detailsPage.voidDialogDescription")}
                    />
                    <DialogBody className="flex flex-col gap-3">
                        <Field>
                            <FieldLabel>{t("detailsPage.voidReason")}</FieldLabel>
                            <Textarea
                                rows={3}
                                maxLength={500}
                                placeholder={t("detailsPage.voidReasonPlaceholder")}
                                value={voidReason}
                                onChange={(e) => setVoidReason(e.target.value)}
                            />
                            <FieldDescription>{t("detailsPage.voidReasonHint")}</FieldDescription>
                        </Field>
                    </DialogBody>
                    <DialogFooter>
                        <Button variant="secondary" onClick={() => setVoidTarget(null)}>{t("detailsPage.back")}</Button>
                        <Button
                            variant="destructive"
                            disabled={voidReason.trim().length < 5 || actions.voidPayment.isPending}
                            isLoading={actions.voidPayment.isPending}
                            onClick={() =>
                                voidTarget && actions.voidPayment.mutate(
                                    { paymentId: voidTarget.id, reason: voidReason.trim() },
                                    { onSuccess: () => setVoidTarget(null) },
                                )
                            }
                        >
                            {t("detailsPage.voidConfirm")}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Record payment dialog */}
            <Dialog open={paymentOpen} onOpenChange={({ open }) => setPaymentOpen(open)}>
                <DialogContent size="sm">
                    <DialogHeader title={t(paymentType === "REFUND" ? "detailsPage.refundDialogTitle" : "detailsPage.paymentDialogTitle")}/>
                    <DialogBody className="flex flex-col gap-3">
                        <Field>
                            <FieldLabel>{t("detailsPage.amount")}</FieldLabel>
                            <NumberInput
                                value={String(paymentAmount)}
                                min={0}
                                onValueChange={({ valueAsNumber }) => setPaymentAmount(Number.isNaN(valueAsNumber) ? 0 : valueAsNumber)}
                            >
                                <NumberInputGroup><NumberInputInput /></NumberInputGroup>
                            </NumberInput>
                            <FieldDescription>
                                {paymentType === "REFUND"
                                    ? t("detailsPage.amountHintRefund", { paid: formatCurrency(totalPaid) })
                                    : [
                                        t("detailsPage.amountHintRemaining", { remaining: formatCurrency(remaining) }),
                                        nextInstallment && t("detailsPage.amountHintNext", {
                                            amount: formatCurrency(nextInstallmentDue),
                                            date: formatDate(nextInstallment.dueDate, i18n.language).date,
                                        }),
                                    ].filter(Boolean).join(" · ")}
                            </FieldDescription>
                        </Field>
                        <Field>
                            <FieldLabel>{t("detailsPage.paymentMethodLabel")}</FieldLabel>
                            <Select
                                collection={paymentMethodCollection}
                                value={paymentMethod ? [paymentMethod] : []}
                                onValueChange={({ value }) => setPaymentMethod((value[0] as PaymentMethod) ?? "")}
                            >
                                <SelectTrigger className="w-full"><SelectValue placeholder={t("detailsPage.selectMethod")} /></SelectTrigger>
                                <SelectContent>
                                    {paymentMethodCollection.items.map((item) => (
                                        <SelectItem key={item.value} item={item}>{item.label}</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </Field>
                        <Field>
                            <FieldLabel>{t("detailsPage.paymentTypeLabel")}</FieldLabel>
                            <Select
                                collection={paymentTypeCollection}
                                value={paymentType ? [paymentType] : []}
                                onValueChange={({ value }) => setPaymentType((value[0] as PaymentType) ?? "")}
                            >
                                <SelectTrigger className="w-full"><SelectValue placeholder={t("detailsPage.selectType")} /></SelectTrigger>
                                <SelectContent>
                                    {paymentTypeCollection.items.map((item) => (
                                        <SelectItem key={item.value} item={item}>{item.label}</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </Field>
                        <Field>
                            <FieldLabel>{t("detailsPage.paymentDate")}</FieldLabel>
                            {/* Only money already received: the API refuses later dates. */}
                            <DatePicker
                                onValueChange={({ value }) => setPaidAt(value)}
                                value={paidAt ?? []}
                                max={parseDate(companyToday(user?.company?.timezone))}
                            >
                                <DatePickerTrigger asChild>
                                    <Button className="w-full flex justify-between" variant="outline">
                                        {formatDate(paidAt[0].toString(), i18n.language).date}
                                        <CalendarIcon />
                                    </Button>
                                </DatePickerTrigger>
                                <DatePickerContent>
                                    <CalendarViewControl>
                                        <CalendarPrevTrigger />
                                        <CalendarMonthSelect />
                                        <CalendarYearSelect />
                                        <CalendarNextTrigger />
                                    </CalendarViewControl>
                                    <CalendarTable>
                                        <CalendarWeekDays />
                                        <CalendarTableDays />
                                    </CalendarTable>
                                </DatePickerContent>
                            </DatePicker>
                        </Field>
                        <Field>
                            <FieldLabel>{t("detailsPage.reference")}</FieldLabel>
                            <Input placeholder={t("detailsPage.referencePlaceholder")} value={reference} onChange={(e) => setReference(e.target.value)} />
                        </Field>
                        <Field>
                            <FieldLabel>{t("detailsPage.paymentNote")}</FieldLabel>
                            <Textarea
                                rows={2}
                                maxLength={2000}
                                placeholder={t("detailsPage.paymentNotePlaceholder")}
                                value={paymentNote}
                                onChange={(e) => setPaymentNote(e.target.value)}
                            />
                        </Field>
                    </DialogBody>
                    <DialogFooter>
                        <Button variant="secondary" onClick={() => setPaymentOpen(false)}>{t("detailsPage.back")}</Button>
                        <Button
                            disabled={!paymentAmount || !paymentMethod || !paymentType || !paidAt || actions.recordPayment.isPending}
                            isLoading={actions.recordPayment.isPending}
                            onClick={() =>
                                actions.recordPayment.mutate(
                                    {
                                        amount: paymentAmount,
                                        paymentMethod: paymentMethod as PaymentMethod,
                                        paymentType: paymentType as PaymentType,
                                        paidAt: new Date(paidAt[0].toString()).toISOString(),
                                        reference: reference || undefined,
                                        note: paymentNote.trim() || undefined,
                                    },
                                    {
                                        onSuccess: () => {
                                            setPaymentOpen(false);
                                            setPaymentAmount(0);
                                            setPaymentMethod("");
                                            setPaymentType("");
                                            setReference("");
                                            setPaymentNote("");
                                            setPaidAt([parseDate(companyToday(user?.company?.timezone))]);
                                        }
                                    },
                                )
                            }
                        >
                            {t("detailsPage.record")}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Reassign manager dialog */}
            <ReassignManagerDialog
                open={reassignOpen}
                entityName={deal.dealNumber}
                branchId={deal.branchId}
                currentManagerId={deal.manager?.id ?? null}
                isSubmitting={actions.reassign.isPending}
                onOpenChange={setReassignOpen}
                onConfirm={(managerId) =>
                    actions.reassign.mutate({ managerId, previousManagerId: deal.manager?.id ?? null }, {
                        onSuccess: () => setReassignOpen(false),
                    })
                }
            />
        </div>
    );
}