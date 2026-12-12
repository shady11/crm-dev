import { adminUser, build } from './dashboard.test-utils';

describe('DashboardPersonalService', () => {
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
});
