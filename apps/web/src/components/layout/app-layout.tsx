import type React from "react";
import {Outlet} from "react-router-dom";
import {useTranslation} from "react-i18next";
import {AppHeader} from "./header/app-header.tsx";
import {BottomNav} from "./bottom-nav.tsx";
import {AppSidebar} from "./sidebar/app-sidebar.tsx";
import {SidebarInset, SidebarProvider} from "@/components/ui/sidebar.tsx";
import {ScrollArea} from "@/components/ui/scroll-area.tsx";
import {SkipNavContent, SkipNavLink} from "@/components/ui/skip-nav.tsx";
import {useNotificationsSocket} from "@/features/notifications/hooks/use-notifications-socket.ts";
import {usePushRefresh} from "@/features/mobile-app/hooks/use-push-refresh.ts";
import {ImpersonationBanner} from "@/features/auth/components/impersonation-banner.tsx";
import {useAuth} from "@/features/auth/hooks/use-auth.ts";
import {TrialBanner} from "@/features/plans/components/trial-banner.tsx";
import {DynamicIsland} from "@/features/dynamic-island/components/dynamic-island.tsx";
import {canAccess} from "@/features/auth/access.ts";

export function AppLayout() {
    const { user } = useAuth();
    // SA-9: only a company's users have notifications to receive.
    useNotificationsSocket(Boolean(user?.companyId));
    usePushRefresh(user?.id, !user?.impersonation);
    const { t } = useTranslation("common");
    // What it shows is the dashboard's own data, so the same access.
    const showIsland = canAccess(user, "dashboard");

    return (
        <SidebarProvider
            className="bg-transparent"
            // Wider than the 16rem default so the floating card's padding
            // doesn't truncate the longer Kyrgyz/Russian nav labels. The
            // collapsed width is an icon button (size-8) plus p-2 on each
            // side; the stock "3rem" assumes a 0.25rem spacing unit, but ours
            // is 0.3rem, so items overflowed the card's right edge.
            style={{
                "--sidebar-width": "calc(16.3rem + var(--layout-gap) * 2)",
                "--sidebar-width-icon": "calc(var(--spacing) * 12)",
            } as React.CSSProperties}
        >
            <SkipNavLink>{t("nav.skipToContent")}</SkipNavLink>

            <nav aria-label={t("nav.mainNavigation")}>
                <AppSidebar />
            </nav>

            {/* Header and page content are two cards floating on the shell,
                matching the floating sidebar: same gap on every side and
                between them. Only the content card scrolls. */}
            <SidebarInset className="h-svh overflow-hidden md:m-(--layout-gap) md:ms-0 md:h-[calc(100svh-var(--layout-gap)*2)] md:gap-(--layout-gap) md:bg-transparent">
                <div className="relative z-20 shrink-0">
                    <div className="overflow-hidden bg-background md:rounded-2xl md:panel-surface">
                        <ImpersonationBanner />
                        <TrialBanner />
                        <AppHeader showIsland={showIsland} />
                    </div>
                    {/* Over the header row, which is the last 16 units of this
                        block, and free to grow down over the page. */}
                    {showIsland ? (
                        <div className="pointer-events-none @container absolute inset-x-0 bottom-0 flex h-16 items-start justify-center pt-[1.15rem]">
                            <DynamicIsland />
                        </div>
                    ) : null}
                </div>

                <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background md:rounded-2xl md:panel-surface">
                    <ScrollArea className="flex-1">
                        <SkipNavContent className="flex-1 p-4 sm:p-6 md:p-7">
                            <Outlet />
                        </SkipNavContent>
                    </ScrollArea>
                </div>

                <BottomNav />
            </SidebarInset>
        </SidebarProvider>
    );
}