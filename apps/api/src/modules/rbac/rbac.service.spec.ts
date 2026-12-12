import { Prisma } from '@/generated/prisma/client';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { AuthUser } from '@/common/types/auth-user.type';
import { RbacService } from './rbac.service';

/**
 * RbacService is the entire access-control layer's source of truth: every
 * @RequirePermissions() guard check ultimately depends on
 * getEffectivePermissions returning the right set, and every role mutation
 * has to respect two boundaries — a global (companyId null) role can only
 * be managed by a platform administrator, and a COMPANY_ADMIN can never
 * reach into another tenant's roles or users.
 */
describe('RbacService', () => {
  const companyAdmin: AuthUser = {
    id: 'admin-1',
    email: 'admin@crm.dev',
    name: 'Admin',
    roleId: 'role-company-admin',
    roleName: 'Company Admin',
    companyId: 'company-1',
    company: null,
    branchId: null,
    branch: null,
  };

  const superAdmin: AuthUser = {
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

  function build() {
    const prisma = {
      permission: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      role: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest
          .fn()
          .mockImplementation(({ data }: any) =>
            Promise.resolve({ id: 'role-new', ...data }),
          ),
        update: jest
          .fn()
          .mockImplementation(({ data }: any) =>
            Promise.resolve({ id: 'role-1', ...data }),
          ),
        delete: jest.fn(),
      },
      rolePermission: {
        deleteMany: jest.fn(),
        createMany: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
      },
      activity: { create: jest.fn().mockResolvedValue({ id: 'activity-1' }) },
      companyRoleDiscountLimit: {
        upsert: jest.fn().mockResolvedValue({}),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      user: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn(),
        count: jest.fn().mockResolvedValue(0),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      $transaction: jest.fn(),
    };

    // Both forms: an array of operations, or a callback given the client.
    prisma.$transaction.mockImplementation((ops: any) =>
      typeof ops === 'function' ? ops(prisma) : Promise.all(ops),
    );

    const auditLog = { record: jest.fn().mockResolvedValue(undefined) };
    const service = new RbacService(prisma as any, auditLog as any);
    return { service, prisma, auditLog };
  }

  describe('getEffectivePermissions', () => {
    it("returns the user's Role's permission set", async () => {
      const { service, prisma } = build();
      prisma.user.findUnique.mockResolvedValue({
        role: {
          permissions: [
            { permission: { key: 'leads.view' } },
            { permission: { key: 'leads.create' } },
          ],
        },
      });

      const permissions = await service.getEffectivePermissions('user-1');

      expect(permissions.sort()).toEqual(['leads.create', 'leads.view']);
    });

    it('returns an empty array when the user no longer exists', async () => {
      const { service, prisma } = build();
      prisma.user.findUnique.mockResolvedValue(null);
      await expect(service.getEffectivePermissions('user-1')).resolves.toEqual(
        [],
      );
    });
  });

  describe('createRole', () => {
    it('rejects an unknown permission key', async () => {
      const { service } = build();
      await expect(
        service.createRole(companyAdmin, {
          name: 'Auditor',
          permissionKeys: ['not.a.real.permission'],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it("scopes a COMPANY_ADMIN's new role to their own company", async () => {
      const { service, prisma } = build();
      await service.createRole(companyAdmin, {
        name: 'Auditor',
        permissionKeys: [],
      });

      expect(prisma.role.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            companyId: 'company-1',
            isSystem: false,
          }),
        }),
      );
    });

    it("creates a SUPER_ADMIN's new role as a global custom role (companyId null)", async () => {
      const { service, prisma } = build();
      await service.createRole(superAdmin, {
        name: 'Auditor',
        permissionKeys: [],
      });

      expect(prisma.role.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ companyId: null }),
        }),
      );
    });
  });

  describe('copying roles (CA-2) and branch scope (CA-3)', () => {
    const salesManager = {
      id: 'role-sales-manager',
      name: 'Sales Manager',
      description: 'Works own leads and deals',
      isSystem: true,
      isBranchScoped: true,
      discountLimit: { toString: () => '5', valueOf: () => 5 },
      isPlatformRole: false,
      companyId: null,
    };

    it('copies a built-in role into the company with its permissions, limit and branch scope, platform-only grants dropped', async () => {
      const { service, prisma } = build();
      prisma.role.findUnique.mockResolvedValue({
        ...salesManager,
        discountLimit: 5,
      });
      prisma.rolePermission.findMany.mockResolvedValue([
        { permission: { key: 'leads.view' } },
        { permission: { key: 'deals.create' } },
        { permission: { key: 'companies.manage' } },
      ]);
      prisma.permission.findMany.mockResolvedValue([
        { id: 'p1' },
        { id: 'p2' },
      ]);

      await service.copyRole(companyAdmin, 'role-sales-manager', {});

      expect(prisma.role.create.mock.calls[0][0].data).toEqual(
        expect.objectContaining({
          name: 'Sales Manager (copy)',
          description: 'Works own leads and deals',
          isSystem: false,
          isBranchScoped: true,
          discountLimit: 5,
          companyId: 'company-1',
        }),
      );
      expect(prisma.permission.findMany.mock.calls[0][0].where).toEqual({
        key: { in: ['leads.view', 'deals.create'] },
      });
      expect(prisma.activity.create.mock.calls[0][0].data.metadata).toEqual(
        expect.objectContaining({
          copiedFrom: { roleId: 'role-sales-manager', name: 'Sales Manager' },
        }),
      );
    });

    it('picks the next free copy name, or the one given', async () => {
      const { service, prisma } = build();
      prisma.role.findUnique.mockResolvedValue({
        ...salesManager,
        discountLimit: null,
      });
      prisma.role.findMany.mockResolvedValue([
        { name: 'Sales Manager (copy)' },
        { name: 'Sales Manager (copy 2)' },
      ]);

      await service.copyRole(companyAdmin, 'role-sales-manager', {});
      expect(prisma.role.create.mock.calls[0][0].data.name).toBe(
        'Sales Manager (copy 3)',
      );

      await service.copyRole(companyAdmin, 'role-sales-manager', {
        name: '  Senior manager ',
      });
      expect(prisma.role.create.mock.calls[1][0].data.name).toBe(
        'Senior manager',
      );
    });

    it("won't copy the platform operator's role", async () => {
      const { service, prisma } = build();
      prisma.role.findUnique.mockResolvedValue({
        ...salesManager,
        isPlatformRole: true,
      });
      await expect(
        service.copyRole(
          { ...companyAdmin, isSuperAdmin: true },
          'role-super-admin',
          {},
        ),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.role.create).not.toHaveBeenCalled();
    });

    it('refuses a name another role in the company already has', async () => {
      const { service, prisma } = build();
      prisma.role.findFirst.mockResolvedValue({ id: 'role-other' });
      await expect(
        service.createRole(companyAdmin, {
          name: 'Night shift',
          permissionKeys: [],
        }),
      ).rejects.toThrow(ConflictException);
      expect(prisma.role.create).not.toHaveBeenCalled();
    });

    it('creates a branch-limited role when asked', async () => {
      const { service, prisma } = build();
      await service.createRole(companyAdmin, {
        name: 'Junior manager',
        permissionKeys: [],
        isBranchScoped: true,
      });
      expect(prisma.role.create.mock.calls[0][0].data.isBranchScoped).toBe(
        true,
      );
    });

    it('changes the branch scope only while nobody holds the role', async () => {
      const { service, prisma } = build();
      prisma.role.findUnique.mockResolvedValue({
        id: 'role-custom',
        name: 'Night shift',
        isSystem: false,
        isBranchScoped: false,
        companyId: 'company-1',
        discountLimit: null,
      });

      prisma.user.count.mockResolvedValue(2);
      await expect(
        service.updateRole(companyAdmin, 'role-custom', {
          isBranchScoped: true,
        }),
      ).rejects.toThrow(ConflictException);
      expect(prisma.role.update).not.toHaveBeenCalled();

      prisma.user.count.mockResolvedValue(0);
      await service.updateRole(companyAdmin, 'role-custom', {
        isBranchScoped: true,
      });
      expect(prisma.role.update.mock.calls[0][0].data).toEqual({
        isBranchScoped: true,
      });
      expect(prisma.user.count.mock.calls[0][0]).toEqual({
        where: { roleId: 'role-custom', deletedAt: null },
      });
    });

    it("doesn't count holders when the scope stays the same", async () => {
      const { service, prisma } = build();
      prisma.role.findUnique.mockResolvedValue({
        id: 'role-custom',
        name: 'Night shift',
        isSystem: false,
        isBranchScoped: true,
        companyId: 'company-1',
        discountLimit: null,
      });
      prisma.user.count.mockResolvedValue(3);

      await service.updateRole(companyAdmin, 'role-custom', {
        isBranchScoped: true,
        discountLimit: 4,
      });
      expect(prisma.user.count).not.toHaveBeenCalled();
      expect(prisma.role.update.mock.calls[0][0].data).toEqual({
        discountLimit: 4,
      });
    });
  });

  describe('company activity log (CA-12)', () => {
    const companyRole = {
      id: 'role-custom',
      name: 'Night shift',
      isSystem: false,
      companyId: 'company-1',
      discountLimit: null,
    };

    it('logs a new company role', async () => {
      const { service, prisma } = build();
      await service.createRole(companyAdmin, {
        name: 'Night shift',
        permissionKeys: ['leads.view'],
      });

      expect(prisma.activity.create.mock.calls[0][0].data).toEqual(
        expect.objectContaining({
          companyId: 'company-1',
          userId: 'admin-1',
          type: 'ROLE_CREATED',
          templateKey: 'roleCreated',
          templateParams: { role: 'Night shift' },
          metadata: { roleId: 'role-new', permissionKeys: ['leads.view'] },
        }),
      );
    });

    it('logs which permissions were added and removed, and nothing when none changed', async () => {
      const { service, prisma } = build();
      prisma.role.findUnique.mockResolvedValue(companyRole);
      prisma.rolePermission.findMany.mockResolvedValue([
        { permission: { key: 'leads.view' } },
        { permission: { key: 'leads.delete' } },
      ]);

      await service.setRolePermissions(companyAdmin, 'role-custom', [
        'leads.view',
        'leads.create',
        'deals.view',
      ]);

      expect(prisma.activity.create.mock.calls[0][0].data).toEqual(
        expect.objectContaining({
          type: 'ROLE_PERMISSIONS_CHANGED',
          templateKey: 'rolePermissionsChanged',
          templateParams: { role: 'Night shift', added: 2, removed: 1 },
          metadata: {
            roleId: 'role-custom',
            added: ['deals.view', 'leads.create'],
            removed: ['leads.delete'],
          },
        }),
      );

      prisma.activity.create.mockClear();
      prisma.rolePermission.findMany.mockResolvedValue([
        { permission: { key: 'leads.view' } },
      ]);
      await service.setRolePermissions(companyAdmin, 'role-custom', [
        'leads.view',
      ]);
      expect(prisma.activity.create).not.toHaveBeenCalled();
    });

    it('logs renaming, a new discount limit, and deleting', async () => {
      const { service, prisma } = build();
      prisma.role.findUnique.mockResolvedValue(companyRole);

      await service.updateRole(companyAdmin, 'role-custom', {
        name: 'Evening shift',
        discountLimit: 7,
      });
      expect(prisma.activity.create.mock.calls[0][0].data).toEqual(
        expect.objectContaining({
          type: 'ROLE_UPDATED',
          metadata: {
            roleId: 'role-custom',
            changes: {
              name: { from: 'Night shift', to: 'Evening shift' },
              discountLimit: { from: null, to: 7 },
            },
          },
        }),
      );

      await service.deleteRole(companyAdmin, 'role-custom');
      expect(prisma.activity.create.mock.calls[1][0].data).toEqual(
        expect.objectContaining({
          type: 'ROLE_DELETED',
          templateParams: { role: 'Night shift' },
        }),
      );
    });

    it("leaves global roles out of any company's log", async () => {
      const { service, prisma } = build();
      prisma.role.findUnique.mockResolvedValue({
        id: 'role-sales-head',
        name: 'Sales Head',
        isSystem: true,
        companyId: null,
      });

      await service.setRolePermissions(superAdmin, 'role-sales-head', [
        'leads.view',
      ]);
      expect(prisma.activity.create).not.toHaveBeenCalled();
    });
  });

  describe('platform-only permissions (CA-1)', () => {
    const platformKeys = [
      'companies.manage',
      'audit_log.view',
      'setting_options.manage',
      'plans.manage',
    ];

    it.each(platformKeys)("refuses %s on a company's new role", async (key) => {
      const { service, prisma } = build();
      await expect(
        service.createRole(companyAdmin, {
          name: 'Probe',
          permissionKeys: ['dashboard.view', key],
        }),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.role.create).not.toHaveBeenCalled();
    });

    it("refuses them when setting a company role's permissions", async () => {
      const { service, prisma } = build();
      prisma.role.findFirst.mockResolvedValue({
        id: 'role-1',
        companyId: 'company-1',
        isPlatformRole: false,
      });
      prisma.role.findUnique.mockResolvedValue({
        id: 'role-1',
        companyId: 'company-1',
        isPlatformRole: false,
      });

      await expect(
        service.setRolePermissions(companyAdmin, 'role-1', [
          'leads.view',
          'companies.manage',
        ]),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.rolePermission.deleteMany).not.toHaveBeenCalled();
    });

    it('refuses them on a global role too, even for the platform operator', async () => {
      const { service, prisma } = build();
      await expect(
        service.createRole(superAdmin, {
          name: 'Ops helper',
          permissionKeys: ['audit_log.view'],
        }),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.role.create).not.toHaveBeenCalled();
    });

    it("drops them from a user's permissions even when a role row still has one", async () => {
      const { service, prisma } = build();
      prisma.user.findUnique.mockResolvedValue({
        role: {
          permissions: platformKeys
            .concat('leads.view')
            .map((key) => ({ permission: { key } })),
        },
      });
      await expect(service.getEffectivePermissions('user-1')).resolves.toEqual([
        'leads.view',
      ]);
    });

    it('leaves them out of the permission picker', async () => {
      const { service, prisma } = build();
      await service.listPermissions();
      expect(
        [...prisma.permission.findMany.mock.calls[0][0].where.key.notIn].sort(),
      ).toEqual([...platformKeys].sort());
    });
  });

  describe('global role protection', () => {
    // isSystem is an informational "Built-in" label only — the actual
    // gate is companyId === null (a global role), which only a platform
    // administrator may manage. A COMPANY_ADMIN can't touch it whether
    // or not it happens to be one of the five seeded built-in roles.
    const globalRole = {
      id: 'role-global',
      name: 'Sales Head',
      isSystem: true,
      companyId: null,
    };

    it('refuses a COMPANY_ADMIN renaming a global role', async () => {
      const { service, prisma } = build();
      prisma.role.findUnique.mockResolvedValue(globalRole);

      await expect(
        service.updateRole(companyAdmin, 'role-global', { name: 'Renamed' }),
      ).rejects.toThrow(ForbiddenException);
    });

    it("refuses a COMPANY_ADMIN changing a global role's permissions", async () => {
      const { service, prisma } = build();
      prisma.role.findUnique.mockResolvedValue(globalRole);

      await expect(
        service.setRolePermissions(companyAdmin, 'role-global', ['leads.view']),
      ).rejects.toThrow(ForbiddenException);
    });

    it('refuses a COMPANY_ADMIN deleting a global role', async () => {
      const { service, prisma } = build();
      prisma.role.findUnique.mockResolvedValue(globalRole);

      await expect(
        service.deleteRole(companyAdmin, 'role-global'),
      ).rejects.toThrow(ForbiddenException);
    });

    it("SA-10: refuses any change to the platform administrator's role, which grants nothing by itself", async () => {
      const { service, prisma } = build();
      const platformRole = {
        ...globalRole,
        id: 'role-super',
        name: 'Super Admin',
        isPlatformRole: true,
      };
      prisma.role.findUnique.mockResolvedValue(platformRole);

      await expect(
        service.updateRole(superAdmin, 'role-super', { name: 'Renamed' }),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        service.setRolePermissions(superAdmin, 'role-super', ['leads.view']),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        service.deleteRole(superAdmin, 'role-super'),
      ).rejects.toThrow(ForbiddenException);
    });

    it('lets a SUPER_ADMIN rename a global (built-in) role', async () => {
      const { service, prisma } = build();
      prisma.role.findUnique.mockResolvedValue(globalRole);

      const updated = await service.updateRole(superAdmin, 'role-global', {
        name: 'Regional Lead',
      });

      expect(updated).toEqual(
        expect.objectContaining({ name: 'Regional Lead' }),
      );
    });

    it("lets a SUPER_ADMIN change a global (built-in) role's permissions", async () => {
      const { service, prisma } = build();
      prisma.role.findUnique.mockResolvedValue(globalRole);

      await service.setRolePermissions(superAdmin, 'role-global', [
        'leads.view',
      ]);

      expect(prisma.rolePermission.deleteMany).toHaveBeenCalledWith({
        where: { roleId: 'role-global' },
      });
    });

    it('lets a SUPER_ADMIN delete a global (built-in) role with no holders', async () => {
      const { service, prisma } = build();
      prisma.role.findUnique.mockResolvedValue(globalRole);
      prisma.user.count.mockResolvedValue(0);

      await service.deleteRole(superAdmin, 'role-global');

      expect(prisma.role.delete).toHaveBeenCalledWith({
        where: { id: 'role-global' },
      });
    });
  });

  describe('deleteRole', () => {
    it('refuses to delete a custom role that users still hold', async () => {
      const { service, prisma } = build();
      prisma.role.findUnique.mockResolvedValue({
        id: 'role-custom',
        name: 'Auditor',
        isSystem: false,
        companyId: 'company-1',
      });
      prisma.user.count.mockResolvedValue(3);

      await expect(
        service.deleteRole(companyAdmin, 'role-custom'),
      ).rejects.toThrow(ConflictException);
      expect(prisma.role.delete).not.toHaveBeenCalled();
    });

    it('deletes a custom role with no holders', async () => {
      const { service, prisma } = build();
      prisma.role.findUnique.mockResolvedValue({
        id: 'role-custom',
        name: 'Auditor',
        isSystem: false,
        companyId: 'company-1',
      });
      prisma.user.count.mockResolvedValue(0);

      await service.deleteRole(companyAdmin, 'role-custom');
      expect(prisma.role.delete).toHaveBeenCalledWith({
        where: { id: 'role-custom' },
      });
    });

    it("counts only users who aren't deleted, and moves deleted holders to the least-privileged built-in role (CA-9)", async () => {
      const { service, prisma } = build();
      prisma.role.findUnique.mockResolvedValue({
        id: 'role-custom',
        name: 'Auditor',
        isSystem: false,
        companyId: 'company-1',
      });
      prisma.user.count.mockResolvedValueOnce(0).mockResolvedValueOnce(1);
      prisma.role.findFirst.mockResolvedValue({ id: 'role-sales-manager' });

      await service.deleteRole(companyAdmin, 'role-custom');

      expect(prisma.user.count.mock.calls[0][0]).toEqual({
        where: { roleId: 'role-custom', deletedAt: null },
      });
      expect(
        prisma.role.findFirst.mock.calls[
          prisma.role.findFirst.mock.calls.length - 1
        ][0],
      ).toEqual(
        expect.objectContaining({
          where: { companyId: null, isSystem: true, isPlatformRole: false },
          orderBy: [{ permissions: { _count: 'asc' } }, { name: 'asc' }],
        }),
      );
      expect(prisma.user.updateMany).toHaveBeenCalledWith({
        where: { roleId: 'role-custom' },
        data: { roleId: 'role-sales-manager' },
      });
      expect(prisma.user.updateMany.mock.invocationCallOrder[0]).toBeLessThan(
        prisma.role.delete.mock.invocationCallOrder[0],
      );
    });

    it('touches no user when the role never had a deleted holder', async () => {
      const { service, prisma } = build();
      prisma.role.findUnique.mockResolvedValue({
        id: 'role-custom',
        name: 'Auditor',
        isSystem: false,
        companyId: 'company-1',
      });

      await service.deleteRole(companyAdmin, 'role-custom');
      expect(prisma.user.updateMany).not.toHaveBeenCalled();
      expect(prisma.role.delete).toHaveBeenCalled();
    });
  });

  describe('tenant isolation', () => {
    const otherCompanysRole = {
      id: 'role-other',
      name: 'Their Custom Role',
      isSystem: false,
      companyId: 'company-2',
    };

    it("hides another company's custom role behind NotFoundException", async () => {
      const { service, prisma } = build();
      prisma.role.findUnique.mockResolvedValue(otherCompanysRole);

      await expect(
        service.updateRole(companyAdmin, 'role-other', { name: 'Hijacked' }),
      ).rejects.toThrow(NotFoundException);
    });

    it("lets a SUPER_ADMIN reach any company's role", async () => {
      const { service, prisma } = build();
      prisma.role.findUnique.mockResolvedValue(otherCompanysRole);

      await expect(
        service.updateRole(superAdmin, 'role-other', { name: 'Still theirs' }),
      ).resolves.toBeDefined();
    });
  });

  describe("a company's own discount limits (E2E-24)", () => {
    const builtIn = {
      id: 'role-sales-manager',
      name: 'Sales Manager',
      companyId: null,
      isPlatformRole: false,
      discountLimit: new Prisma.Decimal(5),
    };

    it("stores the company's limit for a built-in role without touching the shared role", async () => {
      const { service, prisma } = build();
      prisma.role.findUnique.mockResolvedValue(builtIn);

      await service.setCompanyDiscountLimit(
        companyAdmin,
        'role-sales-manager',
        8,
      );

      expect(prisma.companyRoleDiscountLimit.upsert).toHaveBeenCalledWith({
        where: {
          companyId_roleId: {
            companyId: 'company-1',
            roleId: 'role-sales-manager',
          },
        },
        create: {
          companyId: 'company-1',
          roleId: 'role-sales-manager',
          discountLimit: 8,
        },
        update: { discountLimit: 8 },
      });
      expect(prisma.role.update).not.toHaveBeenCalled();
    });

    it('goes back to the built-in default on null', async () => {
      const { service, prisma } = build();
      prisma.role.findUnique.mockResolvedValue(builtIn);

      await service.setCompanyDiscountLimit(
        companyAdmin,
        'role-sales-manager',
        null,
      );

      expect(prisma.companyRoleDiscountLimit.deleteMany).toHaveBeenCalledWith({
        where: { companyId: 'company-1', roleId: 'role-sales-manager' },
      });
    });

    it("changes the company's own role in place", async () => {
      const { service, prisma } = build();
      prisma.role.findUnique.mockResolvedValue({
        ...builtIn,
        id: 'role-own',
        companyId: 'company-1',
      });

      await service.setCompanyDiscountLimit(companyAdmin, 'role-own', 7);

      expect(prisma.role.update).toHaveBeenCalledWith({
        where: { id: 'role-own' },
        data: { discountLimit: 7 },
      });
      expect(prisma.companyRoleDiscountLimit.upsert).not.toHaveBeenCalled();
    });

    it("approvers are matched against the company's limit", async () => {
      const { service, prisma } = build();
      prisma.role.findMany.mockResolvedValue([
        {
          id: 'role-sales-head',
          isBranchScoped: true,
          discountLimit: new Prisma.Decimal(15),
          companyDiscountLimits: [{ discountLimit: new Prisma.Decimal(10) }],
        },
      ]);

      const roles = await service.findApproverRoles(
        'company-1',
        'deals.approve_discount',
      );

      expect(Number(roles[0].discountLimit)).toBe(10);
    });
  });

  describe('listRoleMembers', () => {
    it("scopes a COMPANY_ADMIN's lookup to their own company's users", async () => {
      const { service, prisma } = build();
      prisma.role.findUnique.mockResolvedValue({
        id: 'role-1',
        companyId: 'company-1',
        isSystem: false,
      });
      prisma.user.findMany.mockResolvedValue([
        { id: 'u1', fullName: 'A', email: 'a@crm.dev' },
      ]);

      await service.listRoleMembers(companyAdmin, 'role-1');

      expect(prisma.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { roleId: 'role-1', companyId: 'company-1' },
        }),
      );
    });

    it('hides the platform role from a COMPANY_ADMIN behind NotFoundException', async () => {
      const { service, prisma } = build();
      prisma.role.findUnique.mockResolvedValue({
        id: 'role-super-admin',
        companyId: null,
        isSystem: true,
        isPlatformRole: true,
      });

      await expect(
        service.listRoleMembers(companyAdmin, 'role-super-admin'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('listRoles', () => {
    it("excludes the platform role from a COMPANY_ADMIN's list", async () => {
      const { service, prisma } = build();

      await service.listRoles(companyAdmin);

      expect(prisma.role.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ isPlatformRole: false }),
        }),
      );
    });

    it("does not filter by isPlatformRole for a SUPER_ADMIN's own list", async () => {
      const { service, prisma } = build();

      await service.listRoles(superAdmin);

      expect(prisma.role.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { companyId: null } }),
      );
    });
  });

  describe('audit logging', () => {
    it('records ROLE_CREATED with the actor and the new role', async () => {
      const { service, auditLog } = build();

      await service.createRole(companyAdmin, {
        name: 'Auditor',
        permissionKeys: [],
      });

      expect(auditLog.record).toHaveBeenCalledWith(
        expect.objectContaining({
          actorId: 'admin-1',
          action: 'ROLE_CREATED',
          targetType: 'Role',
          companyId: 'company-1',
        }),
      );
    });

    it('records ROLE_PERMISSIONS_UPDATED when permissions change', async () => {
      const { service, prisma, auditLog } = build();
      prisma.role.findUnique.mockResolvedValue({
        id: 'role-1',
        name: 'Auditor',
        companyId: 'company-1',
      });

      await service.setRolePermissions(companyAdmin, 'role-1', ['leads.view']);

      expect(auditLog.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'ROLE_PERMISSIONS_UPDATED',
          targetId: 'role-1',
        }),
      );
    });

    it('records ROLE_DELETED after the role is gone', async () => {
      const { service, prisma, auditLog } = build();
      prisma.role.findUnique.mockResolvedValue({
        id: 'role-custom',
        name: 'Auditor',
        isSystem: false,
        companyId: 'company-1',
      });
      prisma.user.count.mockResolvedValue(0);

      await service.deleteRole(companyAdmin, 'role-custom');

      expect(auditLog.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'ROLE_DELETED',
          targetId: 'role-custom',
        }),
      );
    });
  });

  describe('seedDefaultRolesIfMissing', () => {
    it("creates a built-in role that doesn't exist yet", async () => {
      const { service, prisma } = build();
      prisma.role.findFirst.mockResolvedValue(null);
      prisma.permission.findMany.mockResolvedValue([{ id: 'perm-1' }]);

      await service.seedDefaultRolesIfMissing();

      expect(prisma.role.create).toHaveBeenCalled();
    });

    it('never touches a built-in role that already exists — no reconciling drift back to defaults', async () => {
      const { service, prisma } = build();
      prisma.role.findFirst.mockResolvedValue({ id: 'role-existing' });

      await service.seedDefaultRolesIfMissing();

      expect(prisma.role.create).not.toHaveBeenCalled();
      expect(prisma.role.update).not.toHaveBeenCalled();
      expect(prisma.rolePermission.deleteMany).not.toHaveBeenCalled();
    });
  });
});
