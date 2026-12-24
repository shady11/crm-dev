import {useMutation, useQuery, useQueryClient} from "@tanstack/react-query";
import {Link} from "react-router-dom";
import {useTranslation} from "react-i18next";
import {ArrowRightIcon} from "@/components/ui/line-icons.tsx";
import {toast} from "@/components/ui/toast.tsx";
import {apiErrorMessage} from "@/lib/api-error.ts";
import {formatDay} from "@/utils/date-formatter.ts";
import {Badge} from "@/components/ui/badge.tsx";
import {Button} from "@/components/ui/button.tsx";
import {Card, CardContent, CardHeader, CardTitle} from "@/components/ui/card.tsx";
import {SubscriptionStatusBadge} from "./plan-display";
import {dismissPlanRequest, getPlanRequests} from "../api/plans.api";

/**
 * Companies asking for another plan. Hidden while there are none. A request
 * is answered by assigning the plan on the company's page, or dismissed here.
 */
export function PlanRequestsPanel() {
    const {t} = useTranslation("plans");
    const queryClient = useQueryClient();
    const requestsQuery = useQuery({queryKey: ["plans", "requests"], queryFn: getPlanRequests});

    const dismiss = useMutation({
        mutationFn: dismissPlanRequest,
        onSuccess: () => {
            void queryClient.invalidateQueries({queryKey: ["plans"]});
            toast.success({title: t("requests.toasts.dismissed")});
        },
        onError: (error) => toast.error({title: t("requests.toasts.error"), description: apiErrorMessage(error)}),
    });

    const requests = requestsQuery.data ?? [];
    if (requests.length === 0) return null;

    return (
        <Card>
            <CardHeader>
                <CardTitle className="flex items-center gap-2">
                    {t("requests.title")}
                    <Badge variant="warning">{requests.length}</Badge>
                </CardTitle>
            </CardHeader>
            <CardContent>
                <ul className="divide-y">
                    {requests.map((request) => (
                        <li key={request.id} className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                            <div className="min-w-0 space-y-1 text-sm">
                                <Link to={`/companies/${request.company.id}`} className="font-semibold hover:underline">
                                    {request.company.name}
                                </Link>
                                <p className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-muted-foreground">
                                        {request.company.subscription?.plan.name ?? t("requests.noPlan")}
                                    </span>
                                    {request.company.subscription && (
                                        <SubscriptionStatusBadge status={request.company.subscription.status} />
                                    )}
                                    <ArrowRightIcon className="text-muted-foreground size-3.5" />
                                    <span className="font-medium">{request.plan.name}</span>
                                </p>
                                <p className="text-muted-foreground text-xs">
                                    {t("requests.by", {
                                        name: request.requestedBy.fullName,
                                        email: request.requestedBy.email,
                                        date: formatDay(request.createdAt),
                                    })}
                                </p>
                                {request.message && <p className="break-words italic">“{request.message}”</p>}
                            </div>
                            <div className="flex gap-2">
                                <Button size="sm" variant="ghost" disabled={dismiss.isPending} onClick={() => dismiss.mutate(request.id)}>
                                    {t("requests.dismiss")}
                                </Button>
                                <Button size="sm" asChild>
                                    <Link to={`/companies/${request.company.id}`}>{t("requests.open")}</Link>
                                </Button>
                            </div>
                        </li>
                    ))}
                </ul>
            </CardContent>
        </Card>
    );
}
