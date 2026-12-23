import {type KeyboardEvent, type PointerEvent, type ReactNode, useEffect, useId, useRef, useState} from "react";
import {Link} from "react-router-dom";
import {useQuery} from "@tanstack/react-query";
import {useTranslation} from "react-i18next";
import {
    CalendarDotsIcon,
    CheckCircleIcon,
    ClockIcon,
    type Icon,
    ListChecksIcon,
    PhoneXIcon,
    SealPercentIcon,
    TagIcon,
    WalletIcon,
} from "@phosphor-icons/react";
import {CaretDownIcon, CaretRightIcon, CheckIcon, XIcon} from "@/components/ui/line-icons.tsx";
import {type AttentionTask, getAttentionItems} from "@/features/dashboard/api/dashboard.api.ts";
import {dueDay} from "@/features/dynamic-island/utils/due-day.ts";
import {canAccess, hasPermission} from "@/features/auth/access.ts";
import {useAuth} from "@/features/auth/hooks/use-auth.ts";
import {useCompanyFormatters} from "@/features/auth/hooks/use-company-formatters.ts";
import {type IslandItemKey, islandItems, pillItems} from "@/features/dynamic-island/utils/island-items.ts";
import {TaskOutcomeDialog} from "@/features/tasks/components/task-outcome-dialog.tsx";
import {useTaskActions} from "@/features/tasks/hooks/use-task-actions.ts";
import {useTaskTitle} from "@/features/tasks/hooks/use-task-title.ts";
import {TaskStatus} from "@/features/tasks/types/task.types.ts";
import {canMoveTask} from "@/features/tasks/utils/task-access.ts";
import {paths} from "@/routes/paths.ts";
import {cn} from "@/lib/utils";

const VISUALS: Record<IslandItemKey, {icon: Icon; bg: string}> = {
    overduePayments: {icon: WalletIcon, bg: "bg-rose-500"},
    reservations: {icon: ClockIcon, bg: "bg-orange-500"},
    followUps: {icon: PhoneXIcon, bg: "bg-violet-500"},
    discounts: {icon: SealPercentIcon, bg: "bg-cyan-600"},
    priceChanges: {icon: TagIcon, bg: "bg-indigo-500"},
    schedules: {icon: CalendarDotsIcon, bg: "bg-blue-500"},
    tasks: {icon: ListChecksIcon, bg: "bg-emerald-500"},
};

// Long enough that crossing the header on the way to a button doesn't open
// the island, and that slipping off its edge doesn't close it.
const OPEN_DELAY_MS = 80;
const CLOSE_DELAY_MS = 180;

const ROW_CLASS = "flex items-center gap-3 rounded-xl px-2 py-1.5 outline-none hover:bg-white/10 focus-visible:bg-white/10";

function Column({title, link, children}: {title: string; link?: ReactNode; children: ReactNode}) {
    return (
        <section className="min-w-0">
            <div className="flex items-baseline justify-between gap-3 px-2 pb-1.5">
                <h2 className="truncate text-sm font-semibold">{title}</h2>
                {link}
            </div>
            {children}
        </section>
    );
}

/**
 * The pill in the middle of the header: how much is waiting on this person
 * today, which grows on hover into the tasks and everything else that needs
 * them. Hovering only peeks; a click, a tap or Enter keeps it open until it is
 * closed. Everything the dashboard query calls "attention" is shown here.
 *
 * It sits over the header rather than in it, because the header clips what
 * leaves it; the header keeps DynamicIslandSpace clear for the closed pill.
 * Its parent is a size container, which the open width is measured against.
 */
export function DynamicIsland() {
    const {t} = useTranslation("dashboard");
    const {t: tCommon} = useTranslation("common");
    const {user} = useAuth();
    const taskTitle = useTaskTitle();
    const {formatCurrency} = useCompanyFormatters();
    const {changeStatus} = useTaskActions();
    const [closingTask, setClosingTask] = useState<AttentionTask | null>(null);
    const [state, setState] = useState<"closed" | "peek" | "pinned">("closed");
    const rootRef = useRef<HTMLDivElement>(null);
    const buttonRef = useRef<HTMLButtonElement>(null);
    const lastPointer = useRef<string>(undefined);
    const timer = useRef<number | undefined>(undefined);
    const panelId = useId();
    const open = state !== "closed";

    const {data} = useQuery({
        queryKey: ["dashboard", "attention"],
        queryFn: () => getAttentionItems(),
        refetchInterval: 5 * 60_000,
    });

    useEffect(() => () => window.clearTimeout(timer.current), []);

    // A click elsewhere closes it, which is the only way out of a pinned one
    // on a touch screen besides its button.
    useEffect(() => {
        if (!open) return;
        const onPointerDown = (event: globalThis.PointerEvent) => {
            if (!rootRef.current?.contains(event.target as Node)) setState("closed");
        };
        document.addEventListener("pointerdown", onPointerDown);
        return () => document.removeEventListener("pointerdown", onPointerDown);
    }, [open]);

    if (!data) return null;

    const items = islandItems(data).filter((item) => canAccess(user, item.feature));
    const matters = items.filter((item) => item.key !== "tasks");
    const top = items[0];
    const TopIcon = top ? VISUALS[top.key].icon : CheckCircleIcon;
    const showTasks = canAccess(user, "tasks");
    // Whose task it is, for whoever the API sends the whole team's.
    const showAssignee = hasPermission(user, "dashboard.team_snapshot") || hasPermission(user, "dashboard.branch_comparison");

    const show = (next: "closed" | "pinned") => {
        window.clearTimeout(timer.current);
        setState(next);
    };
    const onHover = (event: PointerEvent, over: boolean) => {
        if (event.pointerType !== "mouse") return;
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(
            // Only a peek comes and goes with the mouse.
            () => setState((current) => (current === "pinned" ? current : over ? "peek" : "closed")),
            over ? OPEN_DELAY_MS : CLOSE_DELAY_MS,
        );
    };
    const close = () => {
        buttonRef.current?.focus();
        show("closed");
    };
    const onKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Escape" && open) close();
    };

    return (
        <>
        <div
            ref={rootRef}
            data-slot="dynamic-island"
            data-state={state}
            onPointerEnter={(event) => onHover(event, true)}
            onPointerLeave={(event) => onHover(event, false)}
            onKeyDown={onKeyDown}
            onBlur={(event) => {
                if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) show("closed");
            }}
            className={cn(
                "pointer-events-auto overflow-hidden rounded-[1.25rem] border border-island-border bg-island text-white",
                "transition-[width,translate] duration-300 ease-[cubic-bezier(0.22,0.85,0.24,1)] motion-reduce:transition-none",
                open
                    ? "w-[min(40rem,calc(100cqw-2rem))]"
                    // On a phone the closed pill sits beside the buttons, not
                    // in the middle, where the first button already is.
                    : "w-[3.9rem] max-md:translate-x-[calc(50vw-12.95rem)] xl:w-[22rem]",
            )}
        >
            <div className="flex h-[2.4rem] items-center">
                <button
                    ref={buttonRef}
                    type="button"
                    aria-expanded={open}
                    aria-controls={panelId}
                    aria-label={[t("island.today"), ...items.map((item) => `${t(`island.${item.key}`)}: ${item.count}`)].join(", ")}
                    onPointerDown={(event) => { lastPointer.current = event.pointerType; }}
                    // Hover has already opened it for a mouse, so a click there
                    // keeps it open rather than closing it.
                    onClick={(event) => {
                        const byMouse = event.detail > 0 && lastPointer.current === "mouse";
                        show(byMouse || !open ? "pinned" : "closed");
                    }}
                    className={cn(
                        "flex h-full min-w-0 flex-1 items-center gap-2 text-sm font-medium outline-none focus-visible:bg-white/10",
                        open ? "px-4" : "justify-center px-2 xl:justify-start xl:px-4",
                    )}
                >
                    {open ? (
                        <>
                            <span className="truncate">{t("island.today")}</span>
                            {showTasks && data.urgentTasksTotal > 0 ? (
                                <span className="flex min-w-0 items-center gap-3 border-s border-white/15 ps-3 text-xs text-white/65">
                                    <span className="truncate">{t("island.taskCount", {count: data.urgentTasksTotal})}</span>
                                    {data.overdueTasksTotal > 0 ? (
                                        <span className="truncate text-rose-300">{t("island.overdueCount", {count: data.overdueTasksTotal})}</span>
                                    ) : null}
                                </span>
                            ) : null}
                        </>
                    ) : (
                        <>
                            <span className={cn(
                                // Just a dot where there is room to name the counts.
                                "flex size-5 shrink-0 items-center justify-center rounded-full text-white xl:size-2",
                                top ? VISUALS[top.key].bg : "bg-emerald-500",
                            )}>
                                <TopIcon size={14} className="xl:hidden" />
                            </span>
                            {top ? <span className="tabular-nums xl:hidden">{top.count}</span> : null}
                            <span className="hidden min-w-0 flex-1 items-center gap-3 xl:flex">
                                <span className="min-w-0 flex-1 truncate text-left">{t(top ? "island.today" : "island.allClear")}</span>
                                {pillItems(items).map((item) => {
                                    const ItemIcon = VISUALS[item.key].icon;
                                    return (
                                        <span key={item.key} className="flex shrink-0 items-center gap-1 tabular-nums">
                                            <ItemIcon size={16} className="text-white/65" />
                                            {item.count}
                                        </span>
                                    );
                                })}
                                <CaretDownIcon size={14} className="shrink-0 text-white/50" />
                            </span>
                        </>
                    )}
                </button>
                {open ? (
                    <button
                        type="button"
                        aria-label={tCommon("actions.close")}
                        onClick={close}
                        className="me-1.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-white/10 outline-none hover:bg-white/20 focus-visible:bg-white/20"
                    >
                        <XIcon size={14} />
                    </button>
                ) : null}
            </div>

            <div
                id={panelId}
                inert={!open}
                className={cn(
                    "grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none",
                    open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
                )}
            >
                <div className="min-h-0 overflow-hidden">
                    {/* As wide as the open island from the start, so the rows
                        don't rewrap while it grows. */}
                    <div className={cn(
                        "grid max-h-[calc(100svh-8rem)] w-[calc(min(40rem,100cqw-2rem)-2px)] gap-x-3 gap-y-4 overflow-y-auto border-t border-white/10 px-2 pt-3 pb-2",
                        showTasks && "@xl:grid-cols-2",
                    )}>
                        {showTasks ? (
                            <Column
                                title={t("island.tasks")}
                                link={
                                    <Link
                                        to={paths.tasks.root}
                                        onClick={() => show("closed")}
                                        className="shrink-0 rounded text-xs text-white/65 outline-none hover:text-white focus-visible:text-white focus-visible:underline"
                                    >
                                        {t("island.allTasks")}
                                    </Link>
                                }
                            >
                                {data.urgentTasks.length === 0 ? (
                                    <p className="px-2 py-1.5 text-sm text-white/65">{t("island.noTasks")}</p>
                                ) : data.urgentTasks.map((task) => {
                                    const {date, days} = dueDay(task.dueDate, user?.company?.timezone);
                                    const overdue = days < 0;
                                    return (
                                        <div key={task.id} className="flex items-stretch rounded-xl hover:bg-white/10">
                                            {canMoveTask(user, task) ? (
                                                <button
                                                    type="button"
                                                    aria-label={t("island.markDone", {task: taskTitle(task)})}
                                                    title={t("island.done")}
                                                    onClick={() => { show("closed"); setClosingTask(task); }}
                                                    className="group/done flex w-9 shrink-0 items-center justify-center rounded-s-xl outline-none focus-visible:bg-white/10"
                                                >
                                                    <span className={cn(
                                                        "flex size-5 items-center justify-center rounded-full border-2 transition-colors",
                                                        "group-hover/done:border-emerald-400 group-hover/done:bg-emerald-400/20 group-focus-visible/done:border-emerald-400",
                                                        overdue ? "border-rose-400" : "border-white/40",
                                                    )}>
                                                        <CheckIcon size={12} className="opacity-0 group-hover/done:opacity-100 group-focus-visible/done:opacity-100" />
                                                    </span>
                                                </button>
                                            ) : (
                                                <span className="flex w-9 shrink-0 items-center justify-center">
                                                    <span className={cn("size-2 rounded-full", overdue ? "bg-rose-400" : "bg-amber-400")} />
                                                </span>
                                            )}
                                            <Link
                                                to={paths.tasks.detail(task.id)}
                                                onClick={() => show("closed")}
                                                className="min-w-0 flex-1 rounded-e-xl py-1.5 pe-2 outline-none focus-visible:bg-white/10"
                                            >
                                                <span className="block truncate text-sm font-medium">{taskTitle(task)}</span>
                                                <span className="block truncate text-xs text-white/65">
                                                    <span className={cn(overdue && "text-rose-300")}>
                                                        {overdue
                                                            ? `${t("attention.taskOverdue")} · ${date}`
                                                            : days === 0 ? t("attention.taskDueToday") : `${t("attention.taskDueIn", {days})} · ${date}`}
                                                    </span>
                                                    {showAssignee ? ` · ${task.assignedTo.fullName}` : ""}
                                                </span>
                                            </Link>
                                        </div>
                                    );
                                })}
                            </Column>
                        ) : null}

                        <Column title={t("attention.title")}>
                            {matters.length === 0 ? (
                                <p className="px-2 py-1.5 text-sm text-white/65">{t("attention.empty")}</p>
                            ) : matters.map((item) => {
                                const {icon: ItemIcon, bg} = VISUALS[item.key];
                                const detail = item.amount ? formatCurrency(item.amount) : item.first;

                                return (
                                    <Link key={item.key} to={item.to} onClick={() => show("closed")} className={ROW_CLASS}>
                                        <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-full text-white", bg)}>
                                            <ItemIcon size={18} />
                                        </span>
                                        <span className="min-w-0 flex-1">
                                            <span className="block truncate text-sm font-medium">{t(`island.${item.key}`)}</span>
                                            {detail ? <span className="block truncate text-xs text-white/65">{detail}</span> : null}
                                        </span>
                                        <span className="shrink-0 text-sm font-semibold tabular-nums">{item.count}</span>
                                        <CaretRightIcon size={14} className="shrink-0 text-white/50" />
                                    </Link>
                                );
                            })}
                        </Column>
                    </div>
                </div>
            </div>
        </div>

        {/* The API won't close a task without its outcome. */}
        <TaskOutcomeDialog
            open={!!closingTask}
            status={TaskStatus.DONE}
            taskTitle={closingTask ? taskTitle(closingTask) : undefined}
            isSubmitting={changeStatus.isPending}
            onCancel={() => setClosingTask(null)}
            onConfirm={(outcome) => {
                if (!closingTask) return;
                changeStatus.mutate(
                    {id: closingTask.id, status: TaskStatus.DONE, outcome, previousStatus: closingTask.status},
                    {onSuccess: () => setClosingTask(null)},
                );
            }}
        />
        </>
    );
}

/** The room the header leaves for the closed pill. */
export function DynamicIslandSpace() {
    return <div aria-hidden className="w-[3.9rem] shrink-0 xl:w-[22rem]" />;
}
