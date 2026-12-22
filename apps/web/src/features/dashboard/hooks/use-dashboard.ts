import {useQuery} from "@tanstack/react-query";
import {
    getAttentionItems,
    getFinanceOverview,
    getFunnel,
    getInventoryByProject,
    getManagerPerformance,
    getSalesSummary,
    getMyWorkToday,
    getRecentActivity,
    getRevenueTrend,
    getTeamPerformance,
    getTeamSnapshot,
    type DashboardPeriod,
} from "@/features/dashboard/api/dashboard.api.ts";
import {getDealStatusSummary} from "@/features/deals/api/deals.api.ts";

// funnelManagerId narrows only the funnel — the one widget a Sales Head
// can split by manager. ownWork adds what only a Sales Manager's dashboard
// shows: their deals by stage and recent activity.
export function useDashboard(projectId?: string, branchId?: string, funnelManagerId?: string, ownWork = false) {
    return {
        revenueTrend: useQuery({ queryKey: ["dashboard", "revenue-trend", { projectId, branchId }], queryFn: () => getRevenueTrend(projectId, branchId) }),
        attention: useQuery({ queryKey: ["dashboard", "attention", { projectId, branchId }], queryFn: () => getAttentionItems(projectId, branchId) }),
        recentActivity: useQuery({ queryKey: ["dashboard", "recent-activity", { projectId, branchId }], queryFn: () => getRecentActivity(projectId, branchId), enabled: ownWork }),
        // mine: true — a self-scoped viewer (SALES_MANAGER) sees only their
        // own deals here; ignored server-side for every other role.
        dealsStatus: useQuery({ queryKey: ["deals", "status-summary", { projectId, branchId }], queryFn: () => getDealStatusSummary(projectId, branchId, true), enabled: ownWork }),
        funnel: useQuery({
            queryKey: ["dashboard", "funnel", { projectId, branchId, funnelManagerId }],
            queryFn: () => getFunnel(projectId, branchId, funnelManagerId),
        }),
    };
}

// SH-A2, SALES_HEAD only — kept as its own hook since it's a separate
// role-gated endpoint, not part of the shared dashboard query set.
export function useTeamSnapshot(enabled: boolean) {
    return useQuery({
        queryKey: ["dashboard", "team-snapshot"],
        queryFn: getTeamSnapshot,
        enabled,
    });
}

// SALES_HEAD only, for the "My team" page.
export function useTeamPerformance(enabled: boolean, days: number) {
    return useQuery({
        queryKey: ["dashboard", "team-performance", days],
        queryFn: () => getTeamPerformance(days),
        enabled,
    });
}

// SM-A2, SALES_MANAGER only — same reasoning as useTeamSnapshot above.
export function useMyWorkToday(enabled: boolean) {
    return useQuery({
        queryKey: ["dashboard", "my-work-today"],
        queryFn: getMyWorkToday,
        enabled,
    });
}

// FIN-A1, FINANCE only — same reasoning as useTeamSnapshot above.
export function useFinanceOverview(enabled: boolean, branchId?: string, projectId?: string) {
    return useQuery({
        queryKey: ["dashboard", "finance-overview", { branchId, projectId }],
        queryFn: () => getFinanceOverview(branchId, projectId),
        enabled,
    });
}

// The period headline numbers and collections, scoped like the KPIs.
export function useSalesSummary(period: DashboardPeriod, projectId?: string, branchId?: string) {
    return useQuery({
        queryKey: ["dashboard", "sales-summary", { period, projectId, branchId }],
        queryFn: () => getSalesSummary(period, projectId, branchId),
    });
}

// Company-wide stock per project (BR-C1).
export function useInventoryByProject(projectId?: string) {
    return useQuery({
        queryKey: ["dashboard", "inventory-by-project", { projectId }],
        queryFn: () => getInventoryByProject(projectId),
    });
}

// Team lead / owner only.
export function useManagerPerformance(enabled: boolean, period: DashboardPeriod, projectId?: string, branchId?: string) {
    return useQuery({
        queryKey: ["dashboard", "manager-performance", { period, projectId, branchId }],
        queryFn: () => getManagerPerformance(period, projectId, branchId),
        enabled,
    });
}
