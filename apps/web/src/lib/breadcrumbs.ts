type Breadcrumb = {
    label: string;
    href?: string;
};

// Values are keys into the "common:nav" namespace, not labels themselves -
// getBreadcrumbs takes a translate function so this stays correct in
// whichever language is active, instead of being frozen in English the way
// the sidebar's own labels were before this pass.
const ROUTE_LABEL_KEYS: Record<string, string> = {
    dashboard: "nav.dashboard",
    leads: "nav.leads",
    instagram: "instagram:inbox.title",
    clients: "nav.clients",
    projects: "nav.projects",
    chessboard: "nav.chessboard",
    deals: "nav.deals",
    payments: "nav.payments",
    "price-changes": "nav.priceChanges",
    "document-templates": "nav.documentTemplates",
    tasks: "nav.tasks",
    users: "nav.users",
    companies: "nav.companies",
    overview: "nav.overview",
    analytics: "nav.analytics",
    builder: "nav.builder",
    sales: "nav.sales",
    branches: "nav.branches",
    settings: "nav.settings",
    profile: "settings:profile.page.heading",
    "activity-log": "nav.activityLog",
    "audit-log": "nav.auditLog",
    "login-activity": "nav.loginActivity",
    "roles-permissions": "nav.rolesPermissions",
    "setting-options": "nav.settingOptions",
    plans: "nav.plans",
    "super-admin-dashboard": "nav.superAdminDashboard",
};

export function getBreadcrumbs(
    pathname: string,
    t: (key: string) => string,
    entityNames: Record<string, string> = {},
): Breadcrumb[] {
    const segments = pathname.split("/").filter(Boolean);

    const breadcrumbs: Breadcrumb[] = [];

    let path = "";

    for (const segment of segments) {
        path += `/${segment}`;

        // A record's name wherever the header resolved one, whatever its id
        // looks like; otherwise the route's own label, or the segment as is.
        const key = ROUTE_LABEL_KEYS[segment];
        const label = entityNames[segment] ?? (key ? t(key) : segment);

        breadcrumbs.push({
            label,
            href: path,
        });
    }

    return breadcrumbs;
}
