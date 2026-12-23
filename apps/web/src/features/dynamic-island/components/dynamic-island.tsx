import {type KeyboardEvent, type PointerEvent, useEffect, useId, useRef, useState} from "react";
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
import {CaretRightIcon} from "@/components/ui/line-icons.tsx";
import {getAttentionItems} from "@/features/dashboard/api/dashboard.api.ts";
import {canAccess} from "@/features/auth/access.ts";
import {useAuth} from "@/features/auth/hooks/use-auth.ts";
import {useCompanyFormatters} from "@/features/auth/hooks/use-company-formatters.ts";
import {type IslandItem, type IslandItemKey, islandItems} from "@/features/dynamic-island/utils/island-items.ts";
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

const countLabel = (item: IslandItem) => `${item.count}${item.atLeast ? "+" : ""}`;

/**
 * The pill in the middle of the header: the most urgent thing waiting on this
 * person, which grows on hover into the whole list. A tap or Enter does the
 * same where there is no mouse. It shares the dashboard's "Needs attention"
 * query, so the two always agree.
 *
 * It sits over the header rather than in it, because the header clips what
 * leaves it; the header keeps DynamicIslandSpace clear for the closed pill.
 */
export function DynamicIsland() {
    const {t} = useTranslation("dashboard");
    const {user} = useAuth();
    const {formatCurrency} = useCompanyFormatters();
    const [open, setOpen] = useState(false);
    const rootRef = useRef<HTMLDivElement>(null);
    const buttonRef = useRef<HTMLButtonElement>(null);
    const lastPointer = useRef<string>(undefined);
    const timer = useRef<number | undefined>(undefined);
    const panelId = useId();

    const {data} = useQuery({
        queryKey: ["dashboard", "attention", {projectId: undefined, branchId: undefined}],
        queryFn: () => getAttentionItems(),
        refetchInterval: 5 * 60_000,
    });

    useEffect(() => () => window.clearTimeout(timer.current), []);

    // A tap elsewhere closes it; on a touch screen nothing "leaves" it.
    useEffect(() => {
        if (!open) return;
        const onPointerDown = (event: globalThis.PointerEvent) => {
            if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
        };
        document.addEventListener("pointerdown", onPointerDown);
        return () => document.removeEventListener("pointerdown", onPointerDown);
    }, [open]);

    if (!data) return null;

    const items = islandItems(data).filter((item) => canAccess(user, item.feature));
    const top = items[0];
    const TopIcon = top ? VISUALS[top.key].icon : CheckCircleIcon;

    const changeTo = (next: boolean, delay = 0) => {
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setOpen(next), delay);
    };
    const onHover = (event: PointerEvent, next: boolean) => {
        if (event.pointerType === "mouse") changeTo(next, next ? OPEN_DELAY_MS : CLOSE_DELAY_MS);
    };
    const onKeyDown = (event: KeyboardEvent) => {
        if (event.key !== "Escape" || !open) return;
        buttonRef.current?.focus();
        changeTo(false);
    };

    return (
        <div
            ref={rootRef}
            data-slot="dynamic-island"
            data-state={open ? "open" : "closed"}
            onPointerEnter={(event) => onHover(event, true)}
            onPointerLeave={(event) => onHover(event, false)}
            onKeyDown={onKeyDown}
            onBlur={(event) => {
                if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) changeTo(false);
            }}
            className={cn(
                "pointer-events-auto overflow-hidden rounded-[1.25rem] border border-island-border bg-island text-white",
                "transition-[width,translate] duration-300 ease-[cubic-bezier(0.3,1.25,0.5,1)] motion-reduce:transition-none",
                open
                    ? "w-[min(25rem,calc(100vw-2rem))]"
                    // On a phone the closed pill sits beside the buttons, not
                    // in the middle, where the first button already is.
                    : "w-[3.9rem] max-md:translate-x-[calc(50vw-12.95rem)] xl:w-[17rem]",
            )}
        >
            <button
                ref={buttonRef}
                type="button"
                aria-expanded={open}
                aria-controls={panelId}
                aria-label={top ? `${t("attention.title")}: ${t(`island.${top.key}`)}, ${countLabel(top)}` : t("island.allClear")}
                // Hover has already opened it for a mouse, so a click there
                // must not close it again.
                onPointerDown={(event) => { lastPointer.current = event.pointerType; }}
                onClick={(event) => {
                    const byMouse = event.detail > 0 && lastPointer.current === "mouse";
                    changeTo(byMouse || !open);
                }}
                className={cn(
                    "flex h-[2.4rem] w-full items-center gap-2 text-sm font-medium outline-none focus-visible:bg-white/10",
                    open ? "px-4" : "justify-center px-2 xl:justify-start xl:px-2.5",
                )}
            >
                {open ? (
                    <span className="truncate">{t("attention.title")}</span>
                ) : (
                    <>
                        <span className={cn(
                            "flex size-5 shrink-0 items-center justify-center rounded-full text-white",
                            top ? VISUALS[top.key].bg : "bg-emerald-500",
                        )}>
                            <TopIcon size={14} />
                        </span>
                        <span className="hidden min-w-0 flex-1 truncate text-left xl:block">
                            {top ? t(`island.${top.key}`) : t("island.allClear")}
                        </span>
                        {top ? <span className="shrink-0 tabular-nums xl:pe-1.5">{countLabel(top)}</span> : null}
                    </>
                )}
            </button>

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
                    <div className="max-h-[calc(100svh-8rem)] w-[calc(min(25rem,100vw-2rem)-2px)] overflow-y-auto px-2 pb-2">
                        {items.length === 0 ? (
                            <p className="px-2 pb-3 text-sm text-white/70">{t("attention.empty")}</p>
                        ) : items.map((item) => {
                            const {icon: ItemIcon, bg} = VISUALS[item.key];
                            const detail = item.amount ? formatCurrency(item.amount) : item.first;

                            return (
                                <Link
                                    key={item.key}
                                    to={item.to}
                                    onClick={() => changeTo(false)}
                                    className="flex items-center gap-3 rounded-2xl px-2 py-2 outline-none hover:bg-white/10 focus-visible:bg-white/10"
                                >
                                    <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-full text-white", bg)}>
                                        <ItemIcon size={18} />
                                    </span>
                                    <span className="min-w-0 flex-1">
                                        <span className="block truncate text-sm font-medium">{t(`island.${item.key}`)}</span>
                                        {detail ? <span className="block truncate text-xs text-white/65">{detail}</span> : null}
                                    </span>
                                    <span className="shrink-0 text-sm font-semibold tabular-nums">{countLabel(item)}</span>
                                    <CaretRightIcon size={14} className="shrink-0 text-white/50" />
                                </Link>
                            );
                        })}
                    </div>
                </div>
            </div>
        </div>
    );
}

/** The room the header leaves for the closed pill. */
export function DynamicIslandSpace() {
    return <div aria-hidden className="w-[3.9rem] shrink-0 xl:w-[17rem]" />;
}
