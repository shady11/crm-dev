import {type ReactNode, useState} from "react";
import {Link} from "react-router-dom";
import {Card, CardContent, CardHeader, CardTitle} from "@/components/ui/card.tsx";
import {Button} from "@/components/ui/button.tsx";
import {paths} from "@/routes/paths.ts";
import type {MyWorkToday} from "@/features/dashboard/api/dashboard.api.ts";
import {useTranslation} from "react-i18next";
import {DEAL_STATUS_LABEL_KEYS, DEAL_STATUS_VISUALS, DealStatus} from "@/features/deals/types/deal.types.ts";
import {useTaskTitle} from "@/features/tasks/hooks/use-task-title.ts";
import {formatDay} from "@/utils/date-formatter.ts";
import {cn} from "@/lib/utils.ts";

// Two full rows on a wide screen; the rest opens on request.
const VISIBLE_ITEMS = 6;

type WorkItem = {id: string; to: string; title: string; detail: ReactNode};

// One kind of work: its name on the left, its items flowing across the rest
// of the width, so a short list next to a long one leaves no empty column.
function WorkGroup({heading, empty, items}: {heading: string; empty: string; items: WorkItem[]}) {
    const {t} = useTranslation("dashboard");
    const [expanded, setExpanded] = useState(false);
    const hiddenCount = items.length - VISIBLE_ITEMS;
    const visible = expanded ? items : items.slice(0, VISIBLE_ITEMS);

    return (
        <section className="grid gap-x-6 gap-y-2 py-4 first:pt-0 last:pb-0 lg:grid-cols-[10rem_minmax(0,1fr)]">
            <div className="flex items-start justify-between gap-2 lg:flex-col lg:justify-start lg:pt-2">
                <h4 className="text-xs font-medium text-muted-foreground uppercase">{heading}</h4>
                {hiddenCount > 0 ? (
                    <Button variant="link" size="sm" className="h-auto p-0 text-xs" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                        {expanded ? t("myWorkToday.showLess") : t("myWorkToday.showMore", {count: hiddenCount})}
                    </Button>
                ) : null}
            </div>
            {items.length === 0 ? (
                <p className="text-sm text-muted-foreground lg:pt-1.5">{empty}</p>
            ) : (
                <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                    {visible.map((item) => (
                        <li key={item.id} className="min-w-0">
                            <Link to={item.to} className="block h-full rounded-md border px-3 py-1.5 text-sm hover:bg-secondary/40">
                                <p className="truncate font-medium" title={item.title}>{item.title}</p>
                                <div className="text-xs text-muted-foreground">{item.detail}</div>
                            </Link>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}

// SM-A2: one screen showing what a SALES_MANAGER needs to do today — leads
// waiting on follow-up, tasks due today, and deals waiting on the client —
// instead of checking three separate filtered list pages every morning.
export function MyWorkTodayCard({data}: {data: MyWorkToday}) {
    const {t} = useTranslation("dashboard");
    const taskTitle = useTaskTitle();
    const formatDate = (iso: string | null) => (iso ? formatDay(iso) : t("myWorkToday.noDate"));

    return (
        <Card className="border pt-0">
            <CardHeader className="border-b py-4">
                <CardTitle className="text-sm text-muted-foreground">{t("myWorkToday.title")}</CardTitle>
            </CardHeader>
            <CardContent className="divide-y">
                <WorkGroup
                    heading={t("myWorkToday.leadsHeading", {count: data.leadsNeedingFollowUp.length})}
                    empty={t("myWorkToday.leadsEmpty")}
                    items={data.leadsNeedingFollowUp.map((lead) => ({
                        id: lead.id,
                        to: paths.leadDetail(lead.id),
                        title: lead.fullName,
                        detail: formatDate(lead.nextContactAt),
                    }))}
                />
                <WorkGroup
                    heading={t("myWorkToday.tasksHeading", {count: data.tasksDueToday.length})}
                    empty={t("myWorkToday.tasksEmpty")}
                    items={data.tasksDueToday.map((task) => ({
                        id: task.id,
                        to: paths.tasks.detail(task.id),
                        title: taskTitle(task),
                        detail: formatDate(task.dueDate),
                    }))}
                />
                <WorkGroup
                    heading={t("myWorkToday.dealsHeading", {count: data.dealsWaitingOnClient.length})}
                    empty={t("myWorkToday.dealsEmpty")}
                    items={data.dealsWaitingOnClient.map((deal) => ({
                        id: deal.id,
                        to: paths.deals.detail(deal.id),
                        title: deal.client.fullName,
                        // The status as a dot and text: a pill leaves no room for the name.
                        detail: (
                            <div className="flex items-center gap-3">
                                <span className="shrink-0">№{deal.unit.number}</span>
                                <span className="flex min-w-0 items-center gap-1.5">
                                    <span className={cn("size-1.5 shrink-0 rounded-full", DEAL_STATUS_VISUALS[deal.status]?.bg)} />
                                    <span className="truncate">{t(DEAL_STATUS_LABEL_KEYS[deal.status as DealStatus])}</span>
                                </span>
                            </div>
                        ),
                    }))}
                />
            </CardContent>
        </Card>
    );
}
