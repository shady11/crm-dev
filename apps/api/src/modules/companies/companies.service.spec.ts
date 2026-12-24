import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '@/database/prisma.service';
import type { ModuleRef } from '@nestjs/core';
import { AuditLogService } from '@/modules/audit-log/audit-log.service';
import { ImpersonationService } from '@/modules/impersonation/impersonation.service';
import { SettingOptionsService } from '@/modules/setting-options/setting-options.service';
import { RbacService } from '@/modules/rbac/rbac.service';
import { AuthUser } from '@/common/types/auth-user.type';
import { PlanLimitsService } from '@/modules/plans/plan-limits.service';
import { CompaniesService } from './companies.service';

const actor: AuthUser = {
  id: 'super-1',
  email: 'ops@crm.dev',
  name: 'Ops',
  roleId: 'role-super-admin',
  roleName: 'Super Admin',
  isSuperAdmin: true,
  companyId: null,
  company: null,
  branchId: null,
  branch: null,
};

const auditLog = { record: jest.fn() } as unknown as AuditLogService;
const impersonation = {} as unknown as ImpersonationService;
const settingOptions = {
  assertActiveOption: jest.fn().mockResolvedValue(undefined),
} as unknown as SettingOptionsService;
const rbacService = {
  findDefaultCompanyAdminRoleId: jest
    .fn()
    .mockResolvedValue('role-company-admin'),
  findRoleIdsWithPermission: jest
    .fn()
    .mockResolvedValue(['role-company-admin']),
} as unknown as RbacService;
const handover = {
  preview: jest.fn().mockResolvedValue({ leads: 3, deals: 2, tasks: 5 }),
  handOver: jest.fn().mockResolvedValue({ leads: 3, deals: 2, tasks: 5 }),
};
const moduleRef = {
  get: jest.fn().mockReturnValue(handover),
} as unknown as ModuleRef;
const planLimits = {
  assertCanAddUser: jest.fn().mockResolvedValue(undefined),
} as unknown as PlanLimitsService;

describe('CompaniesService', () => {
  const baseDto = {
    name: 'Bishkek Dev',
    adminFullName: 'Aibek',
    adminEmail: 'Admin@BishkekDev.KG',
  };

  const build = (
    over: {
      existingUser?: unknown;
      existingCompany?: unknown;
      trialPlan?: unknown;
    } = {},
  ) => {
    const created: {
      company?: unknown;
      user?: any;
      branch?: unknown;
      subscription?: any;
    } = {};

    const tx = {
      branch: {
        create: jest.fn().mockImplementation(({ data }) => {
          created.branch = data;
          return Promise.resolve({ id: 'branch-1', ...data });
        }),
      },
      company: {
        create: jest.fn().mockImplementation(({ data }) => {
          created.company = data;
          return Promise.resolve({ id: 'company-1', ...data });
        }),
      },
      user: {
        create: jest.fn().mockImplementation(({ data }) => {
          created.user = data;
          return Promise.resolve(data);
        }),
      },
      plan: { findFirst: jest.fn().mockResolvedValue(over.trialPlan ?? null) },
      subscription: {
        create: jest.fn().mockImplementation(({ data }) => {
          created.subscription = data;
          return Promise.resolve(data);
        }),
      },
    };

    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue(over.existingUser ?? null),
      },
      company: {
        findFirst: jest.fn().mockResolvedValue(over.existingCompany ?? null),
      },
      $transaction: jest.fn().mockImplementation((fn) => fn(tx)),
    } as unknown as PrismaService;

    return {
      service: new CompaniesService(
        prisma,
        auditLog,
        impersonation,
        settingOptions,
        rbacService,
        moduleRef,
        planLimits,
      ),
      created,
    };
  };

  it('creates the company and its first admin together', async () => {
    const { service, created } = build();

    await service.create(actor, { ...baseDto });

    expect(created.company).toMatchObject({ name: 'Bishkek Dev' });
    expect(created.user).toMatchObject({
      roleId: 'role-company-admin',
      companyId: 'company-1',
    });
  });

  it('starts the company on the trial plan, read-only once it ends', async () => {
    const { service, created } = build({
      trialPlan: { id: 'plan-business', name: 'Business', trialDays: 14 },
    });
    const before = Date.now();

    await service.create(actor, { ...baseDto });

    expect(created.subscription).toMatchObject({
      companyId: 'company-1',
      planId: 'plan-business',
      status: 'TRIAL',
    });
    const days =
      (created.subscription.currentPeriodEnd.getTime() - before) /
      (24 * 60 * 60 * 1000);
    expect(Math.round(days)).toBe(14);
  });

  it('leaves the company without a plan when no plan offers a trial', async () => {
    const { service, created } = build();

    await service.create(actor, { ...baseDto });

    expect(created.subscription).toBeUndefined();
  });

  it('SA-8: starts the company with a first branch, so its sales team can be added straight away', async () => {
    const { service, created } = build();

    await service.create(actor, { ...baseDto });

    expect(created.branch).toEqual({
      companyId: 'company-1',
      name: 'Bishkek Dev',
    });
  });

  it('normalises the admin email so a differently-cased duplicate cannot slip through', async () => {
    const { service, created } = build();

    await service.create(actor, { ...baseDto });

    expect(created.user.email).toBe('admin@bishkekdev.kg');
  });

  it('defaults currency and locale to the pilot market rather than leaving them null', async () => {
    // A null currency renders as a dollar sign in the UI regardless of where
    // the company actually is.
    const { service, created } = build();

    await service.create(actor, { ...baseDto });

    expect(created.company).toMatchObject({ currency: 'KGS', locale: 'ru-RU' });
  });

  it('returns a generated password once and stores only its hash', async () => {
    const { service, created } = build();

    const result = await service.create(actor, { ...baseDto });
    const password = result.admin.generatedPassword;

    expect(typeof password).toBe('string');
    expect(created.user.passwordHash).not.toBe(password);
    await expect(
      bcrypt.compare(password, created.user.passwordHash),
    ).resolves.toBe(true);
  });

  it('generates a password that meets the policy and makes the admin replace it (SA-6)', async () => {
    const { service, created } = build();

    const result = await service.create(actor, { ...baseDto });

    expect(result.admin.generatedPassword).toMatch(
      /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/,
    );
    expect(created.user.mustChangePassword).toBe(true);
  });

  it('does not echo a password the caller supplied', async () => {
    const { service } = build();

    const result = await service.create(actor, {
      ...baseDto,
      adminPassword: 'chosen-password',
    });

    expect(result.admin.generatedPassword).toBeUndefined();
  });

  it('refuses an admin email that already exists anywhere', async () => {
    // Email is globally unique across tenants, so this has to be checked
    // before the transaction or it fails on a raw constraint instead.
    const { service } = build({ existingUser: { id: 'someone' } });

    await expect(service.create(actor, { ...baseDto })).rejects.toThrow(
      ConflictException,
    );
  });

  it("says when the admin email belongs to a deleted company's user (SA-3)", async () => {
    const { service } = build({
      existingUser: { id: 'u9', companyId: 'gone' },
    });
    const prisma = (
      service as unknown as { prisma: { company: { findFirst: jest.Mock } } }
    ).prisma;
    prisma.company.findFirst.mockResolvedValueOnce({ name: 'Ош Курулуш' });

    await expect(service.create(actor, { ...baseDto })).rejects.toMatchObject({
      response: expect.objectContaining({
        code: 'EMAIL_IN_DELETED_COMPANY',
        companyName: 'Ош Курулуш',
      }),
    });
  });

  it('refuses a duplicate company name', async () => {
    const { service } = build({ existingCompany: { id: 'company-9' } });

    await expect(service.create(actor, { ...baseDto })).rejects.toThrow(
      ConflictException,
    );
  });
});

describe('CompaniesService suspension', () => {
  const build = (company: unknown) => {
    const update = jest
      .fn()
      .mockImplementation(({ data }) => Promise.resolve(data));
    const prisma = {
      company: { findFirst: jest.fn().mockResolvedValue(company), update },
      project: { count: jest.fn().mockResolvedValue(0) },
      unit: { count: jest.fn().mockResolvedValue(0) },
      client: { count: jest.fn().mockResolvedValue(0) },
      lead: { count: jest.fn().mockResolvedValue(0) },
      deal: { count: jest.fn().mockResolvedValue(0) },
    } as unknown as PrismaService;

    return {
      service: new CompaniesService(
        prisma,
        auditLog,
        impersonation,
        settingOptions,
        rbacService,
        moduleRef,
        planLimits,
      ),
      update,
    };
  };

  const active = { id: 'c1', name: 'X', suspendedAt: null, users: [] };
  const suspended = { ...active, suspendedAt: new Date('2026-01-01') };

  it('suspending sets a timestamp and touches nothing else', async () => {
    // Specifically: it does not modify user rows. The company check in
    // SessionValidationService is what stops those users, which is what
    // makes suspension reversible without guessing prior account state.
    const { service, update } = build(active);

    await service.suspend(actor, 'c1');

    expect(update).toHaveBeenCalledTimes(1);
    expect(update.mock.calls[0][0].data).toEqual({
      suspendedAt: expect.any(Date),
    });
  });

  it('SA-12: keeps the reason for a suspension in the audit log', async () => {
    const { service } = build(active);
    const record = auditLog.record as jest.Mock;
    record.mockClear();

    await service.suspend(actor, 'c1', '  Unpaid invoice for October ');
    await service.suspend(actor, 'c1', '   ');

    expect(record.mock.calls[0][0]).toMatchObject({
      action: 'TENANT_SUSPENDED',
      metadata: { reason: 'Unpaid invoice for October' },
    });
    expect(record.mock.calls[1][0].metadata).toBeUndefined();
  });

  it('refuses to suspend an already-suspended company', async () => {
    const { service, update } = build(suspended);

    await expect(service.suspend(actor, 'c1')).rejects.toThrow(
      ConflictException,
    );
    expect(update).not.toHaveBeenCalled();
  });

  it('resuming clears the timestamp', async () => {
    const { service, update } = build(suspended);

    await service.resume(actor, 'c1');

    expect(update.mock.calls[0][0].data).toEqual({ suspendedAt: null });
  });

  it('refuses to resume a company that is not suspended', async () => {
    const { service } = build(active);

    await expect(service.resume(actor, 'c1')).rejects.toThrow(
      ConflictException,
    );
  });

  it("deleting sets deletedAt and leaves the tenant's data intact", async () => {
    // A developer's deals and payment history are exactly what they would
    // need if they came back or disputed something — one click should not
    // be able to destroy them.
    const { service, update } = build(suspended);

    await service.remove(actor, 'c1');

    expect(update.mock.calls[0][0].data).toEqual({
      deletedAt: expect.any(Date),
    });
  });

  describe('SA-3: deleting is guarded and can be undone', () => {
    it('refuses to delete a company that is still active', async () => {
      const { service, update } = build(active);

      await expect(service.remove(actor, 'c1')).rejects.toThrow(
        'Suspend the company before deleting it.',
      );
      expect(update).not.toHaveBeenCalled();
    });

    it('records what was hidden in the audit log', async () => {
      const { service } = build(suspended);
      (auditLog.record as jest.Mock).mockClear();

      await service.remove(actor, 'c1');

      expect(auditLog.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'TENANT_DELETED',
          metadata: expect.objectContaining({ name: 'X', deals: 0, users: 0 }),
        }),
      );
    });

    const restoreBuild = (deleted: unknown, nameTaken: unknown = null) => {
      const update = jest
        .fn()
        .mockImplementation(({ data }) =>
          Promise.resolve({ id: 'c1', ...data }),
        );
      const findFirst = jest
        .fn()
        .mockResolvedValueOnce(deleted)
        .mockResolvedValueOnce(nameTaken);
      const prisma = {
        company: { findFirst, update },
      } as unknown as PrismaService;
      return {
        service: new CompaniesService(
          prisma,
          auditLog,
          impersonation,
          settingOptions,
          rbacService,
          moduleRef,
          planLimits,
        ),
        update,
      };
    };

    it('restores a deleted company, still suspended', async () => {
      const { service, update } = restoreBuild({ id: 'c1', name: 'X' });

      await service.restore(actor, 'c1');

      expect(update.mock.calls[0][0].data).toEqual({
        deletedAt: null,
        suspendedAt: expect.any(Date),
      });
      expect(auditLog.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'TENANT_RESTORED', targetId: 'c1' }),
      );
    });

    it('refuses to restore when another company now has its name', async () => {
      const { service, update } = restoreBuild(
        { id: 'c1', name: 'X' },
        { id: 'c2' },
      );

      await expect(service.restore(actor, 'c1')).rejects.toThrow(
        ConflictException,
      );
      expect(update).not.toHaveBeenCalled();
    });

    it("refuses to 'restore' a company that isn't deleted", async () => {
      const { service } = restoreBuild(null);

      await expect(service.restore(actor, 'c1')).rejects.toThrow(
        NotFoundException,
      );
    });
  });
});

describe('CompaniesService self-service (CA-A1)', () => {
  const companyAdmin: AuthUser = {
    id: 'admin-1',
    email: 'admin@bishkekdev.kg',
    name: 'Aibek',
    roleId: 'role-company-admin',
    roleName: 'Company Admin',
    companyId: 'company-1',
    company: {
      id: 'company-1',
      name: 'Bishkek Dev',
      currency: 'KGS',
      locale: 'ru-RU',
      timezone: 'Asia/Bishkek',
    },
    branchId: null,
    branch: null,
  };

  const build = (
    company: unknown = { id: 'company-1', name: 'Bishkek Dev', users: [] },
  ) => {
    const update = jest
      .fn()
      .mockImplementation(({ data }) =>
        Promise.resolve({ ...(company as object), ...data }),
      );
    const findFirst = jest.fn().mockResolvedValue(company);
    const prisma = {
      company: {
        findFirst,
        update,
        findUniqueOrThrow: jest.fn().mockResolvedValue(company),
      },
      project: { count: jest.fn().mockResolvedValue(0) },
      unit: { count: jest.fn().mockResolvedValue(0) },
      client: { count: jest.fn().mockResolvedValue(0) },
      lead: { count: jest.fn().mockResolvedValue(0) },
      deal: { count: jest.fn().mockResolvedValue(0) },
    } as unknown as PrismaService;

    return {
      service: new CompaniesService(
        prisma,
        auditLog,
        impersonation,
        settingOptions,
        rbacService,
        moduleRef,
        planLimits,
      ),
      update,
      findFirst,
    };
  };

  it("reads only the caller's own company, never one supplied by the client", async () => {
    const { service, findFirst } = build();

    await service.findOwn(companyAdmin);

    expect(findFirst.mock.calls[0][0].where).toMatchObject({ id: 'company-1' });
  });

  it('refuses to read or edit for an actor with no company', async () => {
    const { service } = build();
    const noCompany: AuthUser = {
      ...companyAdmin,
      companyId: null,
      company: null,
    };

    await expect(service.findOwn(noCompany)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(
      service.updateOwn(noCompany, { currency: 'USD' }),
    ).rejects.toThrow(ForbiddenException);
  });

  it("updates currency/locale/timezone/name scoped to the actor's own companyId", async () => {
    const { service, update } = build();

    await service.updateOwn(companyAdmin, {
      currency: 'USD',
      locale: 'en-US',
      timezone: 'UTC',
    });

    expect(update.mock.calls[0][0]).toMatchObject({
      where: { id: 'company-1' },
      data: { currency: 'USD', locale: 'en-US', timezone: 'UTC' },
    });
  });

  it('saves the legal details contracts print, trimmed, with a cleared field stored as null (CA-4)', async () => {
    const { service, update } = build();

    await service.updateOwn(companyAdmin, {
      legalName: '  ОсОО «Бишкек Девелопмент» ',
      taxId: '01234567890123',
      address: 'Бишкек, Чуй 123',
      signatoryName: 'Асанов Нурлан',
      signatoryTitle: '  ',
      phone: '',
    });

    expect(update.mock.calls[0][0].data).toMatchObject({
      legalName: 'ОсОО «Бишкек Девелопмент»',
      taxId: '01234567890123',
      address: 'Бишкек, Чуй 123',
      signatoryName: 'Асанов Нурлан',
      signatoryTitle: null,
      phone: null,
    });
  });

  it('404s rather than leaking existence of a company that is gone', async () => {
    const { service } = build(null);

    await expect(service.findOwn(companyAdmin)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('refuses to change currency once the company has real deals', async () => {
    const { service } = build({
      id: 'company-1',
      name: 'Bishkek Dev',
      currency: 'KGS',
      users: [],
    });
    const prisma = (service as unknown as { prisma: PrismaService }).prisma;
    (prisma.deal.count as jest.Mock).mockResolvedValue(3);

    await expect(
      service.updateOwn(companyAdmin, { currency: 'USD' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('allows a currency change while the company has no deals yet', async () => {
    const { service, update } = build({
      id: 'company-1',
      name: 'Bishkek Dev',
      currency: 'KGS',
      users: [],
    });

    await service.updateOwn(companyAdmin, { currency: 'USD' });

    expect(update).toHaveBeenCalled();
  });

  it('allows saving the same currency the company already has', async () => {
    const { service, update } = build({
      id: 'company-1',
      name: 'Bishkek Dev',
      currency: 'KGS',
      users: [],
    });
    const prisma = (service as unknown as { prisma: PrismaService }).prisma;
    (prisma.deal.count as jest.Mock).mockResolvedValue(3);

    await service.updateOwn(companyAdmin, { currency: 'KGS' });

    expect(update).toHaveBeenCalled();
  });

  describe('reservation policy', () => {
    const withPolicy = {
      id: 'company-1',
      name: 'Bishkek Dev',
      users: [],
      reservationDefaultDays: 7,
      reservationMaxDays: 14,
    };

    it('saves a default term within the maximum', async () => {
      const { service, update } = build(withPolicy);

      await service.updateOwn(companyAdmin, {
        reservationDefaultDays: 10,
        reservationMaxExtensions: 3,
      });

      expect(update.mock.calls[0][0].data).toMatchObject({
        reservationDefaultDays: 10,
        reservationMaxExtensions: 3,
      });
    });

    it('refuses a default term longer than the stored maximum', async () => {
      const { service, update } = build(withPolicy);

      await expect(
        service.updateOwn(companyAdmin, { reservationDefaultDays: 20 }),
      ).rejects.toThrow(BadRequestException);
      expect(update).not.toHaveBeenCalled();
    });

    it('refuses lowering the maximum below the stored default', async () => {
      const { service, update } = build(withPolicy);

      await expect(
        service.updateOwn(companyAdmin, { reservationMaxDays: 5 }),
      ).rejects.toThrow(BadRequestException);
      expect(update).not.toHaveBeenCalled();
    });

    it('checks both values together when both change', async () => {
      const { service, update } = build(withPolicy);

      await service.updateOwn(companyAdmin, {
        reservationDefaultDays: 20,
        reservationMaxDays: 30,
      });

      expect(update).toHaveBeenCalled();
    });
  });

  it('audits its own settings change, company-scoped, distinct from the platform-wide TENANT_* actions', async () => {
    const { service } = build({
      id: 'company-1',
      name: 'Bishkek Dev',
      currency: 'KGS',
      users: [],
    });

    await service.updateOwn(companyAdmin, { currency: 'USD' });

    expect(auditLog.record).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: companyAdmin.id,
        action: 'COMPANY_SETTINGS_UPDATED',
        targetType: 'Company',
        targetId: 'company-1',
        companyId: 'company-1',
      }),
    );
  });
});

describe('CompaniesService.setupProgress (SA-8)', () => {
  const admin = { id: 'admin-1', companyId: 'company-1' } as AuthUser;
  const legal = {
    legalName: 'ОсОО Бишкек Дев',
    taxId: '01234567890123',
    address: 'Бишкек',
    signatoryName: 'Айбек',
  };

  const build = (
    counts: { branches: number; projects: number; users: number },
    company: object = {},
  ) => {
    const prisma = {
      company: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'company-1',
          name: 'Bishkek Dev',
          ...company,
        }),
      },
      branch: { count: jest.fn().mockResolvedValue(counts.branches) },
      project: { count: jest.fn().mockResolvedValue(counts.projects) },
      user: { count: jest.fn().mockResolvedValue(counts.users) },
    } as unknown as PrismaService;
    return {
      service: new CompaniesService(
        prisma,
        auditLog,
        impersonation,
        settingOptions,
        rbacService,
        moduleRef,
        planLimits,
      ),
      prisma,
    };
  };

  it('a brand-new company has only its branch done', async () => {
    const { service } = build({ branches: 1, projects: 0, users: 1 });

    await expect(service.setupProgress(admin)).resolves.toEqual({
      branch: true,
      legalDetails: false,
      project: false,
      team: false,
    });
  });

  it('everything is done once the company has legal details, a project and a second user', async () => {
    const { service } = build({ branches: 2, projects: 1, users: 5 }, legal);

    await expect(service.setupProgress(admin)).resolves.toEqual({
      branch: true,
      legalDetails: true,
      project: true,
      team: true,
    });
  });

  it("counts only the caller's company, and only live branches and projects", async () => {
    const { service, prisma } = build({ branches: 0, projects: 0, users: 1 });

    await service.setupProgress(admin);

    expect(prisma.branch.count).toHaveBeenCalledWith({
      where: { companyId: 'company-1', deactivatedAt: null },
    });
    expect(prisma.project.count).toHaveBeenCalledWith({
      where: { companyId: 'company-1', deletedAt: null },
    });
    expect(prisma.user.count).toHaveBeenCalledWith({
      where: { companyId: 'company-1', isActive: true },
    });
  });
});

describe('CompaniesService.getDashboardStats', () => {
  it('derives active count from total minus suspended, and excludes SUPER_ADMIN from the user total', async () => {
    const prisma = {
      company: {
        count: jest
          .fn()
          .mockResolvedValueOnce(10) // total, deletedAt: null
          .mockResolvedValueOnce(3), // suspended
      },
      user: { count: jest.fn().mockResolvedValue(42) },
    } as unknown as PrismaService;
    const impersonationWithActive = {
      findActive: jest.fn().mockResolvedValue([{ id: 'session-1' }]),
    } as unknown as ImpersonationService;

    const service = new CompaniesService(
      prisma,
      auditLog,
      impersonationWithActive,
      settingOptions,
      rbacService,
      moduleRef,
      planLimits,
    );

    const stats = await service.getDashboardStats();

    expect(stats).toEqual({
      companies: { total: 10, active: 7, suspended: 3 },
      totalUsers: 42,
      activeImpersonations: [{ id: 'session-1' }],
    });
    expect((prisma.user.count as jest.Mock).mock.calls[0][0]).toEqual({
      where: { deletedAt: null, companyId: { not: null } },
    });
  });
});

describe("CompaniesService: deactivating a company's user from the platform (SA-7)", () => {
  const target = {
    id: 'u1',
    email: 'head@x.kg',
    fullName: 'Head',
    roleId: 'role-company-admin',
    branchId: 'b1',
    isActive: true,
  };

  const build = (
    opts: { users?: Record<string, unknown>; otherAdmins?: number } = {},
  ) => {
    const users: Record<string, unknown> = {
      u1: target,
      u2: { ...target, id: 'u2', roleId: 'role-manager' },
      ...opts.users,
    };
    const prisma = {
      user: {
        findFirst: jest
          .fn()
          .mockImplementation(({ where }) =>
            Promise.resolve(users[where.id] ?? null),
          ),
        update: jest.fn().mockResolvedValue({}),
        count: jest.fn().mockResolvedValue(opts.otherAdmins ?? 1),
      },
    } as unknown as PrismaService;
    handover.handOver.mockClear();
    return {
      service: new CompaniesService(
        prisma,
        auditLog,
        impersonation,
        settingOptions,
        rbacService,
        moduleRef,
        planLimits,
      ),
      prisma,
    };
  };

  it("reactivates a user only within the plan's limit", async () => {
    const { service, prisma } = build({
      users: { u3: { id: 'u3', email: 'u3@co.kg', isActive: false } },
    });

    (planLimits.assertCanAddUser as jest.Mock).mockRejectedValueOnce(
      new ForbiddenException(),
    );
    await expect(service.reactivateUser(actor, 'c1', 'u3')).rejects.toThrow(
      ForbiddenException,
    );
    expect(prisma.user.update).not.toHaveBeenCalled();

    await service.reactivateUser(actor, 'c1', 'u3');
    expect(planLimits.assertCanAddUser).toHaveBeenLastCalledWith('c1', {
      byOperator: true,
    });
    expect(prisma.user.update).toHaveBeenCalled();
  });

  it('hands their open work to the replacement before deactivating, acting inside the company', async () => {
    const { service, prisma } = build();

    const result = await service.deactivateUser(actor, 'c1', 'u1', {
      reassignToId: 'u2',
    });

    expect(handover.handOver).toHaveBeenCalledWith(
      expect.objectContaining({
        id: actor.id,
        companyId: 'c1',
        isBranchScoped: false,
      }),
      'u1',
      'u2',
    );
    expect(
      (prisma.user.update as jest.Mock).mock.calls[0][0].data,
    ).toMatchObject({ isActive: false });
    expect(result).toEqual({
      success: true,
      handedOver: { leads: 3, deals: 2, tasks: 5 },
    });
  });

  it('deactivates without a handover when no replacement is given', async () => {
    const { service } = build();

    await service.deactivateUser(actor, 'c1', 'u1');

    expect(handover.handOver).not.toHaveBeenCalled();
  });

  it('asks for confirmation before deactivating the last active user who can manage users', async () => {
    const { service, prisma } = build({ otherAdmins: 0 });

    await expect(
      service.deactivateUser(actor, 'c1', 'u1'),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'LAST_ACTIVE_ADMIN' }),
    });
    expect(prisma.user.update).not.toHaveBeenCalled();

    await service.deactivateUser(actor, 'c1', 'u1', { confirmLastAdmin: true });
    expect(prisma.user.update).toHaveBeenCalled();
  });

  it('refuses to hand the work to the same person or an inactive one', async () => {
    const { service } = build({
      users: { u3: { ...target, id: 'u3', isActive: false } },
    });

    await expect(
      service.deactivateUser(actor, 'c1', 'u1', { reassignToId: 'u1' }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.deactivateUser(actor, 'c1', 'u1', { reassignToId: 'u3' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('previews the open work and whether they are the last admin', async () => {
    const { service } = build({ otherAdmins: 0 });

    await expect(
      service.deactivationPreview(actor, 'c1', 'u1'),
    ).resolves.toEqual({
      user: { id: 'u1', fullName: 'Head', branchId: 'b1' },
      leads: 3,
      deals: 2,
      tasks: 5,
      isLastAdmin: true,
    });
  });
});
