import {
    BankIcon,
    BuildingsIcon,
    CardholderIcon,
    CardsThreeIcon,
    ClockCounterClockwiseIcon,
    FileTextIcon,
    GearIcon,
    HandshakeIcon,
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
import type {Feature} from "@/features/auth/access.ts";

// titleKey resolves against the "common" namespace via t() below - kept as a
// key rather than the label itself so NavMain never renders an un-translated
// English string regardless of which language is active.
export type NavItem = {
    titleKey: string;
    feature: Feature;
    url: string;
    icon: typeof SquaresFourIcon;
};

// Sidebar sections, in display order. labelKey (under "navGroup") is shown
// as a small heading; the first section has none. A section whose items the
// user can't access is left out entirely.
export const NAV_GROUPS: {labelKey?: string; items: NavItem[]}[] = [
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
];

/** Every page of the menu, whatever its section. */
export const NAV_ITEMS = NAV_GROUPS.flatMap((group) => group.items);

// A nav item is active on its own page and on any page nested under it
// (e.g. /projects/:id highlights «Projects»).
export function isPathActive(pathname: string, url: string) {
    return pathname === url || pathname.startsWith(`${url}/`);
}
