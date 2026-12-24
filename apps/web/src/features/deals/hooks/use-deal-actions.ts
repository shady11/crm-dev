import {useMutation, useQueryClient} from "@tanstack/react-query";
import {isAxiosError} from "axios";
import {toast} from "@/components/ui/toast";
import {
    activateDeal,
    approveDiscount,
    requestDiscount,
    rejectDiscount,
    cancelDeal,
    completeDeal,
    createPayment,
    type CreatePaymentPayload,
    extendReservation,
    requestReservationExtension,
    generateDealDocument,
    type GeneratableDocumentType,
    generatePaymentSchedule,
    type GeneratePaymentSchedulePayload,
    updatePaymentSchedule,
    type UpdatePaymentSchedulePayload,
    handOverDeal,
    type HandOverDealPayload,
    remeasureDeal,
    type RemeasureDealPayload,
    reassignDealManager,
    setCoBuyers,
    type SetCoBuyersPayload,
    signContract,
    voidPayment
} from "@/features/deals/api/deals.api";
import {PAYMENT_REMINDERS_QUERY_KEY} from "@/features/payment-reminders/api/payment-reminders.api.ts";
import {useTranslation} from "react-i18next";
import {toastWithUndo} from "@/lib/undo-toast.ts";

export function useDealActions(dealId: string) {
    const { t } = useTranslation("deals");
    const queryClient = useQueryClient();

    const invalidate = async () => {
        await queryClient.invalidateQueries({ queryKey: ["deal", dealId] });
        await queryClient.invalidateQueries({ queryKey: ["deals"] });
        await queryClient.invalidateQueries({ queryKey: ["unit"] });
        await queryClient.invalidateQueries({ queryKey: ["project-tree"] });
        // Reassigning moves the deal's open tasks, and approving a discount
        // reissues the reservation agreement.
        await queryClient.invalidateQueries({ queryKey: ["tasks"] });
        await queryClient.invalidateQueries({ queryKey: ["documents", { ownerType: "DEAL", ownerId: dealId }] });
    };

    const extend = useMutation({
        mutationFn: ({ reservationExpiresAt, reason }: { reservationExpiresAt: string; reason?: string }) =>
            extendReservation(dealId, reservationExpiresAt, reason),
        onSuccess: async () => {
            await invalidate();
            toast.success({ title: t("toasts.reservationExtended") });
        },
        onError: () => toast.error({ title: t("toasts.extendError") }),
    });

    const requestExtension = useMutation({
        mutationFn: () => requestReservationExtension(dealId),
        onSuccess: async () => {
            await invalidate();
            toast.success({ title: t("toasts.extensionRequested") });
        },
        // 409: nobody in the company holds deals.extend_beyond_limit.
        onError: (error) => toast.error({
            title: isAxiosError(error) && error.response?.status === 409
                ? t("toasts.extensionRequestNobody")
                : t("toasts.extensionRequestError"),
        }),
    });

    const sign = useMutation({
        mutationFn: (payload: { contractNumber: string; contractDate: string; note?: string }) =>
            signContract(dealId, payload),
        onSuccess: async () => {
            await invalidate();
            toast.success({ title: t("toasts.contractSigned") });
        },
        onError: (error) => {
            // 422 from the API lists the client fields a contract still needs,
            // and whose: a co-buyer's card is named.
            const data = isAxiosError<{ missing?: string[]; clientName?: string }>(error) ? error.response?.data : undefined;
            const missing = data?.missing;
            const fields = missing?.map((field) => t(`toasts.clientField.${field}`)).join(", ");
            toast.error({
                title: t("toasts.signError"),
                description: missing?.length
                    ? data?.clientName
                        ? t("toasts.signMissingCoBuyerDetails", { fields, name: data.clientName })
                        : t("toasts.signMissingDetails", { fields })
                    : undefined,
            });
        },
    });

    const saveCoBuyers = useMutation({
        mutationFn: (payload: SetCoBuyersPayload) => setCoBuyers(dealId, payload),
        onSuccess: async () => {
            await invalidate();
            toast.success({ title: t("toasts.coBuyersSaved") });
        },
        onError: () => toast.error({ title: t("toasts.coBuyersError") }),
    });

    const remeasure = useMutation({
        mutationFn: (payload: RemeasureDealPayload) => remeasureDeal(dealId, payload),
        onSuccess: async () => {
            await invalidate();
            toast.success({ title: t("toasts.remeasured") });
        },
        onError: () => toast.error({ title: t("toasts.remeasureError") }),
    });

    const handOver = useMutation({
        mutationFn: (payload: HandOverDealPayload) => handOverDeal(dealId, payload),
        onSuccess: async () => {
            await invalidate();
            toast.success({ title: t("toasts.handedOver") });
        },
        onError: () => toast.error({ title: t("toasts.handOverError") }),
    });

    const activate = useMutation({
        mutationFn: () => activateDeal(dealId),
        onSuccess: async () => {
            await invalidate();
            toast.success({ title: t("toasts.dealActivated") });
        },
        onError: () => toast.error({ title: t("toasts.activateError") }),
    });

    const cancel = useMutation({
        mutationFn: (reason?: string) => cancelDeal(dealId, reason),
        onSuccess: async () => {
            await invalidate();
            toast.success({ title: t("toasts.dealCancelled") });
        },
        onError: () => toast.error({ title: t("toasts.cancelError") }),
    });

    const generateSchedule = useMutation({
        mutationFn: (payload: GeneratePaymentSchedulePayload) => generatePaymentSchedule(dealId, payload),
        onSuccess: async () => {
            await invalidate();
            toast.success({ title: t("toasts.scheduleGenerated") });
        },
        onError: async (error) => {
            // A payment came in while the schedule was being written: reload the
            // deal, so the form shows the new balance.
            const mismatch = isAxiosError<{ code?: string }>(error) && error.response?.data?.code === "schedule.totalMismatch";
            toast.error({
                title: t("toasts.scheduleError"),
                description: mismatch ? t("toasts.scheduleMismatch") : undefined,
            });
            if (mismatch) await invalidate();
        },
    });

    const updateSchedule = useMutation({
        mutationFn: (payload: UpdatePaymentSchedulePayload) => updatePaymentSchedule(dealId, payload),
        onSuccess: async () => {
            await invalidate();
            // Unsent reminders with the old date or amount are dropped.
            await queryClient.invalidateQueries({ queryKey: PAYMENT_REMINDERS_QUERY_KEY });
            toast.success({ title: t("toasts.scheduleSaved") });
        },
        onError: async (error) => {
            // The deal has moved on since the form was opened: load it again,
            // which starts the form over from what is saved now.
            const stale = isAxiosError(error) && error.response?.status === 409;
            toast.error({
                title: t("toasts.scheduleSaveError"),
                description: stale ? t("toasts.scheduleStale") : undefined,
            });
            if (stale) await invalidate();
        },
    });

    const voidPaymentAction = useMutation({
        mutationFn: ({ paymentId, reason }: { paymentId: string; reason: string }) => voidPayment(dealId, paymentId, reason),
        onSuccess: async () => {
            await invalidate();
            await queryClient.invalidateQueries({ queryKey: ["payments"] });
            toast.success({ title: t("toasts.paymentVoided") });
        },
        onError: () => toast.error({ title: t("toasts.voidError") }),
    });

    const recordPayment = useMutation({
        mutationFn: (payload: CreatePaymentPayload) => createPayment(dealId, payload),
        onSuccess: async () => {
            await invalidate();
            toast.success({ title: t("toasts.paymentRecorded") });
        },
        onError: () => toast.error({ title: t("toasts.paymentError") }),
    });

    const complete = useMutation({
        mutationFn: () => completeDeal(dealId),
        onSuccess: async () => {
            await invalidate();
            toast.success({ title: t("toasts.dealCompleted") });
        },
        onError: () => toast.error({ title: t("toasts.completeError") }),
    });

    // SH-A1: SALES_HEAD moving a deal between their own team's SALES_MANAGERs.
    const reassign = useMutation({
        mutationFn: ({ managerId }: { managerId: string; previousManagerId: string | null }) =>
            reassignDealManager(dealId, managerId),
        onSuccess: async (_data, { previousManagerId }) => {
            await invalidate();
            const title = t("reassignDialog.successTitle", { ns: "users" });
            if (previousManagerId) {
                toastWithUndo({
                    title,
                    undo: () => reassignDealManager(dealId, previousManagerId),
                    onUndone: invalidate,
                });
            } else {
                toast.success({ title });
            }
        },
        onError: () => toast.error({ title: t("reassignDialog.errorTitle", { ns: "users" }) }),
    });

    const generateDocument = useMutation({
        mutationFn: (type: GeneratableDocumentType) => generateDealDocument(dealId, type),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ["documents", { ownerType: "DEAL", ownerId: dealId }] });
            await queryClient.invalidateQueries({ queryKey: ["deal", dealId] });
            toast.success({ title: t("toasts.documentGenerated") });
        },
        onError: () => toast.error({ title: t("toasts.documentError"), description: t("toasts.tryAgain") }),
    });

    // A 403 here means the request is above the viewer's own limit (it can
    // change while the page is open); a retry wouldn't help, so say so.
    const discountDecisionError = (error: unknown) => {
        const status = isAxiosError(error) ? error.response?.status : undefined;
        if (status === 403) {
            void invalidate();
            toast.error({ title: t("toasts.discountAboveLimit"), description: t("toasts.discountAboveLimitHint") });
            return;
        }
        toast.error({ title: t("toasts.discountDecisionError"), description: t("toasts.tryAgain") });
    };

    const approveDiscountRequest = useMutation({
        mutationFn: (discountPercent?: number) => approveDiscount(dealId, discountPercent),
        onSuccess: async () => {
            await invalidate();
            toast.success({ title: t("toasts.discountApproved"), description: t("toasts.reservationReissued") });
        },
        onError: (error) => discountDecisionError(error),
    });

    const rejectDiscountRequest = useMutation({
        mutationFn: (reason: string) => rejectDiscount(dealId, reason),
        onSuccess: async () => {
            await invalidate();
            toast.success({ title: t("toasts.discountRejected") });
        },
        onError: (error) => discountDecisionError(error),
    });

    // E2E-21: says whether the discount applied or went for approval.
    const requestDiscountAction = useMutation({
        mutationFn: (payload: { discountPercent: number; note?: string }) => requestDiscount(dealId, payload),
        onSuccess: async (deal) => {
            await invalidate();
            if (deal.discountApprovalStatus === "PENDING") {
                toast.success({ title: t("toasts.discountSentForApproval"), description: t("toasts.discountSentForApprovalHint") });
            } else {
                toast.success({ title: t("toasts.discountApplied"), description: t("toasts.reservationReissued") });
            }
        },
        onError: () => toast.error({ title: t("toasts.discountRequestError"), description: t("toasts.tryAgain") }),
    });

    return {
        requestDiscount: requestDiscountAction,
        extend, requestExtension, sign, activate, cancel, generateSchedule, updateSchedule, recordPayment, complete, reassign, generateDocument,
        voidPayment: voidPaymentAction,
        saveCoBuyers,
        remeasure,
        handOver,
        approveDiscount: approveDiscountRequest,
        rejectDiscount: rejectDiscountRequest,
    };
}
export type DealActions = ReturnType<typeof useDealActions>;
