import {useEffect, useState, type ReactNode} from "react";
import {useMutation, useQuery, useQueryClient} from "@tanstack/react-query";
import {useTranslation} from "react-i18next";
import {ClockIcon, PencilSimpleIcon, TrashIcon, WarningIcon} from "@phosphor-icons/react";
import {toast} from "@/components/ui/toast.tsx";
import {apiErrorMessage} from "@/lib/api-error.ts";
import {companyToday} from "@/lib/company-day.ts";
import {formatDay} from "@/utils/date-formatter.ts";
import {Alert, AlertDescription, AlertTitle} from "@/components/ui/alert.tsx";
import {Button} from "@/components/ui/button.tsx";
import {Card, CardAction, CardContent, CardHeader, CardTitle} from "@/components/ui/card.tsx";
import {Input} from "@/components/ui/input.tsx";
import {Textarea} from "@/components/ui/textarea.tsx";
import {NativeSelect, NativeSelectOption} from "@/components/ui/native-select.tsx";
import {Spinner} from "@/components/ui/spinner.tsx";
import {DateField} from "@/components/shared/date-field.tsx";
import {
    Sheet,
    SheetBody,
    SheetContent,
    SheetDescription,
    SheetFooter,
    SheetHeader,
    SheetTitle,
} from "@/components/ui/sheet.tsx";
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
import {
    dismissPlanRequest,
    getCompanyPlan,
    getPlans,
    removeCompanyPlan,
    setCompanyPlan,
    type SubscriptionPayload,
} from "../api/plans.api";
import {
    exceededLimits,
    initialForm,
    toPayload,
    withBillingCycle,
    withStatus,
    type SubscriptionForm,
} from "../utils/subscription-form";
import {
    BILLING_CYCLES,
    SUBSCRIPTION_STATUSES,
    type BillingCycle,
    type CompanyPlan,
    type Plan,
    type SubscriptionStatus,
} from "../types/plan.types";
import {PlanUsage, SubscriptionStatusBadge} from "./plan-display";

/** The super admin's view of one company's plan, on the company detail page. */
export function CompanyPlanCard({companyId}: {companyId: string}) {
    const {t} = useTranslation("plans");
    const {t: tCommon} = useTranslation("common");
    const queryClient = useQueryClient();
    const [editing, setEditing] = useState(false);
    // Set when "Apply" on a request opens the sheet: preselects the requested plan.
    const [presetPlanId, setPresetPlanId] = useState<string | null>(null);
    const [removing, setRemoving] = useState(false);

    const queryKey = ["plans", "company", companyId];
    const planQuery = useQuery({queryKey, queryFn: () => getCompanyPlan(companyId)});

    const refresh = () =>
        Promise.all([
            queryClient.invalidateQueries({queryKey}),
            // The Plans page counts companies per plan.
            queryClient.invalidateQueries({queryKey: ["plans"]}),
        ]);

    const save = useMutation({
        mutationFn: (payload: SubscriptionPayload) => setCompanyPlan(companyId, payload),
        onSuccess: () => {
            void refresh();
            setEditing(false);
            toast.success({title: t("company.toasts.saved")});
        },
        onError: (error) => toast.error({title: t("company.toasts.saveError"), description: apiErrorMessage(error)}),
    });

    const remove = useMutation({
        mutationFn: () => removeCompanyPlan(companyId),
        onSuccess: () => {
            void refresh();
            setRemoving(false);
            toast.success({title: t("company.toasts.removed")});
        },
        onError: (error) => {
            setRemoving(false);
            toast.error({title: t("company.toasts.saveError"), description: apiErrorMessage(error)});
        },
    });

    const dismiss = useMutation({
        mutationFn: dismissPlanRequest,
        onSuccess: () => {
            void refresh();
            toast.success({title: t("requests.toasts.dismissed")});
        },
        onError: (error) => toast.error({title: t("requests.toasts.error"), description: apiErrorMessage(error)}),
    });

    const data = planQuery.data;
    const subscription = data?.subscription ?? null;
    const pendingRequest = data?.pendingRequest ?? null;

    const openSheet = (planId: string | null) => {
        setPresetPlanId(planId);
        setEditing(true);
    };

    return (
        <Card>
            <CardHeader>
                <CardTitle>{t("company.title")}</CardTitle>
                {data && (
                    <CardAction className="flex gap-1">
                        <Button size="sm" variant="outline" onClick={() => openSheet(null)}>
                            <PencilSimpleIcon className="size-3.5" />
                            {subscription ? t("company.change") : t("company.assign")}
                        </Button>
                        {subscription && (
                            <Button
                                size="icon-sm"
                                variant="ghost"
                                aria-label={t("company.remove")}
                                onClick={() => setRemoving(true)}
                            >
                                <TrashIcon className="text-destructive size-3.5" />
                            </Button>
                        )}
                    </CardAction>
                )}
            </CardHeader>
            <CardContent className="space-y-4">
                {planQuery.isLoading || !data ? (
                    <div className="flex h-24 items-center justify-center">
                        <Spinner />
                    </div>
                ) : (
                    <>
                        {pendingRequest && (
                            <Alert variant="warning">
                                <ClockIcon />
                                <AlertTitle>{t("company.request.title", {plan: pendingRequest.plan.name})}</AlertTitle>
                                <AlertDescription>
                                    <p>
                                        {t("requests.by", {
                                            name: pendingRequest.requestedBy.fullName,
                                            email: pendingRequest.requestedBy.email,
                                            date: formatDay(pendingRequest.createdAt),
                                        })}
                                    </p>
                                    {pendingRequest.message && <p className="break-words italic">“{pendingRequest.message}”</p>}
                                    {/* Under the text: the card is too narrow for buttons beside it. */}
                                    <div className="flex gap-2 pt-2">
                                    <Button
                                        size="sm"
                                        variant="secondary"
                                        disabled={dismiss.isPending}
                                        onClick={() => dismiss.mutate(pendingRequest.id)}
                                    >
                                        {t("requests.dismiss")}
                                    </Button>
                                    <Button size="sm" onClick={() => openSheet(pendingRequest.planId)}>
                                        {t("company.request.apply")}
                                    </Button>
                                    </div>
                                </AlertDescription>
                            </Alert>
                        )}
                        {subscription ? (
                            <dl className="divide-y text-sm">
                                <Row label={t("company.fields.plan")}>
                                    <span className="font-semibold">{subscription.plan.name}</span>
                                </Row>
                                <Row label={t("company.fields.status")}>
                                    <SubscriptionStatusBadge status={subscription.status} />
                                </Row>
                                <Row label={t("company.fields.billingCycle")}>
                                    {t(`billingCycle.${subscription.billingCycle}`)}
                                </Row>
                                <Row label={t("company.fields.extras")}>
                                    {t("company.extrasValue", {
                                        projects: subscription.extraProjects,
                                        users: subscription.extraUsers,
                                    })}
                                </Row>
                                <Row label={t("company.fields.currentPeriodEnd")}>
                                    {subscription.currentPeriodEnd ? formatDay(subscription.currentPeriodEnd, {utc: true}) : "—"}
                                </Row>
                                {subscription.note && (
                                    <Row label={t("company.fields.note")}>{subscription.note}</Row>
                                )}
                            </dl>
                        ) : (
                            <p className="text-muted-foreground text-sm">{t("company.none")}</p>
                        )}
                        <PlanUsage data={data} stacked />
                    </>
                )}
            </CardContent>

            {data && (
                <SubscriptionSheet
                    open={editing}
                    current={data}
                    presetPlanId={presetPlanId}
                    isSubmitting={save.isPending}
                    onOpenChange={setEditing}
                    onSubmit={(payload) => save.mutate(payload)}
                />
            )}

            <AlertDialog open={removing} onOpenChange={({open}) => !open && setRemoving(false)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{t("company.removeDialog.title")}</AlertDialogTitle>
                        <AlertDialogDescription>{t("company.removeDialog.body")}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={remove.isPending}>{tCommon("actions.cancel")}</AlertDialogCancel>
                        <AlertDialogAction disabled={remove.isPending} onClick={() => remove.mutate()}>
                            {t("company.removeDialog.confirm")}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </Card>
    );
}

function Row({label, children}: {label: string; children: ReactNode}) {
    return (
        <div className="flex items-center justify-between gap-4 py-2">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="text-right">{children}</dd>
        </div>
    );
}

function SubscriptionSheet({
    open,
    current,
    presetPlanId,
    isSubmitting,
    onOpenChange,
    onSubmit,
}: {
    open: boolean;
    current: CompanyPlan;
    presetPlanId: string | null;
    isSubmitting: boolean;
    onOpenChange(open: boolean): void;
    onSubmit(payload: SubscriptionPayload): void;
}) {
    const {t} = useTranslation("plans");
    const {t: tCommon} = useTranslation("common");
    const plansQuery = useQuery({queryKey: ["plans", {includeInactive: true}], queryFn: () => getPlans({includeInactive: true}), enabled: open});
    const [form, setForm] = useState<SubscriptionForm | null>(null);

    const subscription = current.subscription;

    useEffect(() => {
        if (!open) return;
        setForm(initialForm(subscription, presetPlanId, companyToday()));
    }, [open, subscription, presetPlanId]);

    // An inactive plan can only be kept, not newly chosen.
    const choosable = (plansQuery.data ?? []).filter(
        (plan: Plan) => plan.isActive || plan.id === subscription?.planId,
    );

    const exceeded = form ? exceededLimits(choosable.find((plan) => plan.id === form.planId), form, current.usage) : [];
    const locks = form?.status === "PAST_DUE" || form?.status === "CANCELED";

    const set = (key: keyof SubscriptionForm) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
        setForm((previous) => (previous ? {...previous, [key]: event.target.value} : previous));

    return (
        <Sheet open={open} onOpenChange={({open: isOpen}) => onOpenChange(isOpen)}>
            <SheetContent className="sm:max-w-md" variant="inset">
                <SheetHeader>
                    <SheetTitle>{t("company.sheet.title")}</SheetTitle>
                    <SheetDescription>{t("company.sheet.description")}</SheetDescription>
                </SheetHeader>

                {form && (
                    <form
                        className="flex min-h-0 flex-1 flex-col"
                        onSubmit={(event) => {
                            event.preventDefault();
                            onSubmit(toPayload(form));
                        }}
                    >
                        <SheetBody scrollFade>
                            <div className="space-y-5 py-4">
                                <Labeled label={t("company.fields.plan")}>
                                    <NativeSelect className="w-full" required value={form.planId} onChange={set("planId")}>
                                        <NativeSelectOption value="" disabled>
                                            {t("company.sheet.choosePlan")}
                                        </NativeSelectOption>
                                        {choosable.map((plan) => (
                                            <NativeSelectOption key={plan.id} value={plan.id}>
                                                {plan.isActive ? plan.name : `${plan.name} (${t("inactive")})`}
                                            </NativeSelectOption>
                                        ))}
                                    </NativeSelect>
                                </Labeled>

                                <div className="grid grid-cols-2 gap-3">
                                    <Labeled label={t("company.fields.status")}>
                                        <NativeSelect className="w-full" value={form.status} onChange={(event) => setForm(withStatus(form, event.target.value as SubscriptionStatus, subscription, companyToday()))}>
                                            {SUBSCRIPTION_STATUSES.map((status) => (
                                                <NativeSelectOption key={status} value={status}>
                                                    {t(`status.${status}`)}
                                                </NativeSelectOption>
                                            ))}
                                        </NativeSelect>
                                    </Labeled>
                                    <Labeled label={t("company.fields.billingCycle")}>
                                        <NativeSelect className="w-full" value={form.billingCycle} onChange={(event) => setForm(withBillingCycle(form, event.target.value as BillingCycle, companyToday()))}>
                                            {BILLING_CYCLES.map((cycle) => (
                                                <NativeSelectOption key={cycle} value={cycle}>
                                                    {t(`billingCycle.${cycle}`)}
                                                </NativeSelectOption>
                                            ))}
                                        </NativeSelect>
                                    </Labeled>
                                </div>

                                <div className="grid grid-cols-2 gap-3">
                                    <Labeled label={t("company.fields.extraProjects")}>
                                        <Input type="number" inputMode="numeric" min={0} step={1} value={form.extraProjects} onChange={set("extraProjects")} />
                                    </Labeled>
                                    <Labeled label={t("company.fields.extraUsers")}>
                                        <Input type="number" inputMode="numeric" min={0} step={1} value={form.extraUsers} onChange={set("extraUsers")} />
                                    </Labeled>
                                </div>

                                <Labeled label={t("company.fields.currentPeriodEnd")}>
                                    <DateField
                                        clearable
                                        value={form.currentPeriodEnd}
                                        onChange={(value) => setForm((previous) => (previous ? {...previous, currentPeriodEnd: value ?? ""} : previous))}
                                    />
                                </Labeled>

                                {locks && (
                                    <Alert variant="warning">
                                        <WarningIcon />
                                        <AlertTitle>{t("company.sheet.locks.title")}</AlertTitle>
                                        <AlertDescription>{t("company.sheet.locks.body")}</AlertDescription>
                                    </Alert>
                                )}

                                {exceeded.length > 0 && (
                                    <Alert variant="warning">
                                        <WarningIcon />
                                        <AlertTitle>{t("company.sheet.overLimit.title")}</AlertTitle>
                                        <AlertDescription>
                                            {exceeded.map(({resource, used, limit}) => (
                                                <p key={resource}>{t(`company.sheet.overLimit.${resource}`, {used, limit})}</p>
                                            ))}
                                            <p>{t("company.sheet.overLimit.hint")}</p>
                                        </AlertDescription>
                                    </Alert>
                                )}

                                <Labeled label={t("company.fields.note")}>
                                    <Textarea rows={3} maxLength={1000} value={form.note} onChange={set("note")} />
                                </Labeled>
                            </div>
                        </SheetBody>

                        <SheetFooter>
                            <Button type="submit" className="flex-1" disabled={isSubmitting || !form.planId}>
                                {isSubmitting ? tCommon("actions.saving") : tCommon("actions.saveChanges")}
                            </Button>
                        </SheetFooter>
                    </form>
                )}
            </SheetContent>
        </Sheet>
    );
}

function Labeled({label, children}: {label: string; children: ReactNode}) {
    return (
        <label className="block space-y-1.5">
            <span className="text-sm font-medium">{label}</span>
            {children}
        </label>
    );
}
