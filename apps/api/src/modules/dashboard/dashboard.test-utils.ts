import { AuthUser } from '@/common/types/auth-user.type';
import { DashboardOverviewService } from './dashboard-overview.service';
import { DashboardTeamService } from './dashboard-team.service';
import { DashboardPersonalService } from './dashboard-personal.service';
import { DashboardFinanceService } from './dashboard-finance.service';
import { DashboardFunnelService } from './dashboard-funnel.service';

/** Fixtures and a Prisma double shared by the dashboard service specs. */

export const branchUser: AuthUser = {
  id: 'manager-1',
  email: 'manager@crm.dev',
  name: 'Manager',
  roleId: 'role-sales-manager',
  roleName: 'Sales Manager',
  isBranchScoped: true,
  companyId: 'company-1',
  company: null,
  branchId: 'branch-1',
  branch: null,
};

export const adminUser: AuthUser = {
  ...branchUser,
  id: 'admin-1',
  roleId: 'role-company-admin',
  roleName: 'Company Admin',
  isBranchScoped: false,
  branchId: null,
};

export const salesHeadUser: AuthUser = {
  ...branchUser,
  id: 'head-1',
  roleId: 'role-sales-head',
  roleName: 'Sales Head',
};

// Self-scoping (SM-A1) is keyed off the dashboard.my_performance
// permission, not roleName — branchUser above is named "Sales Manager"
// but carries no permissions array, so it does NOT trigger self-scoping
// on its own. This fixture is the one that actually does.
export const selfScopedUser: AuthUser = {
  ...branchUser,
  id: 'self-1',
  permissions: ['dashboard.my_performance'],
};

export function build() {
  const prisma = {
    payment: {
      aggregate: jest.fn().mockResolvedValue({ _sum: { amount: null } }),
      findMany: jest.fn().mockResolvedValue([]),
      groupBy: jest.fn().mockResolvedValue([]),
    },
    deal: {
      count: jest.fn().mockResolvedValue(0),
      findMany: jest.fn().mockResolvedValue([]),
      groupBy: jest.fn().mockResolvedValue([]),
      aggregate: jest.fn().mockResolvedValue({
        _sum: { salePrice: null },
        _count: { _all: 0 },
      }),
    },
    unit: { groupBy: jest.fn().mockResolvedValue([]) },
    paymentSchedule: {
      aggregate: jest.fn().mockResolvedValue({
        _sum: { amount: null, paidAmount: null },
        _count: { _all: 0 },
      }),
      groupBy: jest.fn().mockResolvedValue([]),
    },
    task: {
      count: jest.fn().mockResolvedValue(0),
      findMany: jest.fn().mockResolvedValue([]),
    },
    activity: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
    },
    branch: { findMany: jest.fn().mockResolvedValue([]) },
    user: { findMany: jest.fn().mockResolvedValue([]) },
    lead: {
      count: jest.fn().mockResolvedValue(0),
      findMany: jest.fn().mockResolvedValue([]),
      groupBy: jest.fn().mockResolvedValue([]),
    },
    unitPriceRequest: {
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
    },
    project: { findMany: jest.fn().mockResolvedValue([]) },
  };

  const rbacService = {
    findRoleIdsWithPermission: jest
      .fn()
      .mockResolvedValue(['role-sales-manager']),
  };
  const overview = new DashboardOverviewService(prisma as any);
  const team = new DashboardTeamService(prisma as any, rbacService as any);
  const personal = new DashboardPersonalService(prisma as any);
  const finance = new DashboardFinanceService(prisma as any);
  const funnel = new DashboardFunnelService(prisma as any);

  // Every dashboard query in one object, so a test can exercise widgets
  // from different services against the same Prisma double.
  const service = {
    getKpis: overview.getKpis.bind(overview),
    getRevenueTrend: overview.getRevenueTrend.bind(overview),
    getUnitsSummary: overview.getUnitsSummary.bind(overview),
    getAttentionItems: overview.getAttentionItems.bind(overview),
    getRecentActivity: overview.getRecentActivity.bind(overview),
    getBranchComparison: team.getBranchComparison.bind(team),
    getTeamSnapshot: team.getTeamSnapshot.bind(team),
    getTeamPerformance: team.getTeamPerformance.bind(team),
    getManagerPerformance: team.getManagerPerformance.bind(team),
    getMyWorkToday: personal.getMyWorkToday.bind(personal),
    getMyPerformance: personal.getMyPerformance.bind(personal),
    getFinanceOverview: finance.getFinanceOverview.bind(finance),
    getSalesSummary: finance.getSalesSummary.bind(finance),
    getInventoryByProject: finance.getInventoryByProject.bind(finance),
    getFunnel: funnel.getFunnel.bind(funnel),
    exportFunnelXlsx: funnel.exportFunnelXlsx.bind(funnel),
  };
  return { service, prisma };
}
