import { AuthUser } from '@/common/types/auth-user.type';
import { ForbiddenException } from '@nestjs/common';
import { DealStatus, Prisma, UnitStatus } from '@/generated/prisma/client';
import {
  branchUser,
  adminUser,
  salesHeadUser,
  selfScopedUser,
  build,
} from './dashboard.test-utils';

/**
 * The dashboard services are read-only aggregation, but three things are worth
 * pinning down independently of the Prisma calls themselves: branch
 * resolution (a branch-scoped role is always pinned to their own branch,
 * never the query param — BR-B1), that units stay company-wide even for a
 * branch-scoped viewer (BR-C1), and every division (conversion rates) is
 * guarded against a zero denominator.
 */
describe('DashboardOverviewService', () => {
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

      const where = prisma.unit.groupBy.mock.calls[0][0].where;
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

      const where = prisma.unit.groupBy.mock.calls[0][0].where;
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

    it('getAttentionItems: a viewer who runs no team gets only their own tasks', async () => {
      const { service, prisma } = build();
      await service.getAttentionItems({
        ...adminUser,
        permissions: ['dashboard.finance_overview'],
      });
      await service.getAttentionItems({
        ...adminUser,
        permissions: ['dashboard.branch_comparison'],
      });

      const [own, everyone] = prisma.task.findMany.mock.calls;
      expect(own[0].where.assignedToId).toBe(adminUser.id);
      expect(everyone[0].where.assignedToId).toBeUndefined();
    });

    it('getAttentionItems: sends real totals next to the first few', async () => {
      const { service, prisma } = build();
      prisma.task.count.mockResolvedValueOnce(14).mockResolvedValueOnce(9);
      prisma.deal.count.mockResolvedValueOnce(8);

      const result = await service.getAttentionItems(selfScopedUser);

      expect(result).toMatchObject({
        urgentTasksTotal: 14,
        overdueTasksTotal: 9,
        expiringDealsTotal: 8,
      });
      // Same tasks, of which the overdue ones were due before today.
      const [due, overdue] = prisma.task.count.mock.calls;
      expect(overdue[0].where).toEqual({
        ...due[0].where,
        dueDate: { lte: expect.any(Date) },
      });
      const age = Date.now() - overdue[0].where.dueDate.lte.getTime();
      expect(age).toBeGreaterThanOrEqual(0);
      expect(age).toBeLessThanOrEqual(24 * 60 * 60 * 1000);
    });

    it("getRecentActivity: filters by the caller's own userId instead of branch, for a self-scoped viewer", async () => {
      const { service, prisma } = build();
      await service.getRecentActivity(selfScopedUser);

      expect(prisma.activity.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ userId: 'self-1' }),
        }),
      );
      const where = prisma.activity.findMany.mock.calls[0][0].where;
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

      const result = await service.getAttentionItems({
        ...salesHeadUser,
        permissions: ['leads.view'],
      });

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
      await service.getAttentionItems({
        ...selfScopedUser,
        permissions: [...selfScopedUser.permissions, 'leads.view'],
      });
      expect(prisma.lead.findMany.mock.calls[0][0].where.managerId).toBe(
        'self-1',
      );
    });

    it('getAttentionItems leaves leads out for a viewer who cannot open them', async () => {
      const { service, prisma } = build();
      const result = await service.getAttentionItems({
        ...adminUser,
        permissions: ['dashboard.view', 'dashboard.finance_overview'],
      });

      expect(prisma.lead.findMany).not.toHaveBeenCalled();
      expect(result.overdueFollowUps).toEqual({ total: 0, leads: [] });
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
      const paidAt = prisma.payment.aggregate.mock.calls[0][0].where.paidAt;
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
      prisma.deal.count.mockImplementation(({ where }: any) =>
        Promise.resolve(where.paymentSchedules?.some ? 4 : 0),
      );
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
        dealsTotal: 4,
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
});
