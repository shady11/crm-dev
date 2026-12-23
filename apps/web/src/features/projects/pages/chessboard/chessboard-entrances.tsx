import {Navigate, useLocation, useNavigate, useParams} from "react-router-dom";
import {useQuery} from "@tanstack/react-query";
import {BuildingsIcon, DoorOpenIcon} from "@phosphor-icons/react";
import {ArrowLeftIcon, CaretDownIcon, CircleNotchIcon} from "@/components/ui/line-icons.tsx";
import {Card, CardContent} from "@/components/ui/card.tsx";
import {Button} from "@/components/ui/button.tsx";
import type {Block} from "@/features/blocks/types/block.types.ts";
import type {Entrance} from "@/features/entrances/types/entrance.types.ts";
import {Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList} from "@/components/ui/breadcrumb.tsx";
import {getProjectChessboard} from "@/features/projects/api/projects.api.ts";
import {Menu, MenuContent, MenuGroup, MenuItem, MenuTrigger} from "@/components/ui/menu.tsx";
import {useTranslation} from "react-i18next";
import {paths} from "@/routes/paths.ts";
import {BROWSE_STATE, isBrowsing} from "@/features/projects/utils/chessboard-navigation.ts";
import {namedLabel} from "@/lib/i18n/named-label.ts";

export function ChessboardEntrances() {
    const { t } = useTranslation("projects");
    const { projectId, blockId } = useParams<{ projectId: string; blockId: string }>();
    const navigate = useNavigate();
    const location = useLocation();

    const chessboardQuery = useQuery({
        queryKey: ["project-chessboard", projectId],
        queryFn: () => getProjectChessboard(projectId!),
        enabled: !!projectId,
    });

    if (chessboardQuery.isLoading) {
        return (
            <div className="flex h-96 items-center justify-center">
                <CircleNotchIcon className="h-8 w-8 animate-spin text-primary" />
            </div>
        );
    }

    const blocks = (chessboardQuery.data?.blocks ?? []) as Block[];
    const block = blocks.find((b: Block) => b.id === blockId);

    if (!block) {
        return (
            <div className="flex h-96 items-center justify-center text-muted-foreground">
                <div className="text-center">
                    <BuildingsIcon className="mx-auto h-12 w-12 mb-4" />
                    <p className="text-lg font-medium">{t("chessboard.blockNotFound")}</p>
                </div>
            </div>
        );
    }

    // A block with one entrance has nothing to pick.
    if (block.entrances?.length === 1 && !isBrowsing(location.state)) {
        return <Navigate to={{pathname: block.entrances[0].id, search: location.search}} replace />;
    }

    return (
        <div className="space-y-6">

            <Breadcrumb>
                <BreadcrumbList>
                    <BreadcrumbItem>
                        <BreadcrumbLink asChild>
                            <Button variant="outline" size="icon-sm" onClick={() => navigate({pathname: paths.projects.chessboard.root(projectId!), search: location.search}, {state: BROWSE_STATE})} aria-label={t("common:actions.back")}>
                                <ArrowLeftIcon className="size-3" />
                            </Button>
                        </BreadcrumbLink>
                    </BreadcrumbItem>
                    <BreadcrumbItem>
                        <Menu>
                            <MenuTrigger asChild>
                                <Button variant="outline" size="sm" className="flex gap-3 font-medium">
                                    {namedLabel(t, "chessboard.blockLabel", block.name)}
                                    <CaretDownIcon className="size-3" />
                                </Button>
                            </MenuTrigger>
                            <MenuContent>
                                <MenuGroup>
                                    {blocks.map((block, index) => (
                                        <MenuItem key={block.id} value={`block-${index}`} onClick={() => navigate({pathname: `../${block.id}`, search: location.search})}>{namedLabel(t, "chessboard.blockLabel", block.name)}</MenuItem>
                                    ))}
                                </MenuGroup>
                            </MenuContent>
                        </Menu>
                    </BreadcrumbItem>
                </BreadcrumbList>
            </Breadcrumb>

            {/* Entrances Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {block.entrances?.map((entrance: Entrance) => {
                    const totalFloors = entrance.floors?.length || 0;
                    const totalUnits = entrance.floors?.reduce((sum, f) => sum + (f.units?.length || 0), 0) || 0;

                    return (
                        <Card
                            key={entrance.id}
                            className="cursor-pointer border border-secondary shadow-none"
                            onClick={() => navigate({pathname: `./${entrance.id}`, search: location.search})}
                        >
                            <CardContent>
                                <div className="flex items-center gap-3">
                                    <div className="rounded-lg bg-muted p-2.5">
                                        <DoorOpenIcon size={32} className="text-primary"/>
                                    </div>
                                    <div>
                                        <h3 className="font-medium">{namedLabel(t, "chessboard.entranceLabel", entrance.name)}</h3>
                                        <p className="text-sm text-muted-foreground">
                                            {t("chessboard.floors", { count: totalFloors })} • {t("chessboard.units", { count: totalUnits })}
                                        </p>
                                    </div>
                                </div>
                            </CardContent>
                        </Card>
                    );
                })}
            </div>
        </div>
    );
}