import * as React from "react"

import {NavMain} from "@/components/layout/sidebar/nav-main.tsx"
import {NavUser} from "@/components/layout/sidebar/nav-user.tsx"
import {NavActivePill} from "@/components/layout/sidebar/nav-active-pill.tsx"
import {
    Sidebar,
    SidebarContent,
    SidebarFooter,
    SidebarHeader,
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
    useSidebar,
} from "@/components/ui/sidebar.tsx"
import {NAV_GROUPS} from "@/components/layout/nav-items.ts"
import {useTranslation} from "react-i18next";
import {useAuth} from "@/features/auth/hooks/use-auth.ts";
import {canAccess, navTitleKey} from "@/features/auth/access";
import {Link, useLocation} from "react-router-dom";
import {KeregeLogo, KeregeMark} from "@/components/shared/kerege-logo.tsx";

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {

    const { t } = useTranslation("common");
    const { user } = useAuth();
    const { setOpenMobile } = useSidebar();
    const { pathname } = useLocation();

    // On a phone the menu covers the page, so it goes once a page is picked.
    React.useEffect(() => setOpenMobile(false), [pathname, setOpenMobile]);

    const navGroups = NAV_GROUPS
        .map((group) => ({
            label: group.labelKey ? t(group.labelKey) : undefined,
            items: group.items
                .filter((item) => canAccess(user, item.feature))
                .map((item) => ({
                    title: t(navTitleKey(user, item.titleKey)),
                    url: item.url,
                    icon: item.icon,
                })),
        }))
        .filter((group) => group.items.length > 0);

    return (
        <Sidebar
            variant="floating"
            collapsible="icon"
            className="[&>[data-slot=sidebar-inner]]:rounded-2xl"
            {...props}
        >
            <SidebarHeader>
                <SidebarMenu>
                    <SidebarMenuItem>
                        {/* Collapsed, the button shrinks to a padding-less 32px box
                            but keeps justify-start, which would leave the mark
                            sitting left of the nav icons below it. */}
                        <SidebarMenuButton size="lg" asChild className="group-data-[collapsible=icon]:justify-center">
                            <Link to="/dashboard">
                                <span className="hidden size-5 shrink-0 group-data-[collapsible=icon]:block">
                                    <KeregeMark className="size-5" />
                                </span>

                                <span className="flex-1 group-data-[collapsible=icon]:hidden">
                                    <KeregeLogo className="h-5" />
                                </span>
                            </Link>
                        </SidebarMenuButton>
                    </SidebarMenuItem>
                </SidebarMenu>
            </SidebarHeader>

            <SidebarContent className="gap-0">
                {/* Filtered by role so nobody is offered a link that RoleGuard
                    will bounce them straight back from. */}
                <NavActivePill>
                    {navGroups.map((group, index) => (
                        <NavMain key={group.label ?? index} label={group.label} items={group.items} />
                    ))}
                </NavActivePill>
            </SidebarContent>

            <SidebarFooter className="border-t border-sidebar-border">
                <NavUser user={{
                    name: user?.name ?? t("labels.loading"),
                    email: user?.email ?? "",
                    avatar: "/"
                }} />
            </SidebarFooter>

            {/*<SidebarRail />*/}
        </Sidebar>
    )
}
