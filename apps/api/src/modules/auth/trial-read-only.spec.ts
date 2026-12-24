import { ConfigService } from '@nestjs/config';
import { PrismaService } from '@/database/prisma.service';
import {
  SessionValidationService,
  type JwtPayload,
} from './session-validation.service';

const DAY = 24 * 60 * 60 * 1000;

/**
 * A company whose trial has ended is read-only. The session is where that
 * happens: the user's permissions are cut down to the view ones, which both
 * PermissionsGuard and the web app's buttons go by.
 */
describe('a company whose trial has ended is read-only', () => {
  const payload = {
    id: 'u1',
    iat: Math.floor(Date.now() / 1000),
    exp: 0,
  } as JwtPayload;
  const ADMIN = [
    'leads.view',
    'leads.create',
    'deals.manage',
    'company_settings.view',
    'company_settings.edit',
  ];

  const sessionFor = (subscription: unknown, permissions = ADMIN) => {
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'u1',
          email: 'admin@crm.dev',
          fullName: 'Admin',
          roleId: 'role-company-admin',
          role: {
            name: 'Company Admin',
            isBranchScoped: false,
            discountLimit: null,
          },
          isSuperAdmin: false,
          companyId: 'company-1',
          isActive: true,
          sessionsValidFrom: new Date(0),
          company: {
            id: 'company-1',
            name: 'Co',
            suspendedAt: null,
            deletedAt: null,
            subscription,
          },
        }),
      },
      companyRoleDiscountLimit: {
        findUnique: jest.fn().mockResolvedValue(null),
      },
    } as unknown as PrismaService;
    const rbac = {
      getEffectivePermissions: jest.fn().mockResolvedValue(permissions),
    } as any;

    return new SessionValidationService(
      prisma,
      { get: jest.fn() } as unknown as ConfigService,
      rbac,
    ).validate(payload);
  };

  it('during the trial: everything as usual, and when it ends', async () => {
    const end = new Date(Date.now() + 3 * DAY);
    const user = await sessionFor({ status: 'TRIAL', currentPeriodEnd: end });

    expect(user.permissions).toEqual(ADMIN);
    expect(user.company).toMatchObject({
      readOnly: false,
      trialEndsAt: end.toISOString(),
      canRequestPlan: true,
    });
  });

  it('after the trial: only the view permissions, but still able to ask for a plan', async () => {
    const user = await sessionFor({
      status: 'TRIAL',
      currentPeriodEnd: new Date(Date.now() - 1000),
    });

    expect(user.permissions).toEqual(['leads.view', 'company_settings.view']);
    expect(user.company).toMatchObject({
      readOnly: true,
      trialEndsAt: null,
      canRequestPlan: true,
    });
  });

  it('a sales manager of a locked company can look but not ask for a plan', async () => {
    const user = await sessionFor(
      { status: 'TRIAL', currentPeriodEnd: new Date(Date.now() - 1000) },
      ['leads.view', 'leads.create'],
    );

    expect(user.permissions).toEqual(['leads.view']);
    expect(user.company?.canRequestPlan).toBe(false);
  });

  it.each(['PAST_DUE', 'CANCELED'])(
    'a %s plan locks the company too, and says why',
    async (status) => {
      const user = await sessionFor({ status, currentPeriodEnd: null });

      expect(user.permissions).toEqual(['leads.view', 'company_settings.view']);
      expect(user.company).toMatchObject({
        readOnly: true,
        readOnlyReason: status,
        canRequestPlan: true,
      });
    },
  );

  it('an active plan, or no plan, is never locked', async () => {
    for (const subscription of [
      { status: 'ACTIVE', currentPeriodEnd: new Date(Date.now() - DAY) },
      null,
    ]) {
      const user = await sessionFor(subscription);
      expect(user.permissions).toEqual(ADMIN);
      expect(user.company).toMatchObject({
        readOnly: false,
        trialEndsAt: null,
      });
    }
  });
});
