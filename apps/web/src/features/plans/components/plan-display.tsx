import {useTranslation} from "react-i18next";
import {CheckIcon, MinusIcon} from "@/components/ui/line-icons.tsx";
import {Badge, type BadgeVariant} from "@/components/ui/badge.tsx";
import {Progress} from "@/components/ui/progress.tsx";
import {formatMoneyIn} from "@/lib/i18n/formatters.ts";
import {cn} from "@/lib/utils";
import {PLAN_FEATURES, type CompanyPlan, type Plan, type SubscriptionStatus} from "../types/plan.types";

/** "155 USD / mo · 1,548 USD / yr" */
export function PlanPrice({plan}: {plan: Plan}) {
    const {t} = useTranslation("plans");
    // Only the operator gets the numbers of a plan priced by agreement.
    const prices = plan.priceMonthly !== null && plan.priceYearly !== null && {
        monthly: formatMoneyIn(plan.priceMonthly, plan.currency),
        yearly: formatMoneyIn(plan.priceYearly, plan.currency),
    };

    if (plan.priceByAgreement || !prices) {
        return (
            <div>
                <p className="text-xl font-bold tracking-tight">{t("byAgreement")}</p>
                {prices && (
                    <p className="text-muted-foreground text-sm">
                        {t("priceForOperator", {monthly: prices.monthly, yearly: prices.yearly})}
                    </p>
                )}
            </div>
        );
    }

    return (
        <div>
            <p className="text-2xl font-bold tracking-tight">
                {prices.monthly}
                <span className="text-muted-foreground text-sm font-normal"> {t("perMonth")}</span>
            </p>
            <p className="text-muted-foreground text-sm">
                {prices.yearly} {t("perYear")}
            </p>
        </div>
    );
}

/** Limits and add-on prices, as label/value rows. */
export function PlanLimits({plan}: {plan: Plan}) {
    const {t} = useTranslation("plans");
    const count = (value: number | null) => (value === null ? t("unlimited") : String(value));
    const addOn = (value: string | null) =>
        value === null ? t("notAvailable") : `${formatMoneyIn(value, plan.currency)} ${t("perMonth")}`;

    return (
        <dl className="divide-y text-sm">
            <Row label={t("fields.maxProjects")} value={count(plan.maxProjects)} />
            <Row label={t("fields.maxUsers")} value={count(plan.maxUsers)} />
            {/* Nothing to buy on top of "unlimited". */}
            {plan.maxProjects !== null && <Row label={t("fields.extraProjectPrice")} value={addOn(plan.extraProjectPrice)} />}
            {plan.maxUsers !== null && <Row label={t("fields.extraUserPrice")} value={addOn(plan.extraUserPrice)} />}
        </dl>
    );
}

function Row({label, value}: {label: string; value: string}) {
    return (
        <div className="flex items-center justify-between gap-2 py-1.5">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="text-right font-medium whitespace-nowrap">{value}</dd>
        </div>
    );
}

/**
 * What the plan gives, in one list: its own lines, the catalog features it
 * includes, and last, muted, the ones it doesn't.
 */
export function PlanIncludes({plan, className}: {plan: Plan; className?: string}) {
    const {t} = useTranslation("plans");
    const label = (feature: string) => t(`features.${feature}.label`);
    const included = [...plan.highlights, ...PLAN_FEATURES.filter((feature) => plan.features.includes(feature)).map(label)];
    const missing = PLAN_FEATURES.filter((feature) => !plan.features.includes(feature)).map(label);

    return (
        <ul className={cn("space-y-1.5 text-sm", className)}>
            {included.map((line, index) => (
                <li key={index} className="flex items-start gap-2">
                    <CheckIcon className="text-success mt-0.5 size-4 shrink-0" aria-label={t("included")} />
                    <span className="min-w-0">{line}</span>
                </li>
            ))}
            {missing.map((line) => (
                <li key={line} className="text-muted-foreground flex items-start gap-2">
                    <MinusIcon className="mt-0.5 size-4 shrink-0" aria-label={t("notIncluded")} />
                    <span className="min-w-0">{line}</span>
                </li>
            ))}
        </ul>
    );
}

const STATUS_VARIANT: Record<SubscriptionStatus, BadgeVariant> = {
    TRIAL: "info",
    ACTIVE: "success",
    PAST_DUE: "warning",
    CANCELED: "outline",
};

export function SubscriptionStatusBadge({status}: {status: SubscriptionStatus}) {
    const {t} = useTranslation("plans");
    return <Badge variant={STATUS_VARIANT[status]}>{t(`status.${status}`)}</Badge>;
}

/** Projects in sale and active users against the plan's limits. `stacked` for narrow cards. */
export function PlanUsage({data, stacked = false}: {data: CompanyPlan; stacked?: boolean}) {
    const {t} = useTranslation("plans");

    return (
        <div className={cn("grid gap-4", !stacked && "sm:grid-cols-2")}>
            <UsageMeter label={t("usage.projects")} used={data.usage.projects} limit={data.limits.maxProjects} />
            <UsageMeter label={t("usage.users")} used={data.usage.users} limit={data.limits.maxUsers} />
        </div>
    );
}

function UsageMeter({label, used, limit}: {label: string; used: number; limit: number | null}) {
    const {t} = useTranslation("plans");
    const percent = limit === null ? 0 : limit === 0 ? 100 : Math.min(100, Math.round((used / limit) * 100));
    const full = limit !== null && used >= limit;

    return (
        <div className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className="text-muted-foreground">{label}</span>
                <span className={cn("font-medium tabular-nums", full && "text-warning-foreground")}>
                    {limit === null ? t("usage.ofUnlimited", {used}) : t("usage.of", {used, limit})}
                </span>
            </div>
            {limit !== null && <Progress className="h-1.5" value={percent} aria-label={label} />}
        </div>
    );
}
