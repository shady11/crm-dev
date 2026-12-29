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
} from "@/components/ui/sidebar.tsx"
import {useTranslation} from "react-i18next";
import {useAuth} from "@/features/auth/hooks/use-auth.ts";
import {canAccess, type Feature, navTitleKey} from "@/features/auth/access";
import {
    BankIcon,
    BuildingsIcon,
    CardholderIcon,
    CardsThreeIcon,
    ClockCounterClockwiseIcon,
    FileTextIcon,
    GearIcon,
    HandshakeIcon,
    LifebuoyIcon,
    ListChecksIcon,
    MapPinIcon,
    ScrollIcon,
    ShieldCheckIcon,
    SquaresFourIcon,
    TagIcon,
    UserSquareIcon,
    UsersIcon,
    WalletIcon,
} from "@phosphor-icons/react";
import {SlidersHorizontalIcon} from "@/components/ui/line-icons.tsx";
import {Link} from "react-router-dom";
import {KeregeLogo, KeregeMark} from "@/components/shared/kerege-logo.tsx";

// titleKey resolves against the "common" namespace via t() below - kept as a
// key rather than the label itself so NavMain never renders an un-translated
// English string regardless of which language is active.
type NavItem = {
    titleKey: string;
    /** Left out: open to everyone. */
    feature?: Feature;
    url: string;
    icon: typeof SquaresFourIcon;
};

// Sidebar sections, in display order. labelKey (under "navGroup") is shown
// as a small heading; the first section has none. A section whose items the
// user can't access is left out entirely.
const NAV_GROUPS: {labelKey?: string; items: NavItem[]}[] = [
    {
        items: [
            { titleKey: "nav.dashboard", feature: "dashboard", url: "/dashboard", icon: SquaresFourIcon },
            { titleKey: "nav.superAdminDashboard", feature: "superAdminDashboard", url: "/super-admin-dashboard", icon: SquaresFourIcon },
        ],
    },
    {
        labelKey: "navGroup.sales",
        items: [
            { titleKey: "nav.leads", feature: "leads", url: "/leads", icon: CardsThreeIcon },
            { titleKey: "nav.tasks", feature: "tasks", url: "/tasks", icon: ListChecksIcon },
            { titleKey: "nav.clients", feature: "clients", url: "/clients", icon: UserSquareIcon },
            { titleKey: "nav.deals", feature: "deals", url: "/deals", icon: HandshakeIcon },
            { titleKey: "nav.payments", feature: "payments", url: "/payments", icon: WalletIcon },
        ],
    },
    {
        labelKey: "navGroup.properties",
        items: [
            { titleKey: "nav.projects", feature: "projects", url: "/projects", icon: BuildingsIcon },
            { titleKey: "nav.priceChanges", feature: "priceChanges", url: "/price-changes", icon: TagIcon },
        ],
    },
    {
        labelKey: "navGroup.company",
        items: [
            { titleKey: "nav.users", feature: "users", url: "/users", icon: UsersIcon },
            { titleKey: "nav.rolesPermissions", feature: "rolesPermissions", url: "/roles-permissions", icon: ShieldCheckIcon },
            { titleKey: "nav.branches", feature: "branches", url: "/branches", icon: MapPinIcon },
            { titleKey: "nav.documentTemplates", feature: "documentTemplates", url: "/document-templates", icon: FileTextIcon },
            { titleKey: "nav.settings", feature: "companySettings", url: "/settings", icon: GearIcon },
        ],
    },
    {
        labelKey: "navGroup.platform",
        items: [
            { titleKey: "nav.companies", feature: "companies", url: "/companies", icon: BankIcon },
            { titleKey: "nav.plans", feature: "plans", url: "/plans", icon: CardholderIcon },
            { titleKey: "nav.settingOptions", feature: "settingOptions", url: "/setting-options", icon: SlidersHorizontalIcon },
        ],
    },
    {
        labelKey: "navGroup.logs",
        items: [
            { titleKey: "nav.activityLog", feature: "activities", url: "/activity-log", icon: ClockCounterClockwiseIcon },
            { titleKey: "nav.auditLog", feature: "auditLog", url: "/audit-log", icon: ScrollIcon },
            { titleKey: "nav.loginActivity", feature: "loginActivity", url: "/login-activity", icon: ShieldCheckIcon },
        ],
    },
    {
        labelKey: "navGroup.help",
        items: [
            { titleKey: "nav.support", url: "/support", icon: LifebuoyIcon },
        ],
    },
];

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {

    const { t } = useTranslation("common");
    const { user } = useAuth();

    const navGroups = NAV_GROUPS
        .map((group) => ({
            label: group.labelKey ? t(group.labelKey) : undefined,
            items: group.items
                .filter((item) => !item.feature || canAccess(user, item.feature))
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
