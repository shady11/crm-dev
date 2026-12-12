import { readXlsxSheets } from '@/common/utils/spreadsheet.util';
import { DealStatus, LeadStatus } from '@/generated/prisma/client';
import {
  adminUser,
  salesHeadUser,
  selfScopedUser,
  build,
} from './dashboard.test-utils';

describe('DashboardFunnelService', () => {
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
});
