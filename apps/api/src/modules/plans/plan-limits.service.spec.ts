import { ForbiddenException } from '@nestjs/common';
import { ProjectStatus } from '@/generated/prisma/client';
import { PlanLimitsService, takesProjectSlot } from './plan-limits.service';

function setup(subscription: unknown, usage = { projects: 0, users: 0 }) {
  const prisma = {
    subscription: { findUnique: jest.fn().mockResolvedValue(subscription) },
    project: { count: jest.fn().mockResolvedValue(usage.projects) },
    user: { count: jest.fn().mockResolvedValue(usage.users) },
  };
  return { service: new PlanLimitsService(prisma as any), prisma };
}

const subscription = (
  plan: {
    maxProjects: number | null;
    maxUsers: number | null;
    features?: string[];
  },
  extras = { extraProjects: 0, extraUsers: 0 },
) => ({
  ...extras,
  plan: { features: [], ...plan },
});

describe('PlanLimitsService', () => {
  it('leaves a company with no plan unrestricted', async () => {
    const { service, prisma } = setup(null, { projects: 999, users: 999 });

    await expect(service.assertCanAddProject('c1')).resolves.toBeUndefined();
    await expect(service.assertCanAddUser('c1')).resolves.toBeUndefined();
    await expect(service.hasFeature('c1', 'custom_roles')).resolves.toBe(true);
    // No limit means nothing to count.
    expect(prisma.project.count).not.toHaveBeenCalled();
  });

  it("refuses a project past the plan's limit with PLAN_LIMIT_REACHED", async () => {
    const { service } = setup(subscription({ maxProjects: 1, maxUsers: 5 }), {
      projects: 1,
      users: 0,
    });

    const error = await service.assertCanAddProject('c1').catch((e) => e);
    expect(error).toBeInstanceOf(ForbiddenException);
    expect(error.getResponse()).toMatchObject({
      code: 'PLAN_LIMIT_REACHED',
      resource: 'projects',
      limit: 1,
    });
  });

  it("counts purchased extras on top of the plan's limits", async () => {
    const { service } = setup(
      subscription(
        { maxProjects: 1, maxUsers: 5 },
        { extraProjects: 2, extraUsers: 3 },
      ),
      { projects: 2, users: 7 },
    );

    await expect(service.assertCanAddProject('c1')).resolves.toBeUndefined();
    await expect(service.assertCanAddUser('c1')).resolves.toBeUndefined();
    await expect(service.getEntitlements('c1')).resolves.toMatchObject({
      maxProjects: 3,
      maxUsers: 8,
    });
  });

  it('refuses a user past the limit', async () => {
    const { service } = setup(
      subscription({ maxProjects: null, maxUsers: 5 }),
      { projects: 0, users: 5 },
    );

    await expect(service.assertCanAddUser('c1')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    // An unlimited project count stays unlimited.
    await expect(service.assertCanAddProject('c1')).resolves.toBeUndefined();
  });

  it('counts only projects in sale and only active users', async () => {
    const { service, prisma } = setup(
      subscription({ maxProjects: 3, maxUsers: 3 }),
    );

    await service.getUsage('c1');

    expect(prisma.project.count).toHaveBeenCalledWith({
      where: {
        companyId: 'c1',
        deletedAt: null,
        status: { in: ['PLANNING', 'ACTIVE', 'PAUSED'] },
      },
    });
    expect(prisma.user.count).toHaveBeenCalledWith({
      where: { companyId: 'c1', isActive: true, deletedAt: null },
    });
  });

  it('grants only the features on the plan', async () => {
    const { service } = setup(
      subscription({ maxProjects: 1, maxUsers: 5, features: ['excel_export'] }),
    );

    await expect(service.hasFeature('c1', 'excel_export')).resolves.toBe(true);
    await expect(service.hasFeature('c1', 'custom_roles')).resolves.toBe(false);
  });

  it('frees the slot of drafts and finished projects', () => {
    expect(takesProjectSlot(ProjectStatus.DRAFT)).toBe(false);
    expect(takesProjectSlot(ProjectStatus.ACTIVE)).toBe(true);
    expect(takesProjectSlot(ProjectStatus.PAUSED)).toBe(true);
    expect(takesProjectSlot(ProjectStatus.SOLDOUT)).toBe(false);
    expect(takesProjectSlot(ProjectStatus.COMPLETED)).toBe(false);
    expect(takesProjectSlot(ProjectStatus.ARCHIVED)).toBe(false);
  });
});
