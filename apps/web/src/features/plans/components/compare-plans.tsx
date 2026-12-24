import {useState} from "react";
import {useMutation, useQuery, useQueryClient} from "@tanstack/react-query";
import {useTranslation} from "react-i18next";
import {ClockIcon} from "@phosphor-icons/react";
import {toast} from "@/components/ui/toast.tsx";
import {apiErrorMessage} from "@/lib/api-error.ts";
import {formatDay} from "@/utils/date-formatter.ts";
import {useAuth} from "@/features/auth/hooks/use-auth.ts";
import {Alert, AlertAction, AlertDescription, AlertTitle} from "@/components/ui/alert.tsx";
import {Badge} from "@/components/ui/badge.tsx";
import {Button} from "@/components/ui/button.tsx";
import {Spinner} from "@/components/ui/spinner.tsx";
import {Textarea} from "@/components/ui/textarea.tsx";
import {
    Dialog,
    DialogBody,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog.tsx";
import {cn} from "@/lib/utils";
import {cancelPlanRequest, getAvailablePlans, requestPlan} from "../api/plans.api";
import type {CompanyPlan, Plan} from "../types/plan.types";
import {PlanFeatureList, PlanHighlights, PlanLimits, PlanPrice} from "./plan-display";

/**
 * Every plan on offer side by side, the company's own marked, with a button
 * to ask for another one. Asking changes nothing by itself: the request waits
 * for the platform operator, who puts the company on the plan.
 */
export function ComparePlans({current}: {current: CompanyPlan}) {
    const {t} = useTranslation("plans");
    const {t: tCommon} = useTranslation("common");
    const {user} = useAuth();
    const queryClient = useQueryClient();
    // Not company_settings.edit itself: a read-only company has lost it, and
    // asking for a plan is how it gets going again.
    const canRequest = Boolean(user?.company?.canRequestPlan);
    const [requesting, setRequesting] = useState<Plan | null>(null);
    const [message, setMessage] = useState("");

    const plansQuery = useQuery({queryKey: ["plans", "available"], queryFn: getAvailablePlans});

    const onSaved = (data: CompanyPlan) => queryClient.setQueryData(["plans", "me"], data);

    const send = useMutation({
        mutationFn: (plan: Plan) => requestPlan({planId: plan.id, message: message.trim() || undefined}),
        onSuccess: (data) => {
            onSaved(data);
            setRequesting(null);
            toast.success({title: t("compare.toasts.sent"), description: t("compare.toasts.sentDescription")});
        },
        onError: (error) => toast.error({title: t("compare.toasts.error"), description: apiErrorMessage(error)}),
    });

    const cancel = useMutation({
        mutationFn: cancelPlanRequest,
        onSuccess: (data) => {
            onSaved(data);
            toast.success({title: t("compare.toasts.canceled")});
        },
        onError: (error) => toast.error({title: t("compare.toasts.error"), description: apiErrorMessage(error)}),
    });

    const currentPlanId = current.subscription?.planId ?? null;
    // A trial, unpaid or canceled plan can be asked for again: that is how a
    // company keeps it. Only a plan it is paying for has nothing to ask.
    const canKeepCurrent = current.subscription !== null && current.subscription.status !== "ACTIVE";
    const pending = current.pendingRequest;
    const plans = plansQuery.data ?? [];

    return (
        <div className="space-y-4 border-t pt-5">
            <div>
                <h4 className="text-base font-semibold">{t("compare.title")}</h4>
                <p className="text-muted-foreground text-sm">{t("compare.description")}</p>
            </div>

            {pending && (
                <Alert variant="info">
                    <ClockIcon />
                    <AlertTitle>{t("compare.pending.title", {plan: pending.plan.name})}</AlertTitle>
                    <AlertDescription>
                        {t("compare.pending.body", {
                            date: formatDay(pending.createdAt),
                            name: pending.requestedBy.fullName,
                        })}
                    </AlertDescription>
                    {canRequest && (
                        <AlertAction>
                            <Button size="sm" variant="secondary" disabled={cancel.isPending} onClick={() => cancel.mutate()}>
                                {t("compare.pending.cancel")}
                            </Button>
                        </AlertAction>
                    )}
                </Alert>
            )}

            {plansQuery.isLoading ? (
                <div className="flex h-24 items-center justify-center">
                    <Spinner />
                </div>
            ) : (
                <div className="grid gap-4 lg:grid-cols-2">
                    {plans.map((plan) => {
                        const isCurrent = plan.id === currentPlanId;
                        const isRequested = plan.id === pending?.planId;

                        return (
                            <div
                                key={plan.id}
                                className={cn(
                                    "flex flex-col gap-4 rounded-xl border p-5",
                                    isCurrent && "border-primary ring-primary/20 ring-2",
                                )}
                            >
                                <div className="space-y-1">
                                    <div className="flex items-center justify-between gap-2">
                                        <h5 className="text-lg font-semibold">{plan.name}</h5>
                                        <div className="flex gap-1">
                                            {isCurrent && <Badge variant="info">{t("compare.current")}</Badge>}
                                            {isRequested && <Badge variant="warning">{t("compare.requested")}</Badge>}
                                        </div>
                                    </div>
                                    {plan.description && <p className="text-muted-foreground text-sm">{plan.description}</p>}
                                </div>

                                <PlanPrice plan={plan} />
                                <PlanLimits plan={plan} />
                                <PlanFeatureList plan={plan} />
                                <PlanHighlights plan={plan} />

                                {canRequest && (!isCurrent || canKeepCurrent) && (
                                    <Button
                                        className="mt-auto"
                                        variant={isRequested ? "outline" : "default"}
                                        disabled={isRequested}
                                        onClick={() => {
                                            setMessage("");
                                            setRequesting(plan);
                                        }}
                                    >
                                        {isRequested
                                            ? t("compare.requested")
                                            : isCurrent
                                              ? t("compare.keep")
                                              : t("compare.request")}
                                    </Button>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}

            <Dialog open={requesting !== null} onOpenChange={({open}) => !open && setRequesting(null)}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{t("compare.dialog.title", {plan: requesting?.name ?? ""})}</DialogTitle>
                        <DialogDescription>
                            {pending ? t("compare.dialog.replaces", {plan: pending.plan.name}) : t("compare.dialog.description")}
                        </DialogDescription>
                    </DialogHeader>
                    <DialogBody className="pb-4">
                        <label className="block space-y-1.5">
                            <span className="text-sm font-medium">{t("compare.dialog.message")}</span>
                            <Textarea
                                rows={3}
                                maxLength={1000}
                                placeholder={t("compare.dialog.messagePlaceholder")}
                                value={message}
                                onChange={(event) => setMessage(event.target.value)}
                            />
                        </label>
                    </DialogBody>
                    <DialogFooter>
                        <Button variant="outline" disabled={send.isPending} onClick={() => setRequesting(null)}>
                            {tCommon("actions.cancel")}
                        </Button>
                        <Button disabled={send.isPending} onClick={() => requesting && send.mutate(requesting)}>
                            {t("compare.dialog.send")}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
