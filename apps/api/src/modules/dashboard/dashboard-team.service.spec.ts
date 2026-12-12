import { ForbiddenException } from '@nestjs/common';
import { Prisma } from '@/generated/prisma/client';
import { adminUser, salesHeadUser, build } from './dashboard.test-utils';

describe('DashboardTeamService', () => {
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
