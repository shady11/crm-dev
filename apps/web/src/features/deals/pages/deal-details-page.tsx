import {useState} from "react";
import {ScrollArea} from "@/components/ui/scroll-area.tsx";
import {useParams, useSearchParams} from "react-router-dom";
import {Badge} from "@/components/ui/badge";
import {DetailPageHeader} from "@/components/shared/detail-page-header.tsx";
import {useDeal} from "@/features/deals/hooks/use-deal";
import {useDealActions} from "@/features/deals/hooks/use-deal-actions";
import {usePaymentForm} from "@/features/deals/hooks/use-payment-form.ts";
import {DEAL_STATUS_VISUALS} from "@/features/deals/types/deal.types";
import {DealHistoryCard} from "@/features/deals/components/deal-details/deal-history-card.tsx";
import {EditScheduleDialog} from "@/features/deals/components/deal-details/edit-schedule-dialog.tsx";
import {GenerateScheduleDialog} from "@/features/deals/components/deal-details/generate-schedule-dialog.tsx";
import {DealPaymentScheduleCard} from "@/features/deals/components/deal-details/deal-payment-schedule-card.tsx";
import {DealPaymentsHistoryCard} from "@/features/deals/components/deal-details/deal-payments-history-card.tsx";
import type {DealDetails} from "../api/deals.api";
import {DealTasksCard} from "@/features/deals/components/deal-tasks-card.tsx";
import {useDealTasks} from "@/features/tasks/hooks/use-deal-tasks.ts";
import {DealDiscountBanner} from "@/features/deals/components/deal-details/deal-discount-banner.tsx";
import {RequestDiscountDialog} from "@/features/deals/components/deal-details/request-discount-dialog.tsx";
import {DealMoneyHeldBanner} from "@/features/deals/components/deal-details/deal-money-held-banner.tsx";
import {DealLegalDetailsBanner} from "@/features/deals/components/deal-details/deal-legal-details-banner.tsx";
import {DealGenerateDocumentMenu, DealHeaderActions} from "@/features/deals/components/deal-details/deal-header-actions.tsx";
import {
    ActivateDealDialog,
    CancelDealDialog,
    ExtendReservationDialog,
    RejectDiscountDialog,
    SignContractDialog
} from "@/features/deals/components/deal-details/deal-lifecycle-dialogs.tsx";
import {
    RecordPaymentDialog,
    VoidPaymentDialog
} from "@/features/deals/components/deal-details/deal-payment-dialogs.tsx";
import {EntityDocumentsCard} from "@/features/documents/components/entity-documents-card.tsx";
import {useEntityDocuments} from "@/features/documents/hooks/use-entity-documents.ts";
import {Tabs, TabsContent, TabsList, TabsTrigger} from "@/components/ui/tabs.tsx";
import {DealStageTracker} from "@/features/deals/components/deal-details/deal-stage-tracker.tsx";
import {DealKeyFigures} from "@/features/deals/components/deal-details/deal-key-figures.tsx";
import {DealDetailsSidebar} from "@/features/deals/components/deal-details/deal-details-sidebar.tsx";
import {CoBuyersDialog} from "@/features/deals/components/deal-details/deal-co-buyers.tsx";
import {DealHandoverCard, HandOverDialog, RemeasureDialog} from "@/features/deals/components/deal-details/deal-handover.tsx";
import {useTranslation} from "react-i18next";
import {DealRemindersCard} from "@/features/payment-reminders/components/deal-reminders-card.tsx";
import {blockLabel} from "@/features/units/utils/block-label.ts";
import {useAuth} from "@/features/auth/hooks/use-auth.ts";
import {useReservationPolicy} from "@/features/deals/hooks/use-reservation-policy.ts";
import {dealMoney, suggestedPayment} from "@/features/deals/utils/deal-money.ts";
import {reservationExtension} from "@/features/deals/utils/reservation-extension.ts";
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
    const { t } = useTranslation(["deals", "payments"]);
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
    const reservationPolicy = useReservationPolicy(canManage).data;

    // The dialogs keep their own fields; the page only says which one is open.
    const [rejectOpen, setRejectOpen] = useState(false);
    const [discountOpen, setDiscountOpen] = useState(false);
    const [activateOpen, setActivateOpen] = useState(false);
    const [cancelOpen, setCancelOpen] = useState(false);
    const [signOpen, setSignOpen] = useState(false);
    const [scheduleOpen, setScheduleOpen] = useState(false);
    const [editScheduleOpen, setEditScheduleOpen] = useState(false);
    const [reassignOpen, setReassignOpen] = useState(false);
    // Counts openings, so the co-buyers dialog starts from the deal each time.
    const [coBuyersOpening, setCoBuyersOpening] = useState(0);
    const [coBuyersOpen, setCoBuyersOpen] = useState(false);
    // Remeasure and handover dialogs, keyed by opening like co-buyers.
    const [remeasureOpening, setRemeasureOpening] = useState(0);
    const [remeasureOpen, setRemeasureOpen] = useState(false);
    const [handOverOpening, setHandOverOpening] = useState(0);
    const [handOverOpen, setHandOverOpen] = useState(false);
    // Bumped on each opening, so these dialogs start from fresh fields.
    const [extendOpen, setExtendOpen] = useState(false);
    const [extendSession, setExtendSession] = useState(0);
    const [voidTarget, setVoidTarget] = useState<DealDetails["payments"][number] | null>(null);
    const [voidSession, setVoidSession] = useState(0);
    const paymentForm = usePaymentForm(user?.company?.timezone);

    // The open tab lives in the URL, so a link can point at a deal's payments or documents.
    const [searchParams, setSearchParams] = useSearchParams();
    const documentsCount = useEntityDocuments("DEAL", dealId!).documents.length;

    const deal = dealQuery.data;
    if (dealQuery.isLoading) return <PageSkeleton />;
    if (dealQuery.isError || !deal) return <PageError onRetry={() => dealQuery.refetch()} />;

    const visual = DEAL_STATUS_VISUALS[deal.status];
    const money = dealMoney(deal);
    const canRecordRefund = canManagePayments && money.refundable;
    // A completed deal can only give back what it holds beyond the price.
    const openRefundDialog = () =>
        paymentForm.openWith({ amount: money.overpaid > 0 ? money.overpaid : money.totalPaid, type: "REFUND" });
    const openPaymentDialog = () => paymentForm.openWith(suggestedPayment(deal.status, money));
    const openVoidDialog = (payment: DealDetails["payments"][number]) => {
        setVoidSession((n) => n + 1);
        setVoidTarget(payment);
    };

    const extension = reservationExtension(deal, reservationPolicy, hasPermission(user, "deals.extend_beyond_limit"));
    const openExtendDialog = () => {
        setExtendSession((n) => n + 1);
        setExtendOpen(true);
    };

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
        <DealGenerateDocumentMenu
            status={deal.status}
            hasSchedule={deal.paymentSchedules.length > 0}
            generateDocument={actions.generateDocument}
        />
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
                    <DealHeaderActions
                        deal={deal}
                        can={{ manage: canManage, managePayments: canManagePayments, cancel: canCancel, changeDiscount: canChangeDiscount }}
                        extension={extension}
                        requestExtension={actions.requestExtension}
                        complete={actions.complete}
                        onExtend={openExtendDialog}
                        onSign={() => setSignOpen(true)}
                        onActivate={() => setActivateOpen(true)}
                        onRecordPayment={openPaymentDialog}
                        onGenerateSchedule={() => setScheduleOpen(true)}
                        onChangeDiscount={() => setDiscountOpen(true)}
                        onCancel={() => setCancelOpen(true)}
                    />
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
                totalPaid={money.totalPaid}
                canRefund={canManagePayments}
                onRecordRefund={openRefundDialog}
            />

            <DealKeyFigures deal={deal} totalPaid={money.totalPaid} remaining={money.remaining} />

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
                                onEditCoBuyers={
                                    canManage && deal.status === "RESERVED"
                                        ? () => {
                                              setCoBuyersOpening((n) => n + 1);
                                              setCoBuyersOpen(true);
                                          }
                                        : undefined
                                }
                                handover={
                                    <DealHandoverCard
                                        deal={deal}
                                        onRemeasure={
                                            canManagePayments
                                                ? () => {
                                                      setRemeasureOpening((n) => n + 1);
                                                      setRemeasureOpen(true);
                                                  }
                                                : undefined
                                        }
                                        onHandOver={
                                            canManage
                                                ? () => {
                                                      setHandOverOpening((n) => n + 1);
                                                      setHandOverOpen(true);
                                                  }
                                                : undefined
                                        }
                                        onRefundOverpaid={canRecordRefund ? openRefundDialog : undefined}
                                    />
                                }
                            />
                        </TabsContent>

                        <TabsContent value="payments" className="space-y-4">
                            <DealPaymentScheduleCard
                                status={deal.status}
                                schedules={deal.paymentSchedules}
                                onGenerateSchedule={canManagePayments ? () => setScheduleOpen(true) : undefined}
                                onEditSchedule={canManagePayments ? () => setEditScheduleOpen(true) : undefined}
                            />
                            <DealPaymentsHistoryCard
                                payments={deal.payments}
                                canRecordPayment={money.takesPayments && canManagePayments}
                                onRecordPayment={openPaymentDialog}
                                canRecordRefund={canRecordRefund}
                                onRecordRefund={openRefundDialog}
                                dealId={deal.id}
                                canIssueReceipts={canManagePayments}
                                canVoid={canVoidPayments}
                                onVoid={openVoidDialog}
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

            <ActivateDealDialog open={activateOpen} onOpenChange={setActivateOpen} activate={actions.activate} />
            <RejectDiscountDialog open={rejectOpen} onOpenChange={setRejectOpen} rejectDiscount={actions.rejectDiscount} />
            <CancelDealDialog open={cancelOpen} onOpenChange={setCancelOpen} cancel={actions.cancel} />
            <ExtendReservationDialog
                key={`extend-${extendSession}`}
                open={extendOpen}
                onOpenChange={setExtendOpen}
                reservationExpiresAt={deal.reservationExpiresAt}
                policy={reservationPolicy}
                rules={extension}
                extend={actions.extend}
            />
            <SignContractDialog open={signOpen} onOpenChange={setSignOpen} sign={actions.sign} />
            <GenerateScheduleDialog
                open={scheduleOpen}
                onOpenChange={setScheduleOpen}
                salePrice={deal.salePrice}
                money={money}
                generateSchedule={actions.generateSchedule}
            />
            <EditScheduleDialog
                open={editScheduleOpen}
                onOpenChange={setEditScheduleOpen}
                deal={deal}
                money={money}
                updateSchedule={actions.updateSchedule}
            />
            <VoidPaymentDialog
                key={`void-${voidSession}`}
                target={voidTarget}
                onClose={() => setVoidTarget(null)}
                voidPayment={actions.voidPayment}
            />
            <RecordPaymentDialog
                form={paymentForm}
                money={money}
                refundOnly={!money.takesPayments}
                recordPayment={actions.recordPayment}
            />

            <CoBuyersDialog
                key={coBuyersOpening}
                deal={deal}
                open={coBuyersOpen}
                onOpenChange={setCoBuyersOpen}
                saveCoBuyers={actions.saveCoBuyers}
            />

            <RemeasureDialog
                key={`remeasure-${remeasureOpening}`}
                deal={deal}
                open={remeasureOpen}
                onOpenChange={setRemeasureOpen}
                remeasure={actions.remeasure}
            />
            <HandOverDialog
                key={`handover-${handOverOpening}`}
                deal={deal}
                open={handOverOpen}
                onOpenChange={setHandOverOpen}
                handOver={actions.handOver}
            />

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
