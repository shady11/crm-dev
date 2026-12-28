import {Link, useLocation} from "react-router-dom";
import {useQuery} from "@tanstack/react-query";
import {getBreadcrumbs} from "@/lib/breadcrumbs.ts";
import {useAuth} from "@/features/auth/hooks/use-auth.ts";
import {navTitleKey} from "@/features/auth/access.ts";
import {Separator} from "@/components/ui/separator.tsx";
import {SidebarTrigger} from "@/components/ui/sidebar.tsx";
import LanguageDropdown from "@/components/layout/header/language-dropdown.tsx";
import {Button} from "@/components/ui/button.tsx";
import {useTheme} from "@/hooks/use-theme.ts";
import {MoonStarsIcon, SunIcon, TranslateIcon} from "@phosphor-icons/react";
import {NotificationBell} from "@/features/notifications/components/notification-bell.tsx";
import {DynamicIslandSpace} from "@/features/dynamic-island/components/dynamic-island.tsx";
import {cn} from "@/lib/utils";
import {useTranslation} from "react-i18next";
import {getProject, getProjectChessboard} from "@/features/projects/api/projects.api.ts";
import {getClient} from "@/features/clients/api/clients.api.ts";
import {getDeal} from "@/features/deals/api/deals.api.ts";
import {getCompany} from "@/features/companies/api/companies.api.ts";
import {getBranch} from "@/features/branches/api/branches.api.ts";
import type {Block} from "@/features/blocks/types/block.types.ts";
import {namedLabel} from "@/lib/i18n/named-label.ts";

// Finds the id `offset` positions after `segmentKey` in the path (e.g. the
// project id right after "projects" in /projects/<id>/overview), so
// breadcrumbs can resolve it to a human-readable name instead of the raw id.
// Taken by position, not by looking like a UUID: every route under these
// parents puts the record's id there, and not every id is a UUID (the demo
// company's is "local-company-id").
function findIdAfterSegment(segments: string[], segmentKey: string, offset = 1) {
    const index = segments.indexOf(segmentKey);
    return index !== -1 ? segments[index + offset] : undefined;
}

export function AppHeader({showIsland}: {showIsland: boolean}) {

    const { t } = useTranslation("common");
    const { user } = useAuth();
    const location = useLocation();
    const { theme, toggleTheme } = useTheme();

    const segments = location.pathname.split("/").filter(Boolean);

    const projectId = findIdAfterSegment(segments, "projects");
    const clientId = findIdAfterSegment(segments, "clients");
    const dealId = findIdAfterSegment(segments, "deals");
    const companyId = findIdAfterSegment(segments, "companies");
    const branchId = findIdAfterSegment(segments, "branches");
    const blockId = findIdAfterSegment(segments, "chessboard", 1);
    const entranceId = findIdAfterSegment(segments, "chessboard", 2);

    const projectQuery = useQuery({
        queryKey: ["project", projectId],
        queryFn: () => getProject(projectId!),
        enabled: !!projectId,
    });
    const clientQuery = useQuery({
        queryKey: ["client", clientId],
        queryFn: () => getClient(clientId!),
        enabled: !!clientId,
    });
    const dealQuery = useQuery({
        queryKey: ["deal", dealId],
        queryFn: () => getDeal(dealId!),
        enabled: !!dealId,
    });
    const companyQuery = useQuery({
        queryKey: ["companies", companyId],
        queryFn: () => getCompany(companyId!),
        enabled: !!companyId,
    });
    const branchQuery = useQuery({
        queryKey: ["branches", branchId],
        queryFn: () => getBranch(branchId!),
        enabled: !!branchId,
    });
    const chessboardQuery = useQuery({
        queryKey: ["project-chessboard", projectId],
        queryFn: () => getProjectChessboard(projectId!),
        enabled: !!projectId && !!blockId,
    });

    const blocks = (chessboardQuery.data?.blocks ?? []) as Block[];
    const block = blocks.find((b) => b.id === blockId);
    const entrance = block?.entrances.find((e) => e.id === entranceId);

    const entityNames: Record<string, string> = {};
    if (projectId && projectQuery.data) entityNames[projectId] = projectQuery.data.name;
    if (clientId && clientQuery.data) entityNames[clientId] = clientQuery.data.fullName;
    if (dealId && dealQuery.data) entityNames[dealId] = dealQuery.data.dealNumber;
    if (companyId && companyQuery.data) entityNames[companyId] = companyQuery.data.name;
    if (branchId && branchQuery.data) entityNames[branchId] = branchQuery.data.name;
    if (blockId && block) entityNames[blockId] = block.name;
    if (entranceId && entrance) entityNames[entranceId] = namedLabel(t, "units:chessboard.entranceLabel", entrance.name);

    // Matches the sidebar: "My activity" for someone who only sees their own.
    const breadcrumbs = getBreadcrumbs(
        location.pathname,
        (key) => t(navTitleKey(user, key)),
        entityNames,
    );

    return (
        <header
            className={cn(
                "h-16 px-4 sm:px-6 shrink-0 flex items-center justify-between gap-3 bg-background md:bg-transparent",
                // Equal sides, so the island's space is the exact middle.
                showIsland && "md:grid md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]",
            )}
        >
            {/* On a phone only the first crumb: the list, which is the way
                back there. The current page's name is the title right
                below, so repeating it here would only crowd the buttons. */}
            <div className="flex min-w-0 flex-1 items-center gap-2">

                {/* On a phone the menu opens from the bottom bar. */}
                <SidebarTrigger aria-label={t("nav.toggleSidebar")} className="hidden md:inline-flex" />
                <Separator orientation='vertical' className='hidden h-4! data-vertical:self-center md:block' />

                {breadcrumbs.map((crumb, index) => {
                    const isLast = index === breadcrumbs.length - 1;

                    return (
                        <div
                            key={crumb.href}
                            className={`min-w-0 items-center gap-2 ${index === 0 ? "flex" : "hidden sm:flex"}`}
                        >
                            {index > 0 && <Separator orientation="vertical" className="h-4" />}

                            {isLast ? (
                                <span className="truncate text-sm font-semibold text-foreground">
                                  {crumb.label}
                                </span>
                            ) : (
                                <Link
                                    to={crumb.href!}
                                    className="truncate text-sm text-muted-foreground hover:text-foreground"
                                >
                                    {crumb.label}
                                </Link>
                            )}
                        </div>
                    );
                })}
            </div>

            {showIsland ? <DynamicIslandSpace /> : null}

            <div className="flex shrink-0 items-center justify-end gap-2">
                {/* SA-9: notifications belong to a company; the platform
                    admin has none, and the API refuses them its endpoints. */}
                {/* The platform operator has no company but gets plan and subscription news. */}
                {user?.companyId || user?.isSuperAdmin ? <NotificationBell /> : null}
                {/* On a phone these two are in the user menu (NavUser). */}
                <LanguageDropdown
                    trigger={
                        <Button variant="ghost" size="icon-md" className="hidden rounded-lg border border-panel-border bg-card hover:bg-accent md:inline-flex" title={t("language.switchLabel")}>
                            <TranslateIcon />
                        </Button>
                    }
                />
                <Button
                    variant="ghost"
                    size="icon-md"
                    className="hidden rounded-lg border border-panel-border bg-card hover:bg-accent md:inline-flex"
                    onClick={toggleTheme}
                    title={theme === "dark" ? t("theme.switchToLight") : t("theme.switchToDark")}
                >
                    {theme === "dark" ? <SunIcon /> : <MoonStarsIcon />}
                </Button>
            </div>
        </header>
    );
}