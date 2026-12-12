import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { LeadLostReason, LeadStatus } from '@/generated/prisma/enums';
import { AuthUser } from '@/common/types/auth-user.type';
import { LeadsService } from './leads.service';
import { ClientsService } from '@/modules/clients/clients.service';

/**
 * LeadsService is the entry point for BR-B1 branch isolation, BR-D2's
 * duplicate-phone guard, and the lead-to-client conversion flow. These tests
 * cover: branch scoping on read/assign paths, the duplicate-phone rejection
 * (and the confirmDuplicate escape hatch), lead->client conversion both with
 * and without an existing client, and the SALES_HEAD reassignment rule that
 * requires the target to be an active SALES_MANAGER on the same branch.
 */
describe('LeadsService', () => {
  const branchUser: AuthUser = {
    id: 'user-1',
    email: 'manager@crm.dev',
    name: 'Manager',
    roleId: 'role-sales-manager',
    roleName: 'Sales Manager',
    isBranchScoped: true,
    companyId: 'company-1',
    company: null,
    branchId: 'branch-1',
    branch: null,
  };

  const adminUser: AuthUser = {
    ...branchUser,
    id: 'admin-1',
    roleId: 'role-company-admin',
    roleName: 'Company Admin',
    isBranchScoped: false,
    branchId: null,
    permissions: ['clients.transfer_branch', 'leads.assign'],
  };

  const salesHeadUser: AuthUser = {
    ...branchUser,
    id: 'head-1',
    roleId: 'role-sales-head',
    roleName: 'Sales Head',
    permissions: ['leads.assign'],
  };

  function build(
    opts: {
      lead?: unknown;
      duplicateLeads?: unknown[];
      duplicateClients?: unknown[];
      crossBranchClient?: unknown;
      manager?: unknown;
      client?: unknown;
      branch?: unknown;
      project?: unknown;
    } = {},
  ) {
    const prisma = {
      lead: {
        findMany: jest.fn().mockResolvedValue(opts.duplicateLeads ?? []),
        count: jest.fn().mockResolvedValue(0),
        findFirst: jest.fn().mockResolvedValue(opts.lead ?? null),
        create: jest
          .fn()
          .mockImplementation(({ data }) =>
            Promise.resolve({ id: 'lead-new', ...data }),
          ),
        update: jest
          .fn()
          .mockImplementation(({ data }) =>
            Promise.resolve({ id: 'lead-1', ...data }),
          ),
        delete: jest.fn().mockResolvedValue({ id: 'lead-1' }),
      },
      client: {
        findMany: jest.fn().mockResolvedValue(opts.duplicateClients ?? []),
        findFirst: jest.fn().mockImplementation(({ where }: any) => {
          if (opts.crossBranchClient !== undefined && !where.branchId) {
            return Promise.resolve(opts.crossBranchClient);
          }
          return Promise.resolve(opts.client ?? null);
        }),
      },
      user: {
        findFirst: jest.fn().mockResolvedValue(opts.manager ?? null),
      },
      branch: {
        findFirst: jest.fn().mockResolvedValue(opts.branch ?? null),
      },
      project: {
        findFirst: jest
          .fn()
          .mockResolvedValue(
            opts.project === undefined ? { id: 'project-1' } : opts.project,
          ),
      },
      activity: {
        create: jest.fn().mockResolvedValue({}),
        findMany: jest.fn().mockResolvedValue([]),
      },
      $transaction: jest.fn(),
    };
    prisma.$transaction.mockImplementation(
      (fn: (db: typeof prisma) => unknown) => fn(prisma),
    );

    const clientsService = {
      create: jest.fn().mockResolvedValue({ id: 'client-created' }),
    } as unknown as ClientsService;

    const rbacService = {
      findRoleIdsWithPermission: jest
        .fn()
        .mockResolvedValue(['role-sales-manager']),
    };
    const tasksService = {
      createAutomated: jest.fn().mockResolvedValue(null),
      completeAutomatedTasks: jest.fn().mockResolvedValue(0),
      handOverOpenTasks: jest.fn().mockResolvedValue([]),
    };
    const notifications = { create: jest.fn().mockResolvedValue({}) };
    const service = new LeadsService(
      prisma as any,
      clientsService,
      rbacService as any,
      tasksService as any,
      notifications as any,
    );
    return {
      service,
      prisma,
      clientsService,
      tasksService,
      notifications,
      rbacService,
    };
  }

  const createDto = (overrides: Record<string, unknown> = {}) =>
    ({
      fullName: 'John Lead',
      phone: '+996700000001',
      source: 'WEBSITE',
      status: LeadStatus.NEW,
      ...overrides,
    }) as any;

  describe('bulkReassign (SH-5)', () => {
    const leads = [
      { id: 'l1', fullName: 'A', managerId: 'm-old', branchId: 'branch-1' },
      { id: 'l2', fullName: 'B', managerId: 'm-new', branchId: 'branch-1' },
      { id: 'l3', fullName: 'C', managerId: 'm-old', branchId: 'branch-1' },
    ];

    it("moves only the leads the new manager doesn't already hold, with their tasks, and sends one notification", async () => {
      const { service, prisma, tasksService, notifications } = build({
        manager: { id: 'm-new' },
      });
      prisma.lead.findMany.mockResolvedValue(leads);
      tasksService.handOverOpenTasks
        .mockResolvedValueOnce([{ id: 't1' }])
        .mockResolvedValueOnce([]);

      const result = await service.bulkReassign(
        salesHeadUser,
        ['l1', 'l2', 'l3'],
        'm-new',
      );

      expect(prisma.lead.findMany.mock.calls[0][0].where).toEqual(
        expect.objectContaining({
          id: { in: ['l1', 'l2', 'l3'] },
          companyId: 'company-1',
          deletedAt: null,
          branchId: 'branch-1',
        }),
      );
      expect(
        prisma.lead.update.mock.calls.map(([a]: any) => a.where.id),
      ).toEqual(['l1', 'l3']);
      expect(prisma.activity.create).toHaveBeenCalledTimes(2);
      expect(result).toEqual({ leads: 2, tasks: 1 });
      expect(notifications.create).toHaveBeenCalledTimes(1);
      expect(notifications.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'm-new',
          templateKey: 'leadsReassigned',
          params: { leads: 2, byName: 'Manager', tasks: 1 },
        }),
      );
    });

    it('stays quiet when the caller sends its own notification', async () => {
      const { service, prisma, notifications } = build({
        manager: { id: 'm-new' },
      });
      prisma.lead.findMany.mockResolvedValue(leads);
      await service.bulkReassign(salesHeadUser, ['l1', 'l2', 'l3'], 'm-new', {
        notify: false,
      });
      expect(notifications.create).not.toHaveBeenCalled();
    });

    it("refuses when any lead is outside the caller's reach, and moves nothing", async () => {
      const { service, prisma } = build({ manager: { id: 'm-new' } });
      prisma.lead.findMany.mockResolvedValue(leads.slice(0, 2));
      await expect(
        service.bulkReassign(
          salesHeadUser,
          ['l1', 'l2', 'other-branch'],
          'm-new',
        ),
      ).rejects.toThrow(NotFoundException);
      expect(prisma.lead.update).not.toHaveBeenCalled();
    });

    it("refuses a target who can't hold leads on that branch", async () => {
      const { service, prisma } = build({ manager: null });
      prisma.lead.findMany.mockResolvedValue(leads.slice(0, 1));
      await expect(
        service.bulkReassign(salesHeadUser, ['l1'], 'finance-1'),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.lead.update).not.toHaveBeenCalled();
    });
  });

  describe('findAll', () => {
    it('rejects when the user has no company', async () => {
      const { service } = build();
      await expect(
        service.findAll({ ...branchUser, companyId: null }, {}),
      ).rejects.toThrow(ForbiddenException);
    });

    it('scopes branch-scoped roles to their own branch', async () => {
      const { service, prisma } = build();
      await service.findAll(branchUser, {});

      expect(prisma.lead.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            companyId: 'company-1',
            branchId: 'branch-1',
          }),
        }),
      );
    });

    it('reads status FOLLOW_UP_OVERDUE as open leads due on an earlier day (SH-6)', async () => {
      const { service, prisma } = build();
      await service.findAll(branchUser, { status: 'FOLLOW_UP_OVERDUE' } as any);

      const where = (prisma.lead.findMany as jest.Mock).mock.calls[0][0].where;
      expect(where.status).toEqual({
        in: ['NEW', 'CONTACTED', 'QUALIFIED', 'MEETING', 'NEGOTIATION'],
      });
      const startOfToday = new Date();
      startOfToday.setHours(0, 0, 0, 0);
      expect(where.nextContactAt).toEqual({ lt: startOfToday });
    });

    it('reads status OPEN as every status but Converted and Lost, alongside a manager (SH-4)', async () => {
      const { service, prisma } = build();
      await service.findAll(branchUser, {
        status: 'OPEN',
        managerId: 'manager-2',
      } as any);

      const where = (prisma.lead.findMany as jest.Mock).mock.calls[0][0].where;
      expect(where.status).toEqual({
        in: ['NEW', 'CONTACTED', 'QUALIFIED', 'MEETING', 'NEGOTIATION'],
      });
      expect(where.managerId).toBe('manager-2');
    });

    it('builds a case-insensitive OR search across name/phone/email', async () => {
      const { service, prisma } = build();
      await service.findAll(adminUser, { search: 'jane' } as any);

      const where = (prisma.lead.findMany as jest.Mock).mock.calls[0][0].where;
      expect(where.OR).toHaveLength(3);
      expect(where.OR[0]).toEqual({
        fullName: { contains: 'jane', mode: 'insensitive' },
      });
    });

    it('matches a locally typed number against stored +996 phones', async () => {
      const { service, prisma } = build();
      await service.findAll(adminUser, { search: '0555 32' } as any);

      const where = (prisma.lead.findMany as jest.Mock).mock.calls[0][0].where;
      expect(where.OR).toContainEqual({ phone: { contains: '55532' } });
    });

    it('filters by the project a lead is interested in', async () => {
      const { service, prisma } = build();
      await service.findAll(adminUser, { projectId: 'project-1' } as any);

      expect(
        (prisma.lead.findMany as jest.Mock).mock.calls[0][0].where
          .preferredProjectId,
      ).toBe('project-1');
    });
  });

  describe('findOne', () => {
    it('throws NotFoundException for a lead outside the caller scope', async () => {
      const { service } = build({ lead: null });
      await expect(service.findOne(adminUser, 'missing')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('returns the lead when found within scope', async () => {
      const { service } = build({ lead: { id: 'lead-1' } });
      await expect(service.findOne(adminUser, 'lead-1')).resolves.toEqual({
        id: 'lead-1',
      });
    });
  });

  describe('create', () => {
    it('rejects a duplicate phone by default', async () => {
      const { service } = build({ duplicateLeads: [{ id: 'lead-existing' }] });
      await expect(service.create(adminUser, createDto())).rejects.toThrow(
        ConflictException,
      );
    });

    it('allows a duplicate phone through when confirmDuplicate is set', async () => {
      const { service, prisma } = build({
        duplicateLeads: [{ id: 'lead-existing' }],
      });
      await expect(
        service.create(adminUser, createDto({ confirmDuplicate: true })),
      ).resolves.toBeDefined();
      expect(prisma.lead.create).toHaveBeenCalled();
    });

    it('stamps the branch from a branch-scoped actor, never from the request body', async () => {
      const { service, prisma } = build();
      await service.create(branchUser, createDto());

      expect(prisma.lead.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ branchId: 'branch-1' }),
        }),
      );
    });

    it('leaves branch unassigned for a company-wide role', async () => {
      const { service, prisma } = build();
      await service.create(adminUser, createDto());

      expect(prisma.lead.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ branchId: null }),
        }),
      );
    });

    it('rejects assigning a manager outside the branch-scoped actor own branch', async () => {
      const { service } = build({ manager: null });
      await expect(
        service.create(
          salesHeadUser,
          createDto({ managerId: 'other-branch-manager' }),
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it("puts a lead in the creator's own name when they cannot assign leads", async () => {
      const { service, prisma } = build();
      await service.create(branchUser, createDto());

      expect(prisma.lead.create.mock.calls[0][0].data.managerId).toBe(
        branchUser.id,
      );
      expect(prisma.user.findFirst).not.toHaveBeenCalled();
    });

    it("refuses to assign someone else's name without leads.assign", async () => {
      const { service, prisma } = build({
        manager: { id: 'manager-2', branchId: 'branch-1' },
      });
      await expect(
        service.create(branchUser, createDto({ managerId: 'manager-2' })),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.lead.create).not.toHaveBeenCalled();
    });

    it('leaves a lead unassigned when an assigner gives no manager', async () => {
      const { service, prisma } = build();
      await service.create(adminUser, createDto());

      expect(
        prisma.lead.create.mock.calls[0][0].data.managerId,
      ).toBeUndefined();
    });

    it('stores what the lead is looking for', async () => {
      const { service, prisma } = build();
      await service.create(
        branchUser,
        createDto({
          budget: 6000000,
          rooms: 2,
          preferredProjectId: 'project-1',
          financingType: 'INSTALLMENT',
        }),
      );

      expect(prisma.lead.create.mock.calls[0][0].data).toMatchObject({
        budget: 6000000,
        rooms: 2,
        preferredProjectId: 'project-1',
        financingType: 'INSTALLMENT',
      });
    });

    it('rejects a preferred project outside the company', async () => {
      const { service, prisma } = build({ project: null });
      await expect(
        service.create(
          branchUser,
          createDto({ preferredProjectId: 'other-company-project' }),
        ),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.lead.create).not.toHaveBeenCalled();
    });

    it('stores the next contact date', async () => {
      const { service, prisma } = build();
      await service.create(
        branchUser,
        createDto({ nextContactAt: '2026-10-12T09:00:00.000Z' }),
      );

      expect(prisma.lead.create.mock.calls[0][0].data.nextContactAt).toEqual(
        new Date('2026-10-12T09:00:00.000Z'),
      );
    });

    it('rejects linking a client not assignable to the acting user', async () => {
      const { service } = build({ client: null });
      await expect(
        service.create(adminUser, createDto({ clientId: 'client-x' })),
      ).rejects.toThrow(BadRequestException);
    });

    it('auto-creates a first-contact task for the assigned manager', async () => {
      const { service, tasksService } = build({
        manager: { id: 'manager-1', branchId: 'branch-1' },
      });
      await service.create(adminUser, createDto({ managerId: 'manager-1' }));

      expect(tasksService.createAutomated).toHaveBeenCalledWith(
        expect.objectContaining({
          companyId: 'company-1',
          assignedToId: 'manager-1',
          actorId: adminUser.id,
          leadId: 'lead-new',
        }),
      );
    });

    it('creates no task when no manager is assigned', async () => {
      const { service, tasksService } = build();
      await service.create(adminUser, createDto());

      expect(tasksService.createAutomated).not.toHaveBeenCalled();
    });

    it('does not fail lead creation when task auto-creation throws', async () => {
      const { service, tasksService } = build({
        manager: { id: 'manager-1', branchId: 'branch-1' },
      });
      (tasksService.createAutomated as jest.Mock).mockRejectedValue(
        new Error('boom'),
      );

      await expect(
        service.create(adminUser, createDto({ managerId: 'manager-1' })),
      ).resolves.toBeDefined();
    });
  });

  describe('lost reasons (SH-8)', () => {
    const openLead = {
      id: 'lead-1',
      status: LeadStatus.CONTACTED,
      lostReason: null,
      lostNote: null,
      lostAt: null,
    };
    const lostLead = {
      id: 'lead-1',
      status: LeadStatus.LOST,
      lostReason: LeadLostReason.PRICE,
      lostNote: null,
      lostAt: new Date('2026-10-01T00:00:00Z'),
    };

    it('refuses to mark a lead lost without a reason', async () => {
      const { service, prisma } = build({ lead: openLead });
      await expect(
        service.update(adminUser, 'lead-1', { status: LeadStatus.LOST }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.create(adminUser, createDto({ status: LeadStatus.LOST })),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.lead.update).not.toHaveBeenCalled();
    });

    it('needs a note only when the reason is Other', async () => {
      const { service, prisma } = build({ lead: openLead });
      await expect(
        service.update(adminUser, 'lead-1', {
          status: LeadStatus.LOST,
          lostReason: LeadLostReason.OTHER,
          lostNote: '  ',
        }),
      ).rejects.toThrow(BadRequestException);

      await service.update(adminUser, 'lead-1', {
        status: LeadStatus.LOST,
        lostReason: LeadLostReason.COMPETITOR,
      });
      expect(prisma.lead.update.mock.calls[0][0].data).toEqual(
        expect.objectContaining({
          lostReason: LeadLostReason.COMPETITOR,
          lostNote: null,
          lostAt: expect.any(Date),
        }),
      );
    });

    it('keeps the reason and the date it was lost when other fields of a lost lead change', async () => {
      const { service, prisma } = build({ lead: lostLead });
      await service.update(adminUser, 'lead-1', { comment: 'called again' });
      expect(prisma.lead.update.mock.calls[0][0].data).toEqual(
        expect.objectContaining({
          lostReason: LeadLostReason.PRICE,
          lostAt: lostLead.lostAt,
        }),
      );
    });

    it('clears the reason when the lead is reopened', async () => {
      const { service, prisma } = build({ lead: lostLead });
      await service.update(adminUser, 'lead-1', {
        status: LeadStatus.CONTACTED,
      });
      expect(prisma.lead.update.mock.calls[0][0].data).toEqual(
        expect.objectContaining({
          lostReason: null,
          lostNote: null,
          lostAt: null,
        }),
      );
    });

    it('ignores a reason sent for a lead that is not lost', async () => {
      const { service, prisma } = build();
      await service.create(
        adminUser,
        createDto({ lostReason: LeadLostReason.PRICE }),
      );
      expect(
        prisma.lead.create.mock.calls[0][0].data.lostReason,
      ).toBeUndefined();
    });

    it('filters the list by lost reason', async () => {
      const { service, prisma } = build();
      await service.findAll(adminUser, { lostReason: LeadLostReason.LOCATION });
      expect(prisma.lead.findMany.mock.calls[0][0].where).toEqual(
        expect.objectContaining({ lostReason: LeadLostReason.LOCATION }),
      );
    });
  });

  describe('convert', () => {
    it('rejects converting a lead already linked to a client', async () => {
      const { service } = build({
        lead: { id: 'lead-1', clientId: 'client-existing' },
      });
      await expect(
        service.convert(adminUser, 'lead-1', {} as any),
      ).rejects.toThrow(BadRequestException);
    });

    it('creates a new client from the lead contact details when no clientId is given', async () => {
      const { service, prisma, clientsService } = build({
        lead: {
          id: 'lead-1',
          clientId: null,
          fullName: 'John Lead',
          phone: '+1',
          email: 'j@x.com',
        },
      });

      await service.convert(adminUser, 'lead-1', {} as any);

      expect(clientsService.create).toHaveBeenCalledWith(
        adminUser,
        expect.objectContaining({
          fullName: 'John Lead',
          phone: '+1',
          email: 'j@x.com',
        }),
      );
      expect(prisma.lead.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            clientId: 'client-created',
            status: LeadStatus.CONVERTED,
          }),
        }),
      );
    });

    // E2E-9
    it("closes the lead's first-contact task once it converts", async () => {
      const { service, prisma, tasksService } = build({
        lead: {
          id: 'lead-1',
          clientId: null,
          fullName: 'John Lead',
          phone: '+1',
        },
      });

      await service.convert(adminUser, 'lead-1', {} as any);

      expect(tasksService.completeAutomatedTasks).toHaveBeenCalledWith(
        prisma,
        expect.objectContaining({
          templateKey: 'firstContactCall',
          leadId: 'lead-1',
          actorId: adminUser.id,
        }),
      );
    });

    it('links to an existing client when clientId is provided, without creating a new one', async () => {
      const { service, prisma, clientsService } = build({
        lead: {
          id: 'lead-1',
          clientId: null,
          fullName: 'John Lead',
          phone: '+1',
        },
        client: { id: 'client-linked' },
      });

      await service.convert(adminUser, 'lead-1', {
        clientId: 'client-linked',
      } as any);

      expect(clientsService.create).not.toHaveBeenCalled();
      expect(prisma.lead.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            clientId: 'client-linked',
            status: LeadStatus.CONVERTED,
          }),
        }),
      );
    });

    it('rejects linking a client not assignable to the acting user', async () => {
      const { service } = build({
        lead: {
          id: 'lead-1',
          clientId: null,
          fullName: 'John Lead',
          phone: '+1',
        },
        client: null,
      });

      await expect(
        service.convert(adminUser, 'lead-1', { clientId: 'not-mine' } as any),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('checkDuplicates', () => {
    it('only looks up the cross-branch client warning for COMPANY_ADMIN', async () => {
      const { service, prisma } = build({
        crossBranchClient: { id: 'client-other-branch', branchId: 'branch-2' },
      });

      const asManager = await service.checkDuplicates(branchUser, '+1');
      expect(asManager.crossBranchClient).toBeNull();

      const asAdmin = await service.checkDuplicates(adminUser, '+1');
      expect(asAdmin.crossBranchClient).toEqual({
        id: 'client-other-branch',
        branchId: 'branch-2',
      });
      expect(prisma.client.findFirst).toHaveBeenCalled();
    });

    it('excludes the given lead id from its own duplicate check', async () => {
      const { service, prisma } = build();
      await service.checkDuplicates(adminUser, '+1', 'lead-self');

      expect(prisma.lead.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ id: { not: 'lead-self' } }),
        }),
      );
    });
  });

  describe('transferBranch', () => {
    it('throws NotFoundException when the lead is missing from the company', async () => {
      const { service } = build({ lead: null });
      await expect(
        service.transferBranch(adminUser, 'missing', {
          branchId: 'branch-2',
        } as any),
      ).rejects.toThrow(NotFoundException);
    });

    it('rejects a target branch outside the company or deactivated', async () => {
      const { service } = build({
        lead: { id: 'lead-1', branchId: 'branch-1' },
        branch: null,
      });
      await expect(
        service.transferBranch(adminUser, 'lead-1', {
          branchId: 'branch-2',
        } as any),
      ).rejects.toThrow(BadRequestException);
    });

    it('updates the branch and records an activity with the from/to branch ids', async () => {
      const { service, prisma } = build({
        lead: { id: 'lead-1', branchId: 'branch-1' },
        branch: { id: 'branch-2' },
      });

      await service.transferBranch(adminUser, 'lead-1', {
        branchId: 'branch-2',
      } as any);

      expect(prisma.lead.update).toHaveBeenCalledWith({
        where: { id: 'lead-1' },
        data: { branchId: 'branch-2' },
      });
      expect(prisma.activity.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            metadata: { fromBranchId: 'branch-1', toBranchId: 'branch-2' },
          }),
        }),
      );
    });
  });

  describe('reassignManager', () => {
    it('rejects reassigning a lead that has no branch assigned', async () => {
      const { service } = build({
        lead: { id: 'lead-1', branchId: null, managerId: 'old-manager' },
      });
      await expect(
        service.reassignManager(salesHeadUser, 'lead-1', {
          managerId: 'new-manager',
        } as any),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects a target manager who is not an active SALES_MANAGER on the same branch', async () => {
      const { service } = build({
        lead: { id: 'lead-1', branchId: 'branch-1', managerId: 'old-manager' },
        manager: null,
      });

      await expect(
        service.reassignManager(salesHeadUser, 'lead-1', {
          managerId: 'new-manager',
        } as any),
      ).rejects.toThrow(BadRequestException);
    });

    it('lets the Sales Head take a lead over: team leads are valid targets (SH-12)', async () => {
      const { service, prisma, rbacService } = build({
        lead: { id: 'lead-1', branchId: 'branch-1', managerId: 'old-manager' },
        manager: { id: 'head-1', roleId: 'role-sales-head', isActive: true },
      });

      await service.reassignManager(salesHeadUser, 'lead-1', {
        managerId: 'head-1',
      } as any);

      expect(rbacService.findRoleIdsWithPermission).toHaveBeenCalledWith(
        'company-1',
        'leads.edit',
      );
      expect(prisma.lead.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { managerId: 'head-1' } }),
      );
    });

    it('reassigns the lead and records the from/to manager ids', async () => {
      const { service, prisma } = build({
        lead: { id: 'lead-1', branchId: 'branch-1', managerId: 'old-manager' },
        manager: {
          id: 'new-manager',
          roleId: 'role-sales-manager',
          isActive: true,
        },
      });

      await service.reassignManager(salesHeadUser, 'lead-1', {
        managerId: 'new-manager',
      } as any);

      expect(prisma.lead.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'lead-1' },
          data: { managerId: 'new-manager' },
        }),
      );
      expect(prisma.activity.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            metadata: {
              fromManagerId: 'old-manager',
              toManagerId: 'new-manager',
              movedTaskCount: 0,
            },
          }),
        }),
      );
    });

    it("hands the previous manager's open tasks on the lead to the new one and tells them", async () => {
      const { service, tasksService, notifications } = build({
        lead: { id: 'lead-1', branchId: 'branch-1', managerId: 'old-manager' },
        manager: {
          id: 'new-manager',
          roleId: 'role-sales-manager',
          isActive: true,
        },
      });
      tasksService.handOverOpenTasks.mockResolvedValue([
        { id: 'task-1', title: 'Call Ulan' },
      ]);

      await service.reassignManager(salesHeadUser, 'lead-1', {
        managerId: 'new-manager',
      } as any);

      expect(tasksService.handOverOpenTasks).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          link: { leadId: 'lead-1' },
          fromUserId: 'old-manager',
          toUserId: 'new-manager',
          actorId: 'head-1',
        }),
      );
      expect(notifications.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'new-manager',
          type: 'LEAD_REASSIGNED',
          templateKey: 'leadReassigned',
          params: expect.objectContaining({ tasks: 1 }),
          entityType: 'LEAD',
          entityId: 'lead-1',
        }),
      );
    });

    it('sends no notification when the lead stays with the same manager', async () => {
      const { service, notifications } = build({
        lead: { id: 'lead-1', branchId: 'branch-1', managerId: 'new-manager' },
        manager: {
          id: 'new-manager',
          roleId: 'role-sales-manager',
          isActive: true,
        },
      });

      await service.reassignManager(salesHeadUser, 'lead-1', {
        managerId: 'new-manager',
      } as any);

      expect(notifications.create).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it('throws NotFoundException for a lead outside the caller scope', async () => {
      const { service } = build({ lead: null });
      await expect(service.remove(adminUser, 'missing')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('soft-deletes the lead once found in scope', async () => {
      const { service, prisma } = build({ lead: { id: 'lead-1' } });
      const result = await service.remove(adminUser, 'lead-1');

      expect(prisma.lead.delete).not.toHaveBeenCalled();
      expect(prisma.lead.update).toHaveBeenCalledWith({
        where: { id: 'lead-1' },
        data: { deletedAt: expect.any(Date) },
      });
      expect(result).toEqual({ success: true });
    });
  });

  describe('restore', () => {
    it('404s when there is no deleted lead in scope', async () => {
      const { service } = build({ lead: null });
      await expect(service.restore(adminUser, 'missing')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('only looks at soft-deleted leads', async () => {
      const { service, prisma } = build({ lead: { id: 'lead-1' } });
      await service.restore(adminUser, 'lead-1');

      expect(prisma.lead.findFirst).toHaveBeenNthCalledWith(1, {
        where: expect.objectContaining({
          id: 'lead-1',
          deletedAt: { not: null },
        }),
      });
    });

    it('clears deletedAt', async () => {
      const { service, prisma } = build({ lead: { id: 'lead-1' } });
      await service.restore(adminUser, 'lead-1');

      expect(prisma.lead.update).toHaveBeenCalledWith({
        where: { id: 'lead-1' },
        data: { deletedAt: null },
      });
    });
  });

  describe('logContactAttempt / listActivities', () => {
    it('404s before logging a contact attempt on an out-of-scope lead', async () => {
      const { service } = build({ lead: null });
      await expect(
        service.logContactAttempt(adminUser, 'missing', {
          type: 'CALL',
          note: 'x',
        } as any),
      ).rejects.toThrow(NotFoundException);
    });

    it('maps a CALL contact attempt to the CALL activity type', async () => {
      const { service, prisma } = build({ lead: { id: 'lead-1' } });
      await service.logContactAttempt(adminUser, 'lead-1', {
        type: 'CALL',
        note: 'left voicemail',
      } as any);

      expect(prisma.activity.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ description: 'left voicemail' }),
        }),
      );
    });

    it('stamps lastContactAt and books the next contact in the same step', async () => {
      const { service, prisma } = build({ lead: { id: 'lead-1' } });
      await service.logContactAttempt(adminUser, 'lead-1', {
        type: 'CALL',
        nextContactAt: '2026-10-12T09:00:00.000Z',
      } as any);

      const data = prisma.lead.update.mock.calls[0][0].data;
      expect(data.lastContactAt).toBeInstanceOf(Date);
      expect(data.nextContactAt).toEqual(new Date('2026-10-12T09:00:00.000Z'));
    });

    it('404s before listing activities on an out-of-scope lead', async () => {
      const { service } = build({ lead: null });
      await expect(
        service.listActivities(adminUser, 'missing'),
      ).rejects.toThrow(NotFoundException);
    });
  });
});
