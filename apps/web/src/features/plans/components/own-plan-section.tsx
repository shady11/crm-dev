import {useQuery} from "@tanstack/react-query";
import {useTranslation} from "react-i18next";
import {SettingsSectionHeader} from "@/components/shared/settings-layout.tsx";
import {Spinner} from "@/components/ui/spinner.tsx";
import {formatDay} from "@/utils/date-formatter.ts";
import {getOwnPlan} from "../api/plans.api";
import {PlanFeatureList, PlanHighlights, PlanPrice, PlanUsage, SubscriptionStatusBadge} from "./plan-display";
import {ComparePlans} from "./compare-plans";

/** Read-only: the company's plan, what it includes and how much of it is used. */
export function OwnPlanSection() {
    const {t} = useTranslation("plans");
    const planQuery = useQuery({queryKey: ["plans", "me"], queryFn: getOwnPlan});
    const data = planQuery.data;
    const subscription = data?.subscription ?? null;

    return (
        <div className="space-y-5 pb-6">
            <SettingsSectionHeader title={t("own.title")} description={t("own.description")} />

            {planQuery.isLoading || !data ? (
                <div className="flex h-24 items-center justify-center">
                    <Spinner />
                </div>
            ) : subscription ? (
                <>
                    <div className="flex flex-wrap items-start justify-between gap-4">
                        <div className="space-y-1">
                            <div className="flex items-center gap-2">
                                <h4 className="text-lg font-semibold">{subscription.plan.name}</h4>
                                <SubscriptionStatusBadge status={subscription.status} />
                            </div>
                            {subscription.plan.description && (
                                <p className="text-muted-foreground text-sm">{subscription.plan.description}</p>
                            )}
                            {subscription.status === "TRIAL" ? (
                                // Not billed yet: when the trial ends is what matters.
                                subscription.currentPeriodEnd && (
                                    <p className="text-muted-foreground text-sm">
                                        {new Date(subscription.currentPeriodEnd).getTime() <= Date.now()
                                            ? t("own.trialEnded", {date: formatDay(subscription.currentPeriodEnd, {utc: true})})
                                            : t("own.trialUntil", {date: formatDay(subscription.currentPeriodEnd, {utc: true})})}
                                    </p>
                                )
                            ) : (
                                <p className="text-muted-foreground text-sm">
                                    {t(`billingCycle.${subscription.billingCycle}`)}
                                    {subscription.currentPeriodEnd &&
                                        ` · ${t("own.paidUntil", {date: formatDay(subscription.currentPeriodEnd, {utc: true})})}`}
                                </p>
                            )}
                        </div>
                        <PlanPrice plan={subscription.plan} />
                    </div>

                    <PlanUsage data={data} />
                    <p className="text-muted-foreground text-xs">{t("own.slotHint")}</p>

                    <div className="grid gap-6 border-t pt-4 sm:grid-cols-2">
                        <div className="space-y-2">
                            <h5 className="text-sm font-semibold">{t("own.features")}</h5>
                            <PlanFeatureList plan={subscription.plan} />
                        </div>
                        {subscription.plan.highlights.length > 0 && (
                            <div className="space-y-2">
                                <h5 className="text-sm font-semibold">{t("own.alsoIncluded")}</h5>
                                <PlanHighlights plan={subscription.plan} />
                            </div>
                        )}
                    </div>

                </>
            ) : (
                <>
                    <p className="text-muted-foreground text-sm">{t("own.none")}</p>
                    <PlanUsage data={data} />
                </>
            )}

            {data && <ComparePlans current={data} />}
        </div>
    );
}
