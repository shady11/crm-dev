import {useEffect, useState} from "react";
import {Link} from "react-router-dom";
import {useQueryClient} from "@tanstack/react-query";
import {useTranslation} from "react-i18next";
import {LockIcon, SparkleIcon} from "@phosphor-icons/react";
import {Alert, AlertAction, AlertDescription, AlertTitle} from "@/components/ui/alert.tsx";
import {Button} from "@/components/ui/button.tsx";
import {COMPANY_READ_ONLY_EVENT} from "@/lib/api.ts";
import {paths} from "@/routes/paths.ts";
import {formatDate} from "@/utils/date-formatter.ts";
import {useAuth} from "@/features/auth/hooks/use-auth.ts";

const DAY = 24 * 60 * 60 * 1000;
const PLAN_SECTION = `${paths.settings}?section=plan`;

/**
 * The company's plan, above every page: days left while a trial runs (to
 * whoever can choose a plan), and why nothing can be changed once the trial
 * has ended or the plan is unpaid or canceled (to everyone, since their
 * buttons are gone).
 */
export function TrialBanner() {
    const {t, i18n} = useTranslation("plans");
    const {user} = useAuth();
    const company = user?.company;
    useRefreshWhenTrialEnds(company?.trialEndsAt ?? null);

    if (!company) return null;

    if (company.readOnly) {
        const reason = company.readOnlyReason ?? "TRIAL_ENDED";
        return (
            <Alert variant="destructive" className="rounded-none border-x-0 border-t-0">
                <LockIcon />
                <AlertTitle>{t(`locked.${reason}.title`)}</AlertTitle>
                <AlertDescription>
                    {company.canRequestPlan ? t(`locked.${reason}.admin`) : t(`locked.${reason}.member`)}
                </AlertDescription>
                <AlertAction>
                    <Button size="sm" variant="outline" asChild>
                        <Link to={paths.support.root}>{t("locked.support")}</Link>
                    </Button>
                    {company.canRequestPlan && (
                        <Button size="sm" asChild>
                            <Link to={PLAN_SECTION}>{t("trial.choosePlan")}</Link>
                        </Button>
                    )}
                </AlertAction>
            </Alert>
        );
    }

    if (company.trialEndsAt && company.canRequestPlan) {
        const daysLeft = Math.max(1, Math.ceil((new Date(company.trialEndsAt).getTime() - Date.now()) / DAY));
        return (
            <Alert variant="info" className="rounded-none border-x-0 border-t-0">
                <SparkleIcon />
                <AlertTitle>{t("trial.daysLeft", {count: daysLeft})}</AlertTitle>
                <AlertDescription>
                    {t("trial.endsOn", {date: formatDate(company.trialEndsAt, i18n.language).date})}
                </AlertDescription>
                <AlertAction>
                    <Button size="sm" variant="outline" asChild>
                        <Link to={PLAN_SECTION}>{t("trial.choosePlan")}</Link>
                    </Button>
                </AlertAction>
            </Alert>
        );
    }

    return null;
}

/**
 * Reloads the session when the trial runs out, so an open page turns
 * read-only without a reload: at the end time, and whenever the API refuses
 * a change with COMPANY_READ_ONLY.
 */
function useRefreshWhenTrialEnds(trialEndsAt: string | null) {
    const queryClient = useQueryClient();
    const [, setTick] = useState(0);

    useEffect(() => {
        const refresh = () => void queryClient.invalidateQueries({queryKey: ["auth", "me"]});
        window.addEventListener(COMPANY_READ_ONLY_EVENT, refresh);
        return () => window.removeEventListener(COMPANY_READ_ONLY_EVENT, refresh);
    }, [queryClient]);

    useEffect(() => {
        if (!trialEndsAt) return;
        // setTimeout can't wait longer than ~24.8 days; re-check daily for the countdown.
        const wait = Math.min(new Date(trialEndsAt).getTime() - Date.now() + 1000, DAY);
        const timer = window.setTimeout(() => {
            setTick((tick) => tick + 1);
            if (new Date(trialEndsAt).getTime() <= Date.now()) {
                void queryClient.invalidateQueries({queryKey: ["auth", "me"]});
            }
        }, Math.max(wait, 1000));
        return () => window.clearTimeout(timer);
    }, [trialEndsAt, queryClient]);
}
