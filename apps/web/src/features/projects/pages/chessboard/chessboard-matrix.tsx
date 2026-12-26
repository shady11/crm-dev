import {useEffect, useMemo, useState} from "react";
import {useNavigate, useParams, useSearchParams} from "react-router-dom";
import {useQuery} from "@tanstack/react-query";
import {getProjectChessboard} from "@/features/projects/api/projects.api";
import {DoorOpenIcon} from "@phosphor-icons/react";
import {CircleNotchIcon, XIcon} from "@/components/ui/line-icons.tsx";
import {Button} from "@/components/ui/button.tsx";
import {type Unit, type UnitFinishing, type UnitStatus, type UnitType, type UnitView} from "@/features/units/types/unit.types";
import type {Block} from "@/features/blocks/types/block.types";
import type {Entrance} from "@/features/entrances/types/entrance.types";
import {Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle} from "@/components/ui/empty.tsx";
import {ChessboardBreadcrumbs} from "@/features/projects/components/chessboard/chessboard-breadcrumbs.tsx";
import {ChessboardFilters} from "@/features/projects/components/chessboard/chessboard-filters.tsx";
import {ChessboardCard} from "@/features/projects/components/chessboard/chessboard-card.tsx";
import {ChessboardSheets} from "@/features/projects/components/chessboard/sheets/chessboard-sheets.tsx";
import {useChessboardSheet} from "@/features/projects/hooks/use-chessboard-sheet.ts";
import {useUpdateUnit} from "@/features/units/hooks/use-update-unit.ts";
import {useManagers} from "@/features/users/hooks/use-managers.ts";
import {useTranslation} from "react-i18next";
import {paths} from "@/routes/paths.ts";
import {BROWSE_STATE, saveLastView} from "@/features/projects/utils/chessboard-navigation.ts";
import {readReserveFor} from "@/features/deals/utils/reserve-for.ts";
import {ReservingForBanner} from "@/features/deals/components/reserving-for-banner.tsx";

interface Filters {
    status: UnitStatus | "all";
    type: UnitType | "all";
    finishing: UnitFinishing | "all";
    view: UnitView | "all";
    rooms: string;
    areaMin: string;
    areaMax: string;
    priceMin: string;
    priceMax: string;
}

const DEFAULT_FILTERS: Filters = {
    status: "all",
    type: "all",
    finishing: "all",
    view: "all",
    rooms: "",
    areaMin: "",
    areaMax: "",
    priceMin: "",
    priceMax: "",
};

export function ChessboardMatrix() {
    const { t } = useTranslation("projects");
    const { projectId, blockId, entranceId } = useParams<{
        projectId: string;
        blockId: string;
        entranceId: string;
    }>();
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const search = searchParams.size > 0 ? `?${searchParams.toString()}` : "";

    // E2E-8: reserving for a client opens on what they asked for: free
    // units, their rooms, up to their budget. The filters stay editable.
    const reserveFor = readReserveFor(searchParams);
    const [filters, setFilters] = useState<Filters>(() => reserveFor
        ? {
            ...DEFAULT_FILTERS,
            status: "AVAILABLE",
            rooms: reserveFor.rooms ? String(reserveFor.rooms) : "",
            priceMax: reserveFor.priceMax ? String(reserveFor.priceMax) : "",
        }
        : DEFAULT_FILTERS);
    const stopReserving = () => setSearchParams({}, {replace: true});

    const {
        sheet,
        actions,
    } = useChessboardSheet();

    // Unfiltered project-wide structure. Filters only dim non-matching units
    // in the grid below — they never change which units are fetched — so
    // this single query covers both the breadcrumb's block/entrance
    // switchers and the matrix grid itself.
    const chessboardQuery = useQuery({
        queryKey: ["project-chessboard", projectId],
        queryFn: () => getProjectChessboard(projectId!),
        enabled: !!projectId,
    });

    const blocks = (chessboardQuery.data?.blocks ?? []) as Block[];
    const block = blocks.find((b: Block) => b.id === blockId);
    const blockEntrances = block?.entrances || [];
    const entrance = blockEntrances.find((e: Entrance) => e.id === entranceId);

    // Reopening the chessboard comes back here.
    const found = !!block && !!entrance;
    useEffect(() => {
        if (found && projectId && blockId && entranceId) saveLastView(projectId, {blockId, entranceId});
    }, [found, projectId, blockId, entranceId]);

    const managersQuery = useManagers();
    const managers = managersQuery.data ?? [];

    const updateUnitMutation = useUpdateUnit({
        projectId: projectId!,
        onSuccess: actions.close,
    });

    const hasActiveFilters =
        filters.status !== "all" ||
        filters.type !== "all" ||
        filters.finishing !== "all" ||
        filters.view !== "all" ||
        !!filters.rooms ||
        !!filters.areaMin ||
        !!filters.areaMax ||
        !!filters.priceMin ||
        !!filters.priceMax;

    const unitMatchesFilters = (unit: Unit) => {
        if (filters.status !== "all" && unit.status !== filters.status) {
            return false;
        }

        if (filters.type !== "all" && unit.type !== filters.type) {
            return false;
        }

        if (filters.finishing !== "all" && unit.finishing !== filters.finishing) {
            return false;
        }

        if (filters.view !== "all" && !(unit.views ?? []).includes(filters.view)) {
            return false;
        }

        if (filters.rooms) {
            const rooms = parseInt(filters.rooms);

            if (!isNaN(rooms) && unit.rooms !== rooms) {
                return false;
            }
        }

        if (filters.areaMin) {
            const min = parseFloat(filters.areaMin);

            if (!isNaN(min) && parseFloat(unit.area) < min) {
                return false;
            }
        }

        if (filters.areaMax) {
            const max = parseFloat(filters.areaMax);

            if (!isNaN(max) && parseFloat(unit.area) > max) {
                return false;
            }
        }

        if (filters.priceMin) {
            const min = parseFloat(filters.priceMin);

            if (!isNaN(min) && parseFloat(unit.price) < min) {
                return false;
            }
        }

        if (filters.priceMax) {
            const max = parseFloat(filters.priceMax);

            if (!isNaN(max) && parseFloat(unit.price) > max) {
                return false;
            }
        }

        return true;
    };

    const matrixData = useMemo(() => {
        if (!entrance) {
            return null;
        }

        const sortedFloors = [...entrance.floors].sort(
            (first, second) => second.number - first.number
        );

        return {
            floors: sortedFloors,
            totalUnits: sortedFloors.reduce(
                (sum, floor) =>
                    sum + floor.units.filter(unitMatchesFilters).length,
                0
            ),
            totalFloors: sortedFloors.length,
        };
    }, [entrance, unitMatchesFilters]);

    const clearFilters = () => {
        setFilters(DEFAULT_FILTERS);
    };

    const selectedUnit =
        sheet.type === "details"
            ? sheet.unit
            : null;

    if (chessboardQuery.isLoading) {
        return (
            <div className="flex h-96 items-center justify-center">
                <CircleNotchIcon className="h-8 w-8 animate-spin text-primary" />
            </div>
        );
    }

    if (!block || !entrance) {
        return (
            <div className="flex h-96 items-center justify-center text-muted-foreground">
                <p>{t("common:errors.notFound")}</p>
            </div>
        );
    }

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                    <ChessboardBreadcrumbs
                        block={block}
                        entrance={entrance}
                        blocks={blocks}
                        blockEntrances={blockEntrances}
                        // Back to the entrance list, or to the block list when this
                        // block has only the one entrance.
                        onBack={() => navigate(
                            (blockEntrances.length > 1
                                ? paths.projects.chessboard.block(projectId!, block.id)
                                : paths.projects.chessboard.root(projectId!)) + search,
                            {state: BROWSE_STATE},
                        )}
                        onBlockSelect={(id) => {
                            const first = blocks.find((b) => b.id === id)?.entrances?.[0];
                            navigate((first
                                ? paths.projects.chessboard.entrance(projectId!, id, first.id)
                                : paths.projects.chessboard.block(projectId!, id)) + search);
                        }}
                        onEntranceSelect={(id) => navigate(paths.projects.chessboard.entrance(projectId!, block.id, id) + search)}
                    />
                </div>
                {hasActiveFilters && (
                    <div className="flex items-center gap-2">
                        <span className="text-sm text-muted-foreground">
                            {t("units:filters.unitsFound", {count: matrixData?.totalUnits || 0})}
                        </span>
                        <Button variant="ghost" onClick={clearFilters}>
                            <XIcon /> {t("units:filters.clearAll")}
                        </Button>
                    </div>
                )}
            </div>


            {reserveFor && <ReservingForBanner clientId={reserveFor.clientId} onStop={stopReserving} />}

            {matrixData && matrixData.floors.length > 0 ? (
                <ChessboardCard
                    entranceName={entrance.name}
                    floors={matrixData.floors}
                    totalFloors={matrixData.totalFloors}
                    totalUnits={matrixData.totalUnits}
                    selectedUnit={selectedUnit}
                    hasActiveFilters={hasActiveFilters}
                    unitMatchesFilters={unitMatchesFilters}
                    statusFilter={filters.status}
                    onUnitClick={(floor, unit) => actions.openDetails(unit, floor)}
                    toolbar={<ChessboardFilters filters={filters} onFiltersChange={setFilters} />}
                />
            ) : (
                <Empty>
                    <EmptyHeader>
                        <EmptyMedia variant="icon">
                            <DoorOpenIcon />
                        </EmptyMedia>
                        <EmptyTitle>{t("chessboard.noUnitsTitle")}</EmptyTitle>
                        <EmptyDescription>{t("chessboard.noUnitsDescription")}</EmptyDescription>
                    </EmptyHeader>
                </Empty>
            )}

            <ChessboardSheets
                sheet={sheet}
                projectId={projectId!}
                managers={managers}
                presetClientId={reserveFor?.clientId}
                onBooked={reserveFor ? stopReserving : undefined}
                updateState={{
                    isSubmitting: updateUnitMutation.isPending,
                    errorMessage: updateUnitMutation.isError
                        ? t("chessboard.updateUnitError")
                        : undefined,
                }}
                actions={{
                    close: actions.close,

                    edit: () => {
                        if (sheet.type !== "details") {
                            return;
                        }

                        actions.openEdit(sheet.unit);
                    },

                    book: () => {
                        if (sheet.type !== "details") {
                            return;
                        }

                        actions.openBooking(sheet.unit, sheet.floor);
                    },

                    update: (payload) => {
                        if (sheet.type !== "edit") {
                            return;
                        }

                        updateUnitMutation.mutate({
                            unitId: sheet.unit.id,
                            payload,
                        });
                    },
                }}
            />
        </div>
    );
}
