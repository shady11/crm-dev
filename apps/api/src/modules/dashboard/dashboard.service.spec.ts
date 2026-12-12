import { ForbiddenException } from '@nestjs/common';
import { readXlsxSheets } from '@/common/utils/spreadsheet.util';
import {
  DealStatus,
  LeadStatus,
  Prisma,
  UnitStatus,
} from '@/generated/prisma/client';
import { AuthUser } from '@/common/types/auth-user.type';
import {
  DashboardService,
  parseDashboardPeriod,
  periodBounds,
} from './dashboard.service';

/**
 * DashboardService is read-only aggregation, but three things are worth
 * pinning down independently of the Prisma calls themselves: branch
 * resolution (a branch-scoped role is always pinned to their own branch,
 * never the query param — BR-B1), that units stay company-wide even for a
 * branch-scoped viewer (BR-C1), and every division (conversion rates) is
 * guarded against a zero denominator.
 */
describe('DashboardService', () => {
  const branchUser: AuthUser = {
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

  const adminUser: AuthUser = {
    ...branchUser,
    id: 'admin-1',
    roleId: 'role-company-admin',
    roleName: 'Company Admin',
    isBranchScoped: false,
    branchId: null,
  };

  const salesHeadUser: AuthUser = {
    ...branchUser,
    id: 'head-1',
    roleId: 'role-sales-head',
    roleName: 'Sales Head',
  };

  // Self-scoping (SM-A1) is keyed off the dashboard.my_performance
  // permission, not roleName — branchUser above is named "Sales Manager"
  // but carries no permissions array, so it does NOT trigger self-scoping
  // on its own. This fixture is the one that actually does.
  const selfScopedUser: AuthUser = {
    ...branchUser,
    id: 'self-1',
    permissions: ['dashboard.my_performance'],
  };

  function build() {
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
        aggregate: jest
          .fn()
          .mockResolvedValue({
            _sum: { salePrice: null },
            _count: { _all: 0 },
          }),
      },
      unit: { groupBy: jest.fn().mockResolvedValue([]) },
      paymentSchedule: {
        aggregate: jest
          .fn()
          .mockResolvedValue({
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
    const service = new DashboardService(prisma as any, rbacService as any);
    return { service, prisma };
  }

  describe('branch resolution (via getKpis)', () => {
    it('pins a branch-scoped role to their own branch, ignoring any passed branchId', async () => {
      const { service, prisma } = build();
      await service.getKpis(branchUser, undefined, 'other-branch');

      expect(prisma.deal.count).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ branchId: 'branch-1' }),
        }),
      );
    });

    it('lets a company-wide role narrow to the given branchId', async () => {
      const { service, prisma } = build();
      await service.getKpis(adminUser, undefined, 'branch-9');

      expect(prisma.deal.count).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ branchId: 'branch-9' }),
        }),
      );
    });

    it('never filters the units query by branch, even for a branch-scoped viewer', async () => {
      const { service, prisma } = build();
      await service.getKpis(branchUser);

      const where = (prisma.unit.groupBy as jest.Mock).mock.calls[0][0].where;
      expect(where.branchId).toBeUndefined();
    });
  });

  describe('self-scoping (SM-A1: dashboard.my_performance)', () => {
    it('getKpis: filters deals/payments/tasks by the caller, not the branch, for a self-scoped viewer', async () => {
      const { service, prisma } = build();
      await service.getKpis(selfScopedUser);

      expect(prisma.deal.count).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ managerId: 'self-1' }),
        }),
      );
      expect(prisma.payment.aggregate).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            deal: expect.objectContaining({ managerId: 'self-1' }),
          }),
        }),
      );
      expect(prisma.task.count).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ assignedToId: 'self-1' }),
        }),
      );
    });

    it('getKpis: never filters the units query by the caller, even self-scoped', async () => {
      const { service, prisma } = build();
      await service.getKpis(selfScopedUser);

      const where = (prisma.unit.groupBy as jest.Mock).mock.calls[0][0].where;
      expect(where.managerId).toBeUndefined();
    });

    it('getKpis: does not scope by caller for a plain branch-scoped viewer without the permission', async () => {
      const { service, prisma } = build();
      await service.getKpis(branchUser);

      expect(prisma.deal.count).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.not.objectContaining({ managerId: expect.anything() }),
        }),
      );
    });

    it('getRevenueTrend: filters payments by the caller for a self-scoped viewer', async () => {
      const { service, prisma } = build();
      await service.getRevenueTrend(selfScopedUser);

      expect(prisma.payment.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            deal: expect.objectContaining({ managerId: 'self-1' }),
          }),
        }),
      );
    });

    it('getAttentionItems: filters expiring deals by manager and urgent tasks by assignee for a self-scoped viewer', async () => {
      const { service, prisma } = build();
      await service.getAttentionItems(selfScopedUser);

      expect(prisma.deal.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ managerId: 'self-1' }),
        }),
      );
      expect(prisma.task.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ assignedToId: 'self-1' }),
        }),
      );
    });

    it("getRecentActivity: filters by the caller's own userId instead of branch, for a self-scoped viewer", async () => {
      const { service, prisma } = build();
      await service.getRecentActivity(selfScopedUser);

      expect(prisma.activity.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ userId: 'self-1' }),
        }),
      );
      const where = (prisma.activity.findMany as jest.Mock).mock.calls[0][0]
        .where;
      expect(where.OR).toBeUndefined();
    });

    it('getFunnel: filters leads and deals by manager for a self-scoped viewer', async () => {
      const { service, prisma } = build();
      await service.getFunnel(selfScopedUser);

      expect(prisma.lead.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ managerId: 'self-1' }),
        }),
      );
      expect(prisma.deal.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ managerId: 'self-1' }),
        }),
      );
    });
  });

  describe('getAttentionItems pending price changes (SH-2)', () => {
    it('lists pending price changes, oldest first, for someone who approves prices', async () => {
      const { service, prisma } = build();
      prisma.unitPriceRequest.findMany.mockResolvedValue([
        {
          id: 'r1',
          currentPrice: new Prisma.Decimal(56000),
          requestedPrice: new Prisma.Decimal(28000),
        },
      ]);
      prisma.unitPriceRequest.count.mockResolvedValue(1);

      const result = await service.getAttentionItems({
        ...adminUser,
        permissions: ['units.approve_price'],
      });

      const args = prisma.unitPriceRequest.findMany.mock.calls[0][0];
      expect(args.where).toEqual({ companyId: 'company-1', status: 'PENDING' });
      expect(args.orderBy).toEqual({ createdAt: 'asc' });
      expect(result.pendingPriceChanges).toEqual({
        total: 1,
        requests: [
          expect.objectContaining({
            id: 'r1',
            currentPrice: 56000,
            requestedPrice: 28000,
          }),
        ],
      });
    });

    it('skips the query for everyone else', async () => {
      const { service, prisma } = build();
      const result = await service.getAttentionItems(salesHeadUser);
      expect(prisma.unitPriceRequest.findMany).not.toHaveBeenCalled();
      expect(result.pendingPriceChanges).toEqual({ total: 0, requests: [] });
    });
  });

  describe('missed follow-ups (SH-6)', () => {
    it('getAttentionItems lists open leads whose next contact slipped, oldest first, with the total', async () => {
      const { service, prisma } = build();
      prisma.lead.findMany.mockResolvedValue([
        {
          id: 'l1',
          fullName: 'Dinara',
          nextContactAt: new Date('2026-10-10'),
          manager: null,
        },
      ]);
      prisma.lead.count.mockResolvedValue(3);

      const result = await service.getAttentionItems(salesHeadUser);

      const args = prisma.lead.findMany.mock.calls[0][0];
      expect(args.where).toEqual(
        expect.objectContaining({
          companyId: 'company-1',
          branchId: 'branch-1',
          deletedAt: null,
          status: {
            in: ['NEW', 'CONTACTED', 'QUALIFIED', 'MEETING', 'NEGOTIATION'],
          },
          nextContactAt: { lt: expect.any(Date) },
        }),
      );
      expect(args.where.nextContactAt.lt.getHours()).toBe(0);
      expect(args.orderBy).toEqual({ nextContactAt: 'asc' });
      expect(result.overdueFollowUps).toEqual({
        total: 3,
        leads: [expect.objectContaining({ id: 'l1' })],
      });
    });

    it('getAttentionItems keeps a self-scoped viewer to their own leads', async () => {
      const { service, prisma } = build();
      await service.getAttentionItems(selfScopedUser);
      expect(prisma.lead.findMany.mock.calls[0][0].where.managerId).toBe(
        'self-1',
      );
    });

    it("getTeamSnapshot counts each person's missed follow-ups", async () => {
      const { service, prisma } = build();
      prisma.user.findMany.mockResolvedValue([
        { id: 'm1', fullName: 'Manager One', email: 'm1@crm.dev' },
      ]);
      prisma.lead.count.mockImplementation(({ where }: any) =>
        Promise.resolve(where.nextContactAt ? 2 : 8),
      );

      const result = await service.getTeamSnapshot(salesHeadUser);

      expect(result[0]).toEqual(
        expect.objectContaining({ openLeads: 8, followUpsOverdue: 2 }),
      );
    });
  });

  describe('getAttentionItems pending discounts (SH-1)', () => {
    const head: AuthUser = {
      ...salesHeadUser,
      discountLimit: 15,
      permissions: ['deals.approve_discount'],
    };
    const pending = (id: string, percent: number) => ({
      id,
      dealNumber: id,
      reservedAt: new Date(),
      requestedDiscountPercent: new Prisma.Decimal(percent),
      requestedDiscountAmount: new Prisma.Decimal(100),
      client: { fullName: 'Client' },
      manager: null,
    });

    it("marks requests above the viewer's own limit, and only those", async () => {
      const { service, prisma } = build();
      // expiring deals first, then pending approvals
      prisma.deal.findMany
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([pending('d-10', 10), pending('d-20', 20)]);

      const result = await service.getAttentionItems(head);

      expect(
        result.pendingApprovals.deals.map((d) => [d.id, d.aboveYourLimit]),
      ).toEqual([
        ['d-10', false],
        ['d-20', true],
      ]);
    });

    it("never marks them for someone who doesn't approve discounts", async () => {
      const { service, prisma } = build();
      prisma.deal.findMany
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([pending('d-20', 20)]);

      const result = await service.getAttentionItems(selfScopedUser);

      expect(result.pendingApprovals.deals[0].aboveYourLimit).toBe(false);
    });
  });

  describe('getKpis', () => {
    it('rejects when the user has no company', async () => {
      const { service } = build();
      await expect(
        service.getKpis({ ...adminUser, companyId: null }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('counts only payments dated within this month, not later ones', async () => {
      const { service, prisma } = build();
      await service.getKpis(adminUser);

      const now = new Date();
      const paidAt = (prisma.payment.aggregate as jest.Mock).mock.calls[0][0]
        .where.paidAt;
      expect(paidAt).toEqual({
        gte: new Date(now.getFullYear(), now.getMonth(), 1),
        lt: new Date(now.getFullYear(), now.getMonth() + 1, 1),
      });
    });

    it('defaults revenue to 0 when there are no payments this month', async () => {
      const { service } = build();
      const result = await service.getKpis(adminUser);
      expect(result.revenueThisMonth).toBe(0);
    });

    it('derives availableUnits and totalUnits from the status groupBy', async () => {
      const { service, prisma } = build();
      prisma.unit.groupBy.mockResolvedValue([
        { status: UnitStatus.AVAILABLE, _count: { _all: 7 } },
        { status: UnitStatus.SOLD, _count: { _all: 3 } },
      ]);

      const result = await service.getKpis(adminUser);

      expect(result.availableUnits).toBe(7);
      expect(result.totalUnits).toBe(10);
    });
  });

  describe('getRevenueTrend', () => {
    it('buckets payments into their payment month, summed', async () => {
      const { service, prisma } = build();
      const thisMonth = new Date();
      prisma.payment.findMany.mockResolvedValue([
        { amount: 100, paidAt: thisMonth },
        { amount: 250, paidAt: thisMonth },
      ]);

      const result = await service.getRevenueTrend(adminUser);
      const key = `${thisMonth.getFullYear()}-${String(thisMonth.getMonth() + 1).padStart(2, '0')}`;
      expect(result.find((r) => r.month === key)?.revenue).toBe(350);
    });

    it('always returns exactly 6 month buckets, even with no payments', async () => {
      const { service } = build();
      const result = await service.getRevenueTrend(adminUser);
      expect(result).toHaveLength(6);
      expect(result.every((r) => r.revenue === 0)).toBe(true);
    });
  });

  describe('getUnitsSummary', () => {
    it('fills every UnitStatus with a zero count when the groupBy omits it', async () => {
      const { service, prisma } = build();
      prisma.unit.groupBy.mockResolvedValue([
        { status: UnitStatus.SOLD, _count: { _all: 2 } },
      ]);

      const result = await service.getUnitsSummary(adminUser);

      expect(result).toEqual(
        Object.values(UnitStatus).map((status) => ({
          status,
          count: status === UnitStatus.SOLD ? 2 : 0,
        })),
      );
    });
  });

  describe('getBranchComparison', () => {
    it('includes a branch with zero deals and zero revenue', async () => {
      const { service, prisma } = build();
      prisma.branch.findMany.mockResolvedValue([
        { id: 'branch-1', name: 'HQ' },
      ]);
      prisma.deal.groupBy.mockResolvedValue([]);
      prisma.payment.aggregate.mockResolvedValue({ _sum: { amount: null } });

      const result = await service.getBranchComparison(adminUser);

      expect(result).toEqual([
        { branchId: 'branch-1', branchName: 'HQ', dealCount: 0, revenue: 0 },
      ]);
    });

    it('matches each branch to its own deal count and revenue', async () => {
      const { service, prisma } = build();
      prisma.branch.findMany.mockResolvedValue([
        { id: 'b1', name: 'A' },
        { id: 'b2', name: 'B' },
      ]);
      prisma.deal.groupBy.mockResolvedValue([
        { branchId: 'b1', _count: { _all: 4 } },
      ]);
      prisma.payment.aggregate.mockImplementation(({ where }: any) =>
        Promise.resolve({
          _sum: { amount: where.deal.branchId === 'b1' ? 5000 : 0 },
        }),
      );

      const result = await service.getBranchComparison(adminUser);

      expect(result).toEqual([
        { branchId: 'b1', branchName: 'A', dealCount: 4, revenue: 5000 },
        { branchId: 'b2', branchName: 'B', dealCount: 0, revenue: 0 },
      ]);
    });
  });

  describe('getTeamSnapshot', () => {
    it('rejects a SALES_HEAD not assigned to a branch', async () => {
      const { service } = build();
      await expect(
        service.getTeamSnapshot({ ...salesHeadUser, branchId: null }),
      ).rejects.toThrow(ForbiddenException);
    });

    it("returns one row per active SALES_MANAGER on the branch, then the viewer's own (SH-9)", async () => {
      const { service, prisma } = build();
      prisma.user.findMany.mockResolvedValue([
        { id: 'm1', fullName: 'Manager One', email: 'm1@crm.dev' },
      ]);

      const result = await service.getTeamSnapshot(salesHeadUser);

      expect(result).toEqual([
        expect.objectContaining({
          manager: { id: 'm1', fullName: 'Manager One', email: 'm1@crm.dev' },
          isViewer: false,
          lastActivityAt: null,
        }),
        expect.objectContaining({
          manager: {
            id: 'head-1',
            fullName: 'Manager',
            email: 'manager@crm.dev',
          },
          isViewer: true,
        }),
      ]);
      // The viewer's row is counted on the same branch, by their own id.
      const headLeadCounts = prisma.lead.count.mock.calls.filter(
        ([args]: any) => args.where.managerId === 'head-1',
      );
      expect(headLeadCounts.length).toBeGreaterThan(0);
      headLeadCounts.forEach(([args]: any) =>
        expect(args.where.branchId).toBe('branch-1'),
      );
    });

    it("gives a company-wide viewer every branch's managers, each with its branch, and no row of their own", async () => {
      const { service, prisma } = build();
      prisma.user.findMany.mockResolvedValue([
        {
          id: 'm1',
          fullName: 'Manager One',
          email: 'm1@crm.dev',
          branch: { id: 'b1', name: 'Center' },
        },
        {
          id: 'm2',
          fullName: 'Manager Two',
          email: 'm2@crm.dev',
          branch: { id: 'b2', name: 'South' },
        },
      ]);

      const result = await service.getTeamSnapshot(adminUser);

      expect(
        prisma.user.findMany.mock.calls[0][0].where.branchId,
      ).toBeUndefined();
      expect(result).toEqual([
        expect.objectContaining({
          manager: expect.objectContaining({ id: 'm1' }),
          branch: { id: 'b1', name: 'Center' },
          isViewer: false,
        }),
        expect.objectContaining({
          manager: expect.objectContaining({ id: 'm2' }),
          branch: { id: 'b2', name: 'South' },
          isViewer: false,
        }),
      ]);
      prisma.lead.count.mock.calls.forEach(([args]: any) =>
        expect(args.where.branchId).toBeUndefined(),
      );
    });

    it('narrows a company-wide viewer to the branch they filter to', async () => {
      const { service, prisma } = build();
      prisma.user.findMany.mockResolvedValue([]);

      await service.getTeamSnapshot(adminUser, 'b2');

      expect(prisma.user.findMany.mock.calls[0][0].where.branchId).toBe('b2');
    });

    it('keeps a branch-scoped head on their own branch whatever branch they ask for', async () => {
      const { service, prisma } = build();
      prisma.user.findMany.mockResolvedValue([]);

      await service.getTeamSnapshot(salesHeadUser, 'other-branch');

      expect(prisma.user.findMany.mock.calls[0][0].where.branchId).toBe(
        'branch-1',
      );
    });
  });

  describe('getTeamPerformance', () => {
    it('rejects a SALES_HEAD not assigned to a branch', async () => {
      const { service } = build();
      await expect(
        service.getTeamPerformance({ ...salesHeadUser, branchId: null }, 30),
      ).rejects.toThrow(ForbiddenException);
    });

    it("with no managers on the branch, still returns the viewer's own row (SH-9)", async () => {
      const { service, prisma } = build();
      prisma.user.findMany.mockResolvedValue([]);

      const result = await service.getTeamPerformance(salesHeadUser, 30);

      expect(result.managers).toEqual([
        expect.objectContaining({
          manager: expect.objectContaining({ id: 'head-1' }),
          isViewer: true,
        }),
      ]);
    });

    it("puts each manager's period results, cash collected and overdue balance side by side", async () => {
      const { service, prisma } = build();
      prisma.user.findMany.mockResolvedValue([
        { id: 'm-1', fullName: 'Aidana', email: 'a@crm.dev' },
        { id: 'm-2', fullName: 'Cholpon', email: 'c@crm.dev' },
      ]);
      prisma.lead.groupBy.mockResolvedValue([
        { managerId: 'm-1', _count: { _all: 10 } },
        { managerId: 'm-2', _count: { _all: 4 } },
      ]);
      prisma.deal.groupBy
        .mockResolvedValueOnce([{ managerId: 'm-1', _count: { _all: 5 } }]) // created
        .mockResolvedValueOnce([{ managerId: 'm-1', _count: { _all: 2 } }]); // won
      prisma.payment.aggregate
        .mockResolvedValueOnce({ _sum: { amount: 30000 } })
        .mockResolvedValueOnce({ _sum: { amount: null } });
      prisma.paymentSchedule.aggregate
        .mockResolvedValueOnce({
          _sum: { amount: 90000, paidAmount: 5000 },
          _count: { _all: 6 },
        })
        .mockResolvedValueOnce({
          _sum: { amount: null, paidAmount: null },
          _count: { _all: 0 },
        });

      const result = await service.getTeamPerformance(salesHeadUser, 30);

      expect(result.managers).toEqual([
        expect.objectContaining({
          manager: expect.objectContaining({ id: 'm-1' }),
          isViewer: false,
          leadsAssigned: 10,
          dealsCreated: 5,
          dealsWon: 2,
          conversionRate: 0.2,
          revenue: 30000,
          overduePayments: { installments: 6, amount: 85000 },
        }),
        expect.objectContaining({
          manager: expect.objectContaining({ id: 'm-2' }),
          leadsAssigned: 4,
          dealsCreated: 0,
          dealsWon: 0,
          conversionRate: 0,
          revenue: 0,
          overduePayments: { installments: 0, amount: 0 },
        }),
        expect.objectContaining({
          manager: expect.objectContaining({ id: 'head-1' }),
          isViewer: true,
        }),
      ]);
    });

    it("keeps every query on the Sales Head's own branch", async () => {
      const { service, prisma } = build();
      prisma.user.findMany.mockResolvedValue([
        { id: 'm-1', fullName: 'Aidana', email: 'a@crm.dev' },
      ]);

      await service.getTeamPerformance(salesHeadUser, 30);

      expect(prisma.user.findMany.mock.calls[0][0].where.branchId).toBe(
        'branch-1',
      );
      expect(prisma.lead.groupBy.mock.calls[0][0].where.branchId).toBe(
        'branch-1',
      );
      expect(
        prisma.payment.aggregate.mock.calls[0][0].where.deal.branchId,
      ).toBe('branch-1');
    });
  });

  describe('getMyPerformance', () => {
    it('reports a zero conversion rate when no leads were assigned, instead of dividing by zero', async () => {
      const { service, prisma } = build();
      prisma.lead.count.mockResolvedValue(0);

      const result = await service.getMyPerformance(adminUser, 30);
      expect(result.conversionRate).toBe(0);
    });

    it('computes dealsWon / leadsAssigned when leads exist', async () => {
      const { service, prisma } = build();
      prisma.lead.count.mockResolvedValue(10);
      prisma.deal.count.mockResolvedValueOnce(6).mockResolvedValueOnce(3);

      const result = await service.getMyPerformance(adminUser, 30);
      expect(result.conversionRate).toBe(0.3);
    });

    it('scopes every count to the acting manager themself, not a query param', async () => {
      const { service, prisma } = build();
      await service.getMyPerformance(adminUser, 30);

      expect(prisma.lead.count).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ managerId: 'admin-1' }),
        }),
      );
    });
  });

  describe('getMyPerformance: deals won', () => {
    it('counts contracts signed in the period, not only fully paid deals', async () => {
      const { service, prisma } = build();
      await service.getMyPerformance(adminUser, 30);

      const wonWhere = prisma.deal.count.mock.calls
        .map((call: any[]) => call[0].where)
        .find((where: any) => where.status);
      expect(wonWhere.status).toEqual({
        in: ['CONTRACT_SIGNED', 'ACTIVE', 'COMPLETED'],
      });
      expect(wonWhere.contractDate.gte).toBeInstanceOf(Date);
      expect(wonWhere.createdAt).toBeUndefined();
    });
  });

  describe('getFunnel', () => {
    it('narrows to one manager when a branch or company viewer picks one, keeping the branch filter', async () => {
      const { service, prisma } = build();
      await service.getFunnel(salesHeadUser, undefined, undefined, 'manager-7');

      expect(prisma.lead.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            managerId: 'manager-7',
            branchId: 'branch-1',
          }),
        }),
      );
      expect(prisma.deal.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ managerId: 'manager-7' }),
        }),
      );
    });

    it('ignores a picked manager for a self-scoped viewer, who only ever sees their own', async () => {
      const { service, prisma } = build();
      await service.getFunnel(
        selfScopedUser,
        undefined,
        undefined,
        'manager-7',
      );

      expect(prisma.lead.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ managerId: 'self-1' }),
        }),
      );
    });

    it('reports zero conversion rates when there are no leads at all', async () => {
      const { service, prisma } = build();
      prisma.lead.count.mockResolvedValue(0);

      const result = await service.getFunnel(adminUser);
      expect(result.leadToDealConversionRate).toBe(0);
      expect(result.leadToWonConversionRate).toBe(0);
    });

    it('computes conversion as the share of leads whose client reached the stage', async () => {
      const { service, prisma } = build();
      // total leads, leads whose client has any deal, leads whose client has a won deal
      prisma.lead.count.mockImplementation(({ where }: any) => {
        if (!where.client) return Promise.resolve(20);
        return Promise.resolve(where.client.deals.some.status ? 3 : 6);
      });
      prisma.deal.groupBy.mockResolvedValue([
        { status: DealStatus.ACTIVE, _count: { _all: 25 } },
        { status: DealStatus.COMPLETED, _count: { _all: 2 } },
      ]);
      prisma.deal.count.mockResolvedValue(2);

      const result = await service.getFunnel(adminUser);

      expect(result.totalDeals).toBe(27);
      expect(result.leadToDealConversionRate).toBe(6 / 20);
      expect(result.leadToWonConversionRate).toBe(3 / 20);
    });

    it('stays at or below 100% when deals outnumber leads (walk-in bookings)', async () => {
      const { service, prisma } = build();
      prisma.lead.count.mockImplementation(({ where }: any) =>
        Promise.resolve(where.client ? 11 : 11),
      );
      prisma.deal.groupBy.mockResolvedValue([
        { status: DealStatus.ACTIVE, _count: { _all: 12 } },
      ]);

      const result = await service.getFunnel(adminUser);

      expect(result.leadToDealConversionRate).toBeLessThanOrEqual(1);
    });

    it('fills every LeadStatus and DealStatus with zero when absent from the groupBy', async () => {
      const { service, prisma } = build();
      prisma.lead.count.mockResolvedValue(1);

      const result = await service.getFunnel(adminUser);

      expect(result.leadsByStatus).toHaveLength(
        Object.values(LeadStatus).length,
      );
      expect(result.dealsByStatus).toHaveLength(
        Object.values(DealStatus).length,
      );
      expect(result.leadsByStatus.every((r) => r.count === 0)).toBe(true);
    });
  });

  describe('getAttentionItems', () => {
    it("pins a Sales Head's approval and overdue queues to their own branch", async () => {
      const { service, prisma } = build();
      await service.getAttentionItems(salesHeadUser, undefined, 'other-branch');

      expect(prisma.deal.count).toHaveBeenCalledWith({
        where: expect.objectContaining({
          branchId: 'branch-1',
          discountApprovalStatus: 'PENDING',
          status: 'RESERVED',
        }),
      });
      expect(prisma.paymentSchedule.aggregate).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            status: 'OVERDUE',
            deal: expect.objectContaining({ branchId: 'branch-1' }),
          }),
        }),
      );
    });

    it("lists only the caller's own pending requests and overdue deals for a self-scoped viewer", async () => {
      const { service, prisma } = build();
      await service.getAttentionItems(selfScopedUser);

      expect(prisma.deal.count).toHaveBeenCalledWith({
        where: expect.objectContaining({ managerId: 'self-1' }),
      });
      expect(prisma.paymentSchedule.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            deal: expect.objectContaining({ managerId: 'self-1' }),
          }),
        }),
      );
    });

    it('reports what is still owed per overdue deal, oldest first, plus the overall total', async () => {
      const { service, prisma } = build();
      prisma.paymentSchedule.groupBy.mockResolvedValue([
        {
          dealId: 'deal-1',
          _sum: { amount: 30000, paidAmount: 5000 },
          _min: { dueDate: new Date('2026-09-01') },
          _count: { _all: 2 },
        },
      ]);
      prisma.paymentSchedule.aggregate.mockResolvedValue({
        _sum: { amount: 90000, paidAmount: 5000 },
        _count: { _all: 6 },
      });
      prisma.deal.findMany.mockImplementation(({ where }: any) =>
        Promise.resolve(
          where.id
            ? [
                {
                  id: 'deal-1',
                  dealNumber: 'D-2026-0001',
                  client: { fullName: 'Client' },
                  manager: { id: 'm-1', fullName: 'Aidana' },
                },
              ]
            : [],
        ),
      );

      const result = await service.getAttentionItems(salesHeadUser);

      expect(result.overduePayments).toEqual({
        installments: 6,
        amount: 85000,
        deals: [
          expect.objectContaining({
            id: 'deal-1',
            installments: 2,
            amount: 25000,
            oldestDueDate: new Date('2026-09-01'),
          }),
        ],
      });
    });
  });

  describe('getAttentionItems schedule needed (E2E-4)', () => {
    it('lists active deals with no schedule, with what is left to pay, for someone who can make one', async () => {
      const { service, prisma } = build();
      prisma.deal.findMany.mockImplementation(({ where }: any) =>
        Promise.resolve(
          where.paymentSchedules?.none
            ? [
                {
                  id: 'deal-1',
                  dealNumber: 'D-2026-0001',
                  salePrice: new Prisma.Decimal(5022000),
                  contractDate: null,
                  client: { fullName: 'Нурлан Асанов' },
                  manager: null,
                },
              ]
            : [],
        ),
      );
      prisma.deal.count.mockImplementation(({ where }: any) =>
        Promise.resolve(where.paymentSchedules?.none ? 1 : 0),
      );
      prisma.payment.groupBy.mockResolvedValue([
        { dealId: 'deal-1', _sum: { amount: new Prisma.Decimal(300000) } },
      ]);

      const result = await service.getAttentionItems({
        ...branchUser,
        permissions: ['deals.manage_payments'],
      });

      expect(result.scheduleNeeded).toEqual({
        total: 1,
        deals: [expect.objectContaining({ id: 'deal-1', remaining: 4722000 })],
      });
      const where = prisma.deal.findMany.mock.calls.find(
        ([arg]: any) => arg.where.paymentSchedules?.none,
      )[0].where;
      expect(where).toEqual(
        expect.objectContaining({
          branchId: 'branch-1',
          status: DealStatus.ACTIVE,
        }),
      );
    });

    it('leaves the queue empty for someone who cannot make a schedule', async () => {
      const { service } = build();
      const result = await service.getAttentionItems(salesHeadUser);
      expect(result.scheduleNeeded).toEqual({ total: 0, deals: [] });
    });
  });

  describe('getFinanceOverview', () => {
    it('rejects when the user has no company', async () => {
      const { service } = build();
      await expect(
        service.getFinanceOverview({ ...adminUser, companyId: null }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('reports each schedule bucket as amount minus paidAmount', async () => {
      const { service, prisma } = build();
      (prisma.paymentSchedule.aggregate as jest.Mock)
        .mockResolvedValueOnce({
          _sum: { amount: 5000, paidAmount: 2000 },
          _count: { _all: 3 },
        }) // overdue
        .mockResolvedValueOnce({
          _sum: { amount: 1200, paidAmount: 0 },
          _count: { _all: 1 },
        }) // upcoming
        .mockResolvedValueOnce({
          _sum: { amount: 9000, paidAmount: 3000 },
          _count: { _all: 0 },
        }); // outstanding

      const result = await service.getFinanceOverview(adminUser);

      expect(result.overdue).toEqual({ amount: 3000, count: 3 });
      expect(result.upcoming).toEqual({ amount: 1200, count: 1 });
      expect(result.outstandingBalance).toBe(6000);
    });

    // E2E-4: an activated deal with no schedule yet used to count as 0.
    it("counts an active deal's unpaid balance as outstanding before it has a schedule", async () => {
      const { service, prisma } = build();
      (prisma.paymentSchedule.aggregate as jest.Mock)
        .mockResolvedValueOnce({
          _sum: { amount: null, paidAmount: null },
          _count: { _all: 0 },
        }) // overdue
        .mockResolvedValueOnce({
          _sum: { amount: null, paidAmount: null },
          _count: { _all: 0 },
        }) // upcoming
        .mockResolvedValueOnce({
          _sum: { amount: 9000, paidAmount: 3000 },
          _count: { _all: 0 },
        }); // outstanding
      prisma.deal.aggregate.mockResolvedValue({
        _sum: { salePrice: new Prisma.Decimal(5022000) },
        _count: { _all: 1 },
      });
      prisma.payment.aggregate
        .mockResolvedValueOnce({ _sum: { amount: null } }) // collected this month
        .mockResolvedValueOnce({
          _sum: { amount: new Prisma.Decimal(300000) },
        }); // paid on unscheduled deals

      const result = await service.getFinanceOverview(adminUser);

      expect(result.unscheduled).toEqual({ amount: 4722000, count: 1 });
      expect(result.outstandingBalance).toBe(6000 + 4722000);
      const unscheduledWhere = prisma.deal.aggregate.mock.calls[0][0].where;
      expect(unscheduledWhere).toEqual(
        expect.objectContaining({
          companyId: 'company-1',
          status: DealStatus.ACTIVE,
          paymentSchedules: { none: { deletedAt: null } },
        }),
      );
    });

    it('fills every PaymentMethod with a zero amount when absent from the groupBy', async () => {
      const { service, prisma } = build();
      prisma.payment.groupBy.mockResolvedValue([
        { paymentMethod: 'CASH', _sum: { amount: 500 } },
      ]);

      const result = await service.getFinanceOverview(adminUser);

      const cash = result.cashFlowByMethod.find((c) => c.method === 'CASH');
      const other = result.cashFlowByMethod.find((c) => c.method === 'OTHER');
      expect(cash?.amount).toBe(500);
      expect(other?.amount).toBe(0);
    });

    it('narrows every figure to the chosen project', async () => {
      const { service, prisma } = build();
      await service.getFinanceOverview(adminUser, undefined, 'project-7');

      const scoped = expect.objectContaining({
        where: expect.objectContaining({
          deal: expect.objectContaining({ projectId: 'project-7' }),
        }),
      });
      expect(prisma.payment.aggregate).toHaveBeenCalledWith(scoped);
      expect(prisma.payment.groupBy).toHaveBeenCalledWith(scoped);
      expect(prisma.paymentSchedule.aggregate).toHaveBeenCalledWith(scoped);
    });

    it("counts part-paid installments as coming due, and splits only this month's cash by method", async () => {
      const { service, prisma } = build();
      await service.getFinanceOverview(adminUser);

      const upcomingWhere = (prisma.paymentSchedule.aggregate as jest.Mock).mock
        .calls[1][0].where;
      expect(upcomingWhere.status).toEqual({ in: ['PENDING', 'PARTIAL'] });

      const collectedWhere = (prisma.payment.aggregate as jest.Mock).mock
        .calls[0][0].where;
      const byMethodWhere = (prisma.payment.groupBy as jest.Mock).mock
        .calls[0][0].where;
      expect(byMethodWhere.paidAt).toEqual(collectedWhere.paidAt);
    });

    it('pins a branch-scoped role to their own branch, ignoring any passed branchId', async () => {
      const { service, prisma } = build();
      await service.getFinanceOverview(branchUser, 'other-branch');

      expect(prisma.payment.aggregate).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            deal: expect.objectContaining({ branchId: 'branch-1' }),
          }),
        }),
      );
    });
  });

  describe('exportFunnelXlsx', () => {
    it('produces a non-empty xlsx buffer built from the funnel', async () => {
      const { service } = build();
      const buffer = await service.exportFunnelXlsx(adminUser);

      expect(Buffer.isBuffer(buffer)).toBe(true);
      expect(buffer.length).toBeGreaterThan(0);

      const sheets = await readXlsxSheets(buffer);
      expect(sheets.map((sheet) => sheet.name)).toEqual([
        'Leads by status',
        'Deals by status',
        'Summary',
      ]);
    });
  });

  describe('periodBounds', () => {
    it('compares a month to date with the same days of the previous month', () => {
      const now = new Date(2026, 10, 27, 12);
      const b = periodBounds('month', now);
      expect(b.start).toEqual(new Date(2026, 10, 1));
      expect(b.end).toEqual(new Date(2026, 11, 1));
      expect(b.previousStart).toEqual(new Date(2026, 9, 1));
      expect(b.previousEnd).toEqual(new Date(2026, 9, 27, 12));
    });

    it('never runs the previous stretch past the start of this period', () => {
      const b = periodBounds('month', new Date(2026, 2, 31, 10));
      expect(b.previousStart).toEqual(new Date(2026, 1, 1));
      expect(b.previousEnd).toEqual(new Date(2026, 2, 1));
    });

    it('uses calendar quarters and years', () => {
      const now = new Date(2026, 10, 27);
      expect(periodBounds('quarter', now).start).toEqual(new Date(2026, 9, 1));
      expect(periodBounds('quarter', now).previousStart).toEqual(
        new Date(2026, 6, 1),
      );
      expect(periodBounds('year', now).start).toEqual(new Date(2026, 0, 1));
      expect(periodBounds('year', now).previousStart).toEqual(
        new Date(2025, 0, 1),
      );
    });

    it('falls back to month for an unknown period', () => {
      expect(parseDashboardPeriod('decade')).toBe('month');
      expect(parseDashboardPeriod(undefined)).toBe('month');
      expect(parseDashboardPeriod('year')).toBe('year');
    });
  });

  describe('getSalesSummary', () => {
    it('scopes deals, payments and leads to the caller for a self-scoped viewer', async () => {
      const { service, prisma } = build();
      await service.getSalesSummary(
        selfScopedUser,
        'month',
        undefined,
        'branch-other',
      );

      const dealWhere = prisma.deal.aggregate.mock.calls[0][0].where;
      expect(dealWhere).toMatchObject({
        companyId: 'company-1',
        branchId: 'branch-1',
        managerId: 'self-1',
      });
      expect(
        prisma.payment.aggregate.mock.calls[0][0].where.deal,
      ).toMatchObject({ branchId: 'branch-1', managerId: 'self-1' });
      expect(prisma.lead.count.mock.calls[0][0].where).toMatchObject({
        branchId: 'branch-1',
        managerId: 'self-1',
      });
    });

    it('returns a zero conversion rate when there are no new leads', async () => {
      const { service } = build();
      const result = await service.getSalesSummary(adminUser, 'quarter');
      expect(result.current.conversionRate).toBe(0);
      expect(result.previous.conversionRate).toBe(0);
    });

    it('adds up overdue per deal and counts the deals', async () => {
      const { service, prisma } = build();
      prisma.paymentSchedule.groupBy.mockResolvedValue([
        {
          dealId: 'd1',
          _sum: {
            amount: new Prisma.Decimal(1000),
            paidAmount: new Prisma.Decimal(200),
          },
        },
        {
          dealId: 'd2',
          _sum: { amount: new Prisma.Decimal(500), paidAmount: null },
        },
      ]);
      const result = await service.getSalesSummary(adminUser, 'month');
      expect(result.collections.overdue).toEqual({ amount: 1300, deals: 2 });
    });
  });

  describe('getInventoryByProject', () => {
    it('stays company-wide and splits counts and list value by status', async () => {
      const { service, prisma } = build();
      prisma.project.findMany.mockResolvedValue([
        { id: 'p1', name: 'Alpha', status: 'ACTIVE' },
        { id: 'p2', name: 'Empty', status: 'DRAFT' },
      ]);
      prisma.unit.groupBy.mockResolvedValue([
        {
          projectId: 'p1',
          status: UnitStatus.AVAILABLE,
          _count: { _all: 3 },
          _sum: { price: new Prisma.Decimal(300) },
        },
        {
          projectId: 'p1',
          status: UnitStatus.SOLD,
          _count: { _all: 1 },
          _sum: { price: new Prisma.Decimal(100) },
        },
      ]);

      const rows = await service.getInventoryByProject(branchUser);

      expect(prisma.unit.groupBy.mock.calls[0][0].where).not.toHaveProperty(
        'branchId',
      );
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        total: 4,
        available: { count: 3, value: 300 },
        sold: { count: 1, value: 100 },
        soldShare: 0.25,
      });
    });
  });

  describe('getManagerPerformance', () => {
    it('pins a team lead to their own branch and includes their own row', async () => {
      const { service, prisma } = build();
      prisma.user.findMany.mockResolvedValue([
        { id: 'manager-1', fullName: 'M', email: 'm@x', branch: null },
      ]);
      prisma.deal.groupBy.mockResolvedValue([
        {
          managerId: 'manager-1',
          _count: { _all: 2 },
          _sum: { salePrice: new Prisma.Decimal(5000) },
        },
      ]);

      const result = await service.getManagerPerformance(
        salesHeadUser,
        'month',
        undefined,
        'branch-other',
      );

      expect(prisma.user.findMany.mock.calls[0][0].where.branchId).toBe(
        'branch-1',
      );
      expect(prisma.deal.groupBy.mock.calls[0][0].where.branchId).toBe(
        'branch-1',
      );
      expect(result.managers.map((m) => m.manager.id)).toEqual([
        'manager-1',
        'head-1',
      ]);
      expect(result.managers[0]).toMatchObject({
        contractsSigned: 2,
        salesVolume: 5000,
        conversionRate: 0,
      });
    });

    it('lets a company-wide viewer narrow to one branch', async () => {
      const { service, prisma } = build();
      await service.getManagerPerformance(
        adminUser,
        'year',
        undefined,
        'branch-2',
      );
      expect(prisma.user.findMany.mock.calls[0][0].where.branchId).toBe(
        'branch-2',
      );
    });
  });
});
