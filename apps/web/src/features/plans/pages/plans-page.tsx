import {AddButton} from "@/components/shared/add-button.tsx";
import {useState} from "react";
import {useMutation, useQuery, useQueryClient} from "@tanstack/react-query";
import {useTranslation} from "react-i18next";
import {CardholderIcon, EnvelopeSimpleIcon, PencilSimpleIcon, TrashIcon} from "@phosphor-icons/react";
import {toast} from "@/components/ui/toast.tsx";
import {apiErrorMessage} from "@/lib/api-error.ts";
import {Alert, AlertDescription, AlertTitle} from "@/components/ui/alert.tsx";
import {Badge} from "@/components/ui/badge.tsx";
import {Button} from "@/components/ui/button.tsx";
import {Card, CardContent, CardFooter, CardHeader, CardTitle} from "@/components/ui/card.tsx";
import {Spinner} from "@/components/ui/spinner.tsx";
import {Switch} from "@/components/ui/switch.tsx";
import {Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle} from "@/components/ui/empty.tsx";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog.tsx";
import {createPlan, deletePlan, getEmailStatus, getPlans, type PlanPayload, updatePlan} from "../api/plans.api";
import type {Plan} from "../types/plan.types";
import {PlanFormSheet} from "../components/plan-form-sheet";
import {PlanIncludes, PlanLimits, PlanPrice} from "../components/plan-display";
import {PlanRequestsPanel} from "../components/plan-requests-panel";

const PLANS_QUERY_KEY = ["plans"] as const;

export function PlansPage() {
    const {t} = useTranslation("plans");
    const {t: tCommon} = useTranslation("common");
    const queryClient = useQueryClient();
    const [formOpen, setFormOpen] = useState(false);
    const [editing, setEditing] = useState<Plan | null>(null);
    const [deleting, setDeleting] = useState<Plan | null>(null);

    const plansQuery = useQuery({
        queryKey: [...PLANS_QUERY_KEY, {includeInactive: true}],
        queryFn: () => getPlans({includeInactive: true}),
    });

    const emailQuery = useQuery({queryKey: ["email-status"], queryFn: getEmailStatus});

    const refresh = () => queryClient.invalidateQueries({queryKey: PLANS_QUERY_KEY});

    const save = useMutation({
        mutationFn: (payload: PlanPayload) => (editing ? updatePlan(editing.id, payload) : createPlan(payload)),
        onSuccess: () => {
            void refresh();
            setFormOpen(false);
            setEditing(null);
            toast.success({title: editing ? t("toasts.updateSuccess") : t("toasts.createSuccess")});
        },
        onError: (error) =>
            toast.error({
                title: editing ? t("toasts.updateError") : t("toasts.createError"),
                description: apiErrorMessage(error),
            }),
    });

    const toggleActive = useMutation({
        mutationFn: (plan: Plan) => updatePlan(plan.id, {isActive: !plan.isActive}),
        onSuccess: () => void refresh(),
        onError: (error) => toast.error({title: t("toasts.updateError"), description: apiErrorMessage(error)}),
    });

    const remove = useMutation({
        mutationFn: (plan: Plan) => deletePlan(plan.id),
        onSuccess: () => {
            void refresh();
            setDeleting(null);
            toast.success({title: t("toasts.deleteSuccess")});
        },
        onError: (error) => {
            setDeleting(null);
            // "In use by a company — deactivate it instead".
            toast.error({title: t("toasts.deleteError"), description: apiErrorMessage(error)});
        },
    });

    const plans = plansQuery.data ?? [];

    return (
        <div className="space-y-6">
            <div className="flex items-start justify-between gap-3 sm:flex-wrap">
                <div>
                    <h2 className="text-2xl font-bold tracking-tight">{t("page.heading")}</h2>
                    <p className="text-muted-foreground text-sm">{t("page.description")}</p>
                </div>
                <AddButton
                    onClick={() => {
                        setEditing(null);
                        setFormOpen(true);
                    }}
                    label={t("page.newPlan")}
                />
            </div>

            {emailQuery.data?.configured === false && (
                <Alert variant="warning">
                    <EnvelopeSimpleIcon />
                    <AlertTitle>{t("page.noEmail.title")}</AlertTitle>
                    <AlertDescription>{t("page.noEmail.body")}</AlertDescription>
                </Alert>
            )}

            <PlanRequestsPanel />

            {plansQuery.isLoading ? (
                <div className="flex h-48 items-center justify-center">
                    <Spinner />
                </div>
            ) : plans.length === 0 ? (
                <Empty>
                    <EmptyHeader>
                        <EmptyMedia variant="icon">
                            <CardholderIcon />
                        </EmptyMedia>
                        <EmptyTitle>{t("page.empty.title")}</EmptyTitle>
                        <EmptyDescription>{t("page.empty.description")}</EmptyDescription>
                    </EmptyHeader>
                </Empty>
            ) : (
                <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-4">
                    {plans.map((plan) => (
                        <Card key={plan.id} className={plan.isActive ? undefined : "opacity-70"}>
                            <CardHeader className="space-y-1">
                                <div className="flex items-start justify-between gap-2">
                                    <CardTitle className="text-lg">{plan.name}</CardTitle>
                                    <div className="flex flex-wrap justify-end gap-1">
                                        {plan.trialDays !== null && (
                                            <Badge variant="secondary">{t("trial.badge", {count: plan.trialDays})}</Badge>
                                        )}
                                        {!plan.isActive && <Badge variant="outline">{t("inactive")}</Badge>}
                                    </div>
                                </div>
                                {plan.description && (
                                    <p className="text-muted-foreground text-sm">{plan.description}</p>
                                )}
                            </CardHeader>

                            <CardContent className="flex-1 space-y-5">
                                <PlanPrice plan={plan} />
                                <PlanLimits plan={plan} />
                                <PlanIncludes plan={plan} plans={plans} />
                            </CardContent>

                            <CardFooter className="justify-between gap-2 border-t py-2">
                                <span className="text-muted-foreground text-xs whitespace-nowrap">
                                    {t("page.companies", {count: plan._count?.subscriptions ?? 0})}
                                </span>
                                {/* Pulled out by the last button's own padding, so its icon lines up with the text above. */}
                                <div className="-mr-2 flex items-center gap-1">
                                    <Switch
                                        checked={plan.isActive}
                                        onCheckedChange={() => toggleActive.mutate(plan)}
                                        aria-label={
                                            plan.isActive
                                                ? t("page.rowActions.deactivate", {name: plan.name})
                                                : t("page.rowActions.activate", {name: plan.name})
                                        }
                                    />
                                    <Button
                                        size="icon-sm"
                                        variant="ghost"
                                        aria-label={t("page.rowActions.edit", {name: plan.name})}
                                        onClick={() => {
                                            setEditing(plan);
                                            setFormOpen(true);
                                        }}
                                    >
                                        <PencilSimpleIcon className="size-3.5" />
                                    </Button>
                                    <Button
                                        size="icon-sm"
                                        variant="ghost"
                                        aria-label={t("page.rowActions.delete", {name: plan.name})}
                                        onClick={() => setDeleting(plan)}
                                    >
                                        <TrashIcon className="text-destructive size-3.5" />
                                    </Button>
                                </div>
                            </CardFooter>
                        </Card>
                    ))}
                </div>
            )}

            <PlanFormSheet
                open={formOpen}
                plan={editing}
                isSubmitting={save.isPending}
                onOpenChange={(open) => {
                    setFormOpen(open);
                    if (!open) setEditing(null);
                }}
                onSubmit={(payload) => save.mutate(payload)}
            />

            <AlertDialog open={deleting !== null} onOpenChange={({open}) => !open && setDeleting(null)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{t("confirmDialog.delete.title")}</AlertDialogTitle>
                        <AlertDialogDescription>
                            {deleting ? t("confirmDialog.delete.body", {name: deleting.name}) : null}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={remove.isPending}>{tCommon("actions.cancel")}</AlertDialogCancel>
                        <AlertDialogAction disabled={remove.isPending} onClick={() => deleting && remove.mutate(deleting)}>
                            {remove.isPending ? t("confirmDialog.working") : t("confirmDialog.delete.confirm")}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}
