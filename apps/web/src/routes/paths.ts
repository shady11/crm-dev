export const paths = {
    home: "/",
    login: "/login",
    changePassword: "/change-password",
    dashboard: "/dashboard",
    leads: "/leads",
    // Opens the leads page with that lead's details sheet open.
    leadDetail: (leadId: string) => `/leads?lead=${leadId}`,
    // Direct conversations, leads or not.
    instagramInbox: "/leads/instagram",
    // One manager's open leads: what "Open leads" counts on My team.
    openLeadsByManager: (managerId: string) => `/leads?managerId=${managerId}&status=OPEN`,
    // Missed follow-ups (SH-6), for one manager or everyone visible.
    overdueFollowUps: (managerId?: string) =>
        `/leads?status=FOLLOW_UP_OVERDUE${managerId ? `&managerId=${managerId}` : ""}`,
    clients: {
        root: "/clients",
        detail: (clientId: string) => `/clients/${clientId}`,
    },
    users: "/users",
    branches: {
        root: "/branches",
        detail: (branchId: string) => `/branches/${branchId}`,
    },
    settings: "/settings",
    profile: "/profile",
    support: {
        root: "/support",
        // Opens that request's conversation.
        detail: (requestId: string) => `/support?request=${requestId}`,
    },
    projects: {
        root: "/projects",
        detail: (projectId: string) => `/projects/${projectId}`,
        overview: (projectId: string) => `/projects/${projectId}/overview`,
        builder: (projectId: string) => `/projects/${projectId}/builder`,
        chessboard: {
            root: (projectId: string) => `/projects/${projectId}/chessboard`,
            block: (projectId: string, blockId: string) =>
                `/projects/${projectId}/chessboard/${blockId}`,
            entrance: (projectId: string, blockId: string, entranceId: string) =>
                `/projects/${projectId}/chessboard/${blockId}/${entranceId}`,
        },
    },
    deals: {
        root: "/deals",
        detail: (dealId: string) => `/deals/${dealId}`,
        payments: (dealId: string) => `/deals/${dealId}?tab=payments`,
        attention: (filter: "discount_pending" | "overdue_payments" | "expiring_reservations" | "schedule_needed", managerId?: string) =>
            `/deals?attention=${filter}${managerId ? `&managerId=${managerId}` : ""}`,
        byManager: (managerId: string) => `/deals?managerId=${managerId}`,
        byStatus: (status: string) => `/deals?status=${status}`,
        // One project's deals at one stage, from the project's overview.
        byProjectStatus: (projectId: string, status: string) => `/deals?projectId=${projectId}&status=${status}`,
    },
    payments: "/payments",
    priceChanges: "/price-changes",
    tasks: {
        root: "/tasks",
        // Opens the task's details: a task has no page of its own.
        detail: (taskId: string) => `/tasks?task=${taskId}`,
    },
    units: {
        infoSheet: (unitId: string) => `/units/${unitId}/info-sheet`,
    },
} as const;