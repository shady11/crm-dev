import { BadRequestException, ConflictException } from '@nestjs/common';
import { PlansService } from './plans.service';

const actor = {
  id: 'u1',
  email: 'admin@co.test',
  name: 'Admin',
  companyId: 'c1',
} as any;

function setup(
  overrides: { plan?: unknown; subscription?: object; request?: unknown } = {},
) {
  const prisma = {
    plan: {
      findUnique: jest
        .fn()
        .mockResolvedValue(
          overrides.plan ?? { id: 'p2', name: 'Pro', isActive: true },
        ),
    },
    subscription: {
      findUnique: jest.fn().mockResolvedValue(
        // getCompanyPlan reads the plan along with the subscription.
        overrides.subscription
          ? { plan: { id: 'p1', name: 'Start' }, ...overrides.subscription }
          : null,
      ),
      upsert: jest.fn(),
    },
    company: { findFirst: jest.fn().mockResolvedValue({ id: 'c1' }) },
    planRequest: {
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      create: jest.fn().mockResolvedValue({ id: 'r-new' }),
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn().mockResolvedValue(overrides.request ?? null),
      update: jest.fn(),
    },
    $transaction: jest.fn((ops: unknown[]) => Promise.all(ops)),
  };
  const planLimits = {
    getEntitlements: jest
      .fn()
      .mockResolvedValue({ maxProjects: null, maxUsers: null }),
    getUsage: jest.fn().mockResolvedValue({ projects: 0, users: 0 }),
  };
  const auditLog = { record: jest.fn() };
  const platformNotifications = {
    planRequested: jest.fn(),
    planRequestResolved: jest.fn(),
  };
  const service = new PlansService(
    prisma as any,
    auditLog as any,
    {} as any,
    planLimits as any,
    platformNotifications as any,
  );
  return { service, prisma, platformNotifications };
}

describe('PlansService plan requests', () => {
  it('replaces a pending request with the new one', async () => {
    const { service, prisma } = setup();

    await service.createRequest(actor, 'c1', {
      planId: 'p2',
      message: '  More users please ',
    });

    expect(prisma.planRequest.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { companyId: 'c1', status: 'PENDING' },
        data: expect.objectContaining({ status: 'CANCELED' }),
      }),
    );
    expect(prisma.planRequest.create).toHaveBeenCalledWith({
      data: {
        companyId: 'c1',
        planId: 'p2',
        requestedById: 'u1',
        message: 'More users please',
      },
    });
  });

  it("refuses a plan that isn't on offer", async () => {
    const { service, prisma } = setup({ plan: { id: 'p2', isActive: false } });

    await expect(
      service.createRequest(actor, 'c1', { planId: 'p2' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.planRequest.create).not.toHaveBeenCalled();
  });

  it.each(['TRIAL', 'PAST_DUE', 'CANCELED'])(
    'lets a company on a %s plan ask to keep it',
    async (status) => {
      const { service, prisma } = setup({
        subscription: { planId: 'p2', status },
      });

      await service.createRequest(actor, 'c1', { planId: 'p2' });
      expect(prisma.planRequest.create).toHaveBeenCalled();
    },
  );

  it.each([
    [{ status: 'TRIAL' }, undefined],
    [{}, { planId: 'p2', status: 'TRIAL' }],
    [{ status: 'PAST_DUE' }, { planId: 'p2', status: 'ACTIVE' }],
  ])(
    'keeps the request pending while the plan is not active (%j)',
    async (dto, subscription) => {
      const { service, prisma, platformNotifications } = setup({
        subscription,
      });

      await service.upsertSubscription(actor, 'c1', {
        planId: 'p2',
        ...dto,
      } as any);

      expect(prisma.planRequest.updateMany).not.toHaveBeenCalled();
      expect(platformNotifications.planRequestResolved).not.toHaveBeenCalled();
    },
  );

  it('refuses the plan the company is already paying for', async () => {
    const { service } = setup({
      subscription: { planId: 'p2', status: 'ACTIVE' },
    });

    await expect(
      service.createRequest(actor, 'c1', { planId: 'p2' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("approves the company's request when the operator assigns that plan", async () => {
    const { service, prisma } = setup();

    await service.upsertSubscription(actor, 'c1', { planId: 'p2' });

    expect(prisma.planRequest.updateMany).toHaveBeenCalledWith({
      where: { companyId: 'c1', planId: 'p2', status: 'PENDING' },
      data: expect.objectContaining({ status: 'APPROVED', resolvedById: 'u1' }),
    });
  });

  it('dismisses only a pending request', async () => {
    const { service } = setup({ request: { id: 'r1', status: 'APPROVED' } });

    await expect(service.dismissRequest(actor, 'r1')).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('tells the operators about a new request, and that it replaced the pending one', async () => {
    const { service, prisma, platformNotifications } = setup();
    prisma.planRequest.findMany.mockResolvedValue([
      { id: 'r-old', companyId: 'c1', plan: { name: 'Business' } },
    ]);

    await service.createRequest(actor, 'c1', { planId: 'p2' });

    expect(platformNotifications.planRequestResolved).toHaveBeenCalledWith(
      { id: 'r-old', companyId: 'c1', planName: 'Business' },
      'canceled',
    );
    expect(platformNotifications.planRequested).toHaveBeenCalledWith({
      id: 'r-new',
      companyId: 'c1',
      planName: 'Pro',
      byName: 'Admin',
    });
  });

  it("marks the operators' notification approved when the plan is assigned", async () => {
    const { service, prisma, platformNotifications } = setup();
    prisma.planRequest.findMany.mockResolvedValue([
      { id: 'r1', companyId: 'c1', plan: { name: 'Pro' } },
    ]);

    await service.upsertSubscription(actor, 'c1', { planId: 'p2' });

    expect(platformNotifications.planRequestResolved).toHaveBeenCalledWith(
      { id: 'r1', companyId: 'c1', planName: 'Pro' },
      'approved',
    );
  });
});
