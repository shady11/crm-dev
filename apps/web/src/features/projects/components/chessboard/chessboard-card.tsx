import {CaretLeftIcon, CaretRightIcon, DotIcon} from "@/components/ui/line-icons.tsx";
import {type ReactNode, useEffect, useRef, useState} from "react";
import {createListCollection} from "@ark-ui/react";
import {Badge} from "@/components/ui/badge";
import {Card, CardContent, CardHeader} from "@/components/ui/card";
import {Status} from "@/components/ui/status";
import {ScrollArea} from "@/components/ui/scroll-area";
import {ChessboardGrid} from "@/features/projects/components/chessboard/chessboard-grid.tsx";
import type {Floor} from "@/features/floors/types/floor.types";
import {
    type Unit,
    UNIT_STATUS_CLASSES,
    UNIT_STATUS_LABEL_KEYS,
    UNIT_STATUS_VALUES,
    type UnitStatus,
} from "@/features/units/types/unit.types";
import {useTranslation} from "react-i18next";
import {namedLabel} from "@/lib/i18n/named-label.ts";

interface ChessboardCardProps {
    entranceName: string;
    floors: Floor[];
    totalFloors: number;
    totalUnits: number;
    selectedUnit: Unit | null;
    hasActiveFilters?: boolean;
    unitMatchesFilters?(unit: Unit): boolean;
    /** The status filter: picking another one scrolls to the units it leaves lit. */
    statusFilter?: UnitStatus | "all";
    onUnitClick(floor: Floor, unit: Unit): void;
    /** Controls shown between the header and the grid, e.g. the filters. */
    toolbar?: ReactNode;
}

export function ChessboardCard({
                                   entranceName,
                                   floors,
                                   totalFloors,
                                   totalUnits,
                                   selectedUnit,
                                   hasActiveFilters,
                                   unitMatchesFilters,
                                   statusFilter,
                                   onUnitClick,
                                   toolbar,
                               }: ChessboardCardProps) {
    const { t } = useTranslation("units");
    // Wraps the ScrollArea; the element that actually scrolls is its viewport.
    const scrollFrame = useRef<HTMLDivElement>(null);
    const viewport = () =>
        scrollFrame.current?.querySelector<HTMLElement>("[data-slot=scroll-area-viewport]") ?? null;
    const [more, setMore] = useState({left: false, right: false});

    // Whether units are off to either side. A floor stays on one row, so a
    // wide entrance scrolls sideways; the right-hand units were cut off with
    // no sign that more were there (macOS and many browsers hide scrollbars
    // until you scroll).
    useEffect(() => {
        const el = viewport();
        if (!el) return;
        const update = () => setMore({
            left: el.scrollLeft > 1,
            right: el.scrollLeft + el.clientWidth < el.scrollWidth - 1,
        });
        update();
        el.addEventListener("scroll", update, {passive: true});
        const observer = new ResizeObserver(update);
        observer.observe(el);
        const grid = el.querySelector("[data-slot=scroll-area-content]")?.firstElementChild;
        if (grid) observer.observe(grid);
        return () => {
            el.removeEventListener("scroll", update);
            observer.disconnect();
        };
    }, [floors]);

    // On a new status, bring the first lit unit into view, unless one is
    // already fully on screen.
    const lastStatus = useRef(statusFilter);
    useEffect(() => {
        if (lastStatus.current === statusFilter) return;
        lastStatus.current = statusFilter;
        if (!statusFilter || statusFilter === "all") return;
        const lit = scrollFrame.current?.querySelectorAll("[data-slot=chessboard-unit]:not([data-dimmed])");
        if (!lit?.length) return;
        const observer = new IntersectionObserver((entries) => {
            observer.disconnect();
            if (entries.some((entry) => entry.intersectionRatio > 0.99)) return;
            const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
            lit[0].scrollIntoView({behavior: reducedMotion ? "auto" : "smooth", block: "center", inline: "center"});
        });
        lit.forEach((unit) => observer.observe(unit));
        return () => observer.disconnect();
    }, [statusFilter]);

    const scrollBy = (direction: 1 | -1) => {
        const el = viewport();
        el?.scrollBy({left: direction * el.clientWidth * 0.8, behavior: "smooth"});
    };

    const statusCollection = createListCollection({
        items: UNIT_STATUS_VALUES.map((status) => ({
            label: t(UNIT_STATUS_LABEL_KEYS[status]),
            value: status,
        })),
    });

    return (
        <Card className="gap-0 overflow-hidden p-0">
            <CardHeader className="gap-0 border-b py-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <h3 className="font-semibold">{namedLabel(t, "chessboard.entranceLabel", entranceName)}</h3>

                    <div className="flex flex-wrap items-center gap-4">
                        {statusCollection.items.map((status) => (
                            <div key={status.value} className="flex items-center gap-1 text-sm">
                                <Status
                                    size="sm"
                                    variant="default"
                                    className={UNIT_STATUS_CLASSES[status.value]}
                                />
                                {status.label}
                            </div>
                        ))}
                    </div>

                    <Badge variant="secondary" className="text-xs">
                        {t("chessboard.floors", { count: totalFloors })}
                        <DotIcon />
                        {t("chessboard.units", { count: totalUnits })}
                    </Badge>
                </div>
            </CardHeader>

            {toolbar && <div className="border-b px-4 py-4 sm:px-6">{toolbar}</div>}

            <CardContent className="gap-0 p-4 sm:p-6">
                {/* Floor numbers stay put while the units scroll sideways. */}
                <div className="flex gap-3">
                    <div className="flex shrink-0 flex-col gap-3 py-1">
                        {floors.map((floor) => (
                            <span
                                key={floor.id}
                                className="flex h-22 w-11 items-center justify-center rounded-[8px] border bg-card text-sm font-semibold tabular-nums text-muted-foreground"
                            >
                                {floor.number}
                            </span>
                        ))}
                    </div>
                    <div ref={scrollFrame} className="relative min-w-0 flex-1">
                        <ScrollArea>
                            <div className="px-1 pt-1 pb-3">
                                <ChessboardGrid
                                    floors={floors}
                                    selectedUnit={selectedUnit}
                                    hasActiveFilters={hasActiveFilters}
                                    unitMatchesFilters={unitMatchesFilters}
                                    onUnitClick={onUnitClick}
                                />
                            </div>
                        </ScrollArea>
                        {more.left ? (
                            <div className="pointer-events-none absolute inset-y-0 left-0 z-20 flex w-16 items-center justify-start">
                                <button
                                    type="button"
                                    aria-label={t("chessboard.scrollLeft")}
                                    onClick={() => scrollBy(-1)}
                                    className="pointer-events-auto flex size-9 items-center justify-center rounded-full border bg-card shadow-sm hover:bg-secondary"
                                >
                                    <CaretLeftIcon className="size-4" />
                                </button>
                            </div>
                        ) : null}
                        {more.right ? (
                            <div className="pointer-events-none absolute inset-y-0 right-0 z-20 flex w-16 items-center justify-end">
                                <button
                                    type="button"
                                    aria-label={t("chessboard.scrollRight")}
                                    onClick={() => scrollBy(1)}
                                    className="pointer-events-auto flex size-9 items-center justify-center rounded-full border bg-card shadow-sm hover:bg-secondary"
                                >
                                    <CaretRightIcon className="size-4" />
                                </button>
                            </div>
                        ) : null}
                    </div>
                </div>
            </CardContent>
        </Card>
    );
}