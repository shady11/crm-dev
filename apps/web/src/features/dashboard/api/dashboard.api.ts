import {api} from "@/lib/api";
import type {UnitStatus} from "@/features/units/types/unit.types.ts";

export type DashboardKpis = {
    revenueThisMonth: number;
    activeDealsCount: number;
    availableUnits: number;
    totalUnits: number;
    overdueTasksCount: number;
};

/** revenue = cash collected in the month; salesVolume = contracts signed in it, at sale price. */
export type RevenueTrendPoint = { month: string; revenue: number; salesVolume?: number };
export type UnitsSummaryItem = { status: UnitStatus; count: number };

export type AttentionDeal = {
    id: string; dealNumber: string; reservationExpiresAt: string;
    client: { fullName: string };
};
export type AttentionTask = {
    id: string; title: string; dueDate: string;
    templateKey?: string | null; templateParams?: Record<string, unknown> | null;
    assignedTo: { id: string; fullName: string };
};
// Discounts awaiting a decision, oldest request first. For a Sales Manager
// these are their own requests; for an approver, the queue to clear.
export type AttentionApproval = {
    id: string; dealNumber: string; reservedAt: string | null;
    requestedDiscountPercent: number | null; requestedDiscountAmount: number | null;
    client: { fullName: string };
    manager: { id: string; fullName: string } | null;
    /** The viewer approves discounts, but this one is above their own limit. */
    aboveYourLimit?: boolean;
};
// One row per deal with at least one overdue installment, oldest first.
export type AttentionOverdueDeal = {
    id: string; dealNumber: string;
    client: { fullName: string };
    manager: { id: string; fullName: string } | null;
    installments: number;
    amount: number;
    oldestDueDate: string;
};
export type AttentionItems = {
    expiringDeals: AttentionDeal[];
    urgentTasks: AttentionTask[];
    pendingApprovals: { total: number; deals: AttentionApproval[] };
    overduePayments: { installments: number; amount: number; deals: AttentionOverdueDeal[] };
    /** SH-2: list-price changes waiting on this viewer (approvers only). */
    pendingPriceChanges?: { total: number; requests: AttentionPriceChange[] };
    /** Open leads whose next contact was due on an earlier day (SH-6). */
    overdueFollowUps: { total: number; leads: AttentionFollowUp[] };
    /** E2E-4: active deals with no payment schedule yet (deals.manage_payments only). */
    scheduleNeeded?: { total: number; deals: AttentionScheduleNeeded[] };
};

export type AttentionScheduleNeeded = {
    id: string; dealNumber: string; contractDate: string | null; remaining: number;
    client: { fullName: string };
    manager: { id: string; fullName: string } | null;
};

export type AttentionPriceChange = {
    id: string; createdAt: string; currentPrice: number; requestedPrice: number;
    unit: { id: string; number: string; project: { id: string; name: string } };
    requestedBy: { id: string; fullName: string } | null;
};

export type AttentionFollowUp = {
    id: string; fullName: string; nextContactAt: string;
    manager: { id: string; fullName: string } | null;
};

export const EMPTY_ATTENTION_ITEMS: AttentionItems = {
    expiringDeals: [],
    urgentTasks: [],
    pendingApprovals: { total: 0, deals: [] },
    overduePayments: { installments: 0, amount: 0, deals: [] },
    pendingPriceChanges: { total: 0, requests: [] },
    overdueFollowUps: { total: 0, leads: [] },
    scheduleNeeded: { total: 0, deals: [] },
};

export type RecentActivity = {
    id: string; title: string; description: string | null; type: string; createdAt: string;
    templateKey?: string | null; templateParams?: Record<string, unknown> | null;
    user: { id: string; fullName: string } | null;
    impersonatedBy?: { id: string; fullName: string } | null;
    deal: { id: string; dealNumber: string } | null;
};

export async function getDashboardKpis(projectId?: string, branchId?: string) {
    const response = await api.get<DashboardKpis>("/dashboard/kpis", { params: { projectId, branchId } });
    return response.data;
}
export async function getRevenueTrend(projectId?: string, branchId?: string) {
    const response = await api.get<RevenueTrendPoint[]>("/dashboard/revenue-trend", { params: { projectId, branchId } });
    return response.data;
}
export async function getUnitsSummary(projectId?: string) {
    const response = await api.get<UnitsSummaryItem[]>("/dashboard/units-summary", { params: { projectId } });
    return response.data;
}
export async function getAttentionItems(projectId?: string, branchId?: string) {
    const response = await api.get<AttentionItems>("/dashboard/attention", { params: { projectId, branchId } });
    return response.data;
}
export async function getRecentActivity(projectId?: string, branchId?: string) {
    const response = await api.get<RecentActivity[]>("/dashboard/recent-activity", { params: { projectId, branchId } });
    return response.data;
}

// BR-E1: per-branch deal count and revenue comparison, COMPANY_ADMIN only.
export type BranchComparisonItem = { branchId: string; branchName: string; dealCount: number; revenue: number };

export async function getBranchComparison() {
    const response = await api.get<BranchComparisonItem[]>("/dashboard/branch-comparison");
    return response.data;
}

// SH-A2: a SALES_HEAD's own-team snapshot — counts and a last-activity
// timestamp per SALES_MANAGER on their branch, SALES_HEAD only.
export type TeamSnapshotItem = {
    manager: { id: string; fullName: string; email: string };
    /** The manager's branch, on the owner's company-wide snapshot only. */
    branch?: { id: string; name: string } | null;
    /** The viewer's own row, after the managers' (SH-9). */
    isViewer?: boolean;
    openLeads: number;
    activeDeals: number;
    tasksDue: number;
    /** Open leads whose next contact slipped to an earlier day (SH-6). */
    followUpsOverdue: number;
    lastActivityAt: string | null;
};

export async function getTeamSnapshot(branchId?: string) {
    const response = await api.get<TeamSnapshotItem[]>("/dashboard/team-snapshot", { params: { branchId } });
    return response.data;
}

// A Sales Head's per-manager results over a period, for the "My team" page.
export type TeamPerformanceItem = {
    manager: { id: string; fullName: string; email: string };
    /** The manager's branch, on the owner's company-wide snapshot only. */
    branch?: { id: string; name: string } | null;
    /** The viewer's own row, after the managers' (SH-9). */
    isViewer?: boolean;
    leadsAssigned: number;
    dealsCreated: number;
    dealsWon: number;
    conversionRate: number;
    revenue: number;
    overduePayments: { installments: number; amount: number };
};
export type TeamPerformance = { periodDays: number; managers: TeamPerformanceItem[] };

export async function getTeamPerformance(days: number) {
    const response = await api.get<TeamPerformance>("/dashboard/team-performance", { params: { days } });
    return response.data;
}

// SM-A2: a SALES_MANAGER's own "what needs doing today" view, SALES_MANAGER
// only — leads waiting on follow-up, tasks due today, and deals waiting on
// the client, all hardcoded to the caller's own records.
export type MyWorkLead = {
    id: string; fullName: string; phone: string; status: string; nextContactAt: string | null;
};
export type MyWorkTask = { id: string; title: string; templateKey?: string | null; templateParams?: Record<string, unknown> | null; dueDate: string | null; status: string };
export type MyWorkDeal = {
    id: string; dealNumber: string; status: string; reservationExpiresAt: string | null;
    client: { id: string; fullName: string };
    unit: { id: string; number: string };
};
export type MyWorkToday = {
    leadsNeedingFollowUp: MyWorkLead[];
    tasksDueToday: MyWorkTask[];
    dealsWaitingOnClient: MyWorkDeal[];
};

export async function getMyWorkToday() {
    const response = await api.get<MyWorkToday>("/dashboard/my-work-today");
    return response.data;
}

// SM-D1: a SALES_MANAGER's own deal count and conversion rate over a period,
// self-scoped only — SALES_MANAGER only.
export type MyPerformance = {
    periodDays: number;
    leadsAssigned: number;
    dealsCreated: number;
    dealsWon: number;
    conversionRate: number;
};

export async function getMyPerformance(days?: number) {
    const response = await api.get<MyPerformance>("/dashboard/my-performance", { params: { days } });
    return response.data;
}

// Lead → deal → won conversion funnel.
export type FunnelStatusCount = { status: string; count: number };
export type Funnel = {
    leadsByStatus: FunnelStatusCount[];
    dealsByStatus: FunnelStatusCount[];
    totalLeads: number;
    totalDeals: number;
    dealsWon: number;
    leadToDealConversionRate: number;
    leadToWonConversionRate: number;
};

export async function getFunnel(projectId?: string, branchId?: string, managerId?: string) {
    const response = await api.get<Funnel>("/dashboard/funnel", { params: { projectId, branchId, managerId } });
    return response.data;
}

// FIN-A1: a FINANCE user's collections/cash-flow overview, FINANCE only.
export type FinanceBucket = { amount: number; count: number };
export type CashFlowByMethod = { method: string; amount: number };
export type FinanceOverview = {
    collectedThisMonth: number;
    /** Includes `unscheduled`: active deals' balances before they have a schedule (E2E-4). */
    outstandingBalance: number;
    unscheduled?: FinanceBucket;
    overdue: FinanceBucket;
    upcoming: FinanceBucket;
    cashFlowByMethod: CashFlowByMethod[];
    /** Paid this month in goods, work or property (set-off), not in money. */
    offsetThisMonth?: number;
};

export async function getFinanceOverview(branchId?: string, projectId?: string) {
    const response = await api.get<FinanceOverview>("/dashboard/finance-overview", { params: { branchId, projectId } });
    return response.data;
}

export async function downloadFunnelExport(projectId?: string, branchId?: string, managerId?: string) {
    const response = await api.get<Blob>("/dashboard/funnel/export", {
        params: { projectId, branchId, managerId },
        responseType: "blob",
    });

    const url = URL.createObjectURL(response.data);
    const link = document.createElement("a");
    link.href = url;
    link.download = `funnel-${new Date().toISOString().slice(0, 10)}.xlsx`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
}
export type DashboardPeriod = "month" | "quarter" | "year";

export type SalesMetrics = {
    contractsSigned: number;
    salesVolume: number;
    cashCollected: number;
    newLeads: number;
    leadsWithDeal: number;
    conversionRate: number;
};

type Installments = { amount: number; paid: number; installments: number };

// The period to date against the same stretch of the previous period.
export type SalesSummary = {
    period: DashboardPeriod;
    start: string;
    end: string;
    previousStart: string;
    previousEnd: string;
    current: SalesMetrics;
    previous: SalesMetrics;
    collections: {
        /** Installments due from the period's start up to now, and what's been paid on them. */
        dueToDate: Installments;
        /** Installments due in the whole period. */
        duePeriod: Installments;
        overdue: { amount: number; deals: number };
        outstanding: number;
    };
};

type InventorySlice = { count: number; value: number };
export type InventoryByProjectRow = {
    project: { id: string; name: string; status: string };
    total: number;
    available: InventorySlice;
    reserved: InventorySlice;
    sold: InventorySlice;
    unavailable: InventorySlice;
    soldShare: number;
};

export type ManagerPerformanceRow = {
    manager: { id: string; fullName: string };
    branch: { id: string; name: string } | null;
    isViewer: boolean;
    contractsSigned: number;
    salesVolume: number;
    cashCollected: number;
    newLeads: number;
    conversionRate: number;
    overdueAmount: number;
};

export async function getSalesSummary(period: DashboardPeriod, projectId?: string, branchId?: string) {
    const response = await api.get<SalesSummary>("/dashboard/sales-summary", { params: { period, projectId, branchId } });
    return response.data;
}

export async function getInventoryByProject(projectId?: string) {
    const response = await api.get<InventoryByProjectRow[]>("/dashboard/inventory-by-project", { params: { projectId } });
    return response.data;
}

export async function getManagerPerformance(period: DashboardPeriod, projectId?: string, branchId?: string) {
    const response = await api.get<{ period: DashboardPeriod; managers: ManagerPerformanceRow[] }>(
        "/dashboard/manager-performance",
        { params: { period, projectId, branchId } },
    );
    return response.data;
}
