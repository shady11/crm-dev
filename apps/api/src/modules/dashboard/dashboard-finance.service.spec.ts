import { ForbiddenException } from '@nestjs/common';
import { DealStatus, Prisma, UnitStatus } from '@/generated/prisma/client';
import {
  branchUser,
  adminUser,
  selfScopedUser,
  build,
} from './dashboard.test-utils';

describe('DashboardFinanceService', () => {
  describe('getFinanceOverview', () => {
    it('rejects when the user has no company', async () => {
      const { service } = build();
      await expect(
        service.getFinanceOverview({ ...adminUser, companyId: null }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('reports each schedule bucket as amount minus paidAmount', async () => {
      const { service, prisma } = build();
      prisma.paymentSchedule.aggregate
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
      prisma.paymentSchedule.aggregate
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

      const upcomingWhere =
        prisma.paymentSchedule.aggregate.mock.calls[1][0].where;
      expect(upcomingWhere.status).toEqual({ in: ['PENDING', 'PARTIAL'] });

      const collectedWhere = prisma.payment.aggregate.mock.calls[0][0].where;
      const byMethodWhere = prisma.payment.groupBy.mock.calls[0][0].where;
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
});
