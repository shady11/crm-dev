import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import {
  DealStatus,
  DiscountApprovalStatus,
  DocumentType,
  PaymentScheduleStatus,
  Prisma,
  UnitStatus,
} from '@/generated/prisma/client';
import { AuthUser } from '@/common/types/auth-user.type';
import { DealsService } from './deals.service';
import { DealDomainService } from './deal-domain.service';
import {
  ActiveDealExistsException,
  ClientNotFoundException,
  DealNotFoundException,
  DiscountApprovalNotAllowedException,
  DiscountNotPendingException,
  PaidExceedsDiscountedPriceException,
  BlockNotOnSaleException,
  ProjectNotOpenForSalesException,
  ReservationDateInvalidException,
  ReservationExtensionLimitException,
  SalePriceMismatchException,
  UnitNotAvailableException,
  UnitNotFoundException,
  ContractDateInFutureException,
} from '../exceptions';
import { DealMapper } from '../mappers/deal.mapper';

/**
 * DealsService is the widest surface in the module: unit reservation with
 * its discount-approval-threshold routing and sale-price integrity check,
 * every status transition (each independently guarded by DealDomainService,
 * used here for real rather than mocked), discount approve/reject
 * authorization, cancellation's unit-release and schedule-cleanup side
 * effects, and completion eligibility.
 */
describe('DealsService', () => {
  const managerUser: AuthUser = {
    id: 'manager-1',
    email: 'manager@crm.dev',
    name: 'Manager',
    roleId: 'role-sales-manager',
    roleName: 'Sales Manager',
    isBranchScoped: true,
    companyId: 'company-1',
    company: null,
    branchId: 'branch-1',
    branch: null,
    discountLimit: 5,
    permissions: [],
  };

  const adminUser: AuthUser = {
    ...managerUser,
    id: 'admin-1',
    roleId: 'role-company-admin',
    roleName: 'Company Admin',
    isBranchScoped: false,
    branchId: null,
    discountLimit: null,
    permissions: ['deals.approve_discount'],
  };

  const salesHeadUser: AuthUser = {
    ...managerUser,
    id: 'head-1',
    roleId: 'role-sales-head',
    roleName: 'Sales Head',
    discountLimit: 15,
    permissions: ['deals.approve_discount'],
  };

  const company = (overrides: Record<string, unknown> = {}) => ({
    id: 'company-1',
    salesManagerDiscountLimit: new Prisma.Decimal(5),
    salesHeadDiscountLimit: new Prisma.Decimal(15),
    reservationDefaultDays: 7,
    reservationMaxDays: 14,
    reservationMaxExtensions: 2,
    ...overrides,
  });

  function buildBase() {
    const prisma: any = {
      unit: {
        findFirst: jest.fn(),
        update: jest.fn().mockResolvedValue({}),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      deal: {
        findFirst: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn(),
        update: jest.fn().mockResolvedValue({}),
        findUniqueOrThrow: jest
          .fn()
          .mockImplementation(({ where }: any) =>
            Promise.resolve({ id: where.id }),
          ),
        groupBy: jest.fn().mockResolvedValue([]),
      },
      client: {
        findFirst: jest.fn(),
        findUniqueOrThrow: jest
          .fn()
          .mockResolvedValue({ passport: 'AN1234567', pin: '21234567890123' }),
      },
      dealBuyer: { findMany: jest.fn().mockResolvedValue([]) },
      user: {
        findFirstOrThrow: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
      },
      company: { findUniqueOrThrow: jest.fn().mockResolvedValue(company()) },
      payment: {
        create: jest.fn().mockResolvedValue({}),
        aggregate: jest.fn().mockResolvedValue({ _sum: { amount: null } }),
      },
      paymentSchedule: {
        findMany: jest.fn().mockResolvedValue([]),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        groupBy: jest.fn().mockResolvedValue([]),
      },
      activity: { create: jest.fn().mockResolvedValue({ id: 'activity-1' }) },
      $transaction: jest.fn(async (fn: any) => fn(prisma)),
    };

    const mapper = {
      toDetails: jest.fn((d: unknown) => d),
      toList: jest.fn((d: unknown) => d),
    } as unknown as DealMapper;
    const domain = new DealDomainService();
    const activityService = {
      reserve: jest.fn().mockResolvedValue({}),
      extendReservation: jest.fn().mockResolvedValue({}),
      extensionRequested: jest.fn().mockResolvedValue({}),
      cancelReservation: jest.fn().mockResolvedValue({}),
      signContract: jest.fn().mockResolvedValue({}),
      dealUpdated: jest.fn().mockResolvedValue({}),
      reassignManager: jest.fn().mockResolvedValue({}),
      documentGenerated: jest.fn().mockResolvedValue({}),
      discountRequested: jest.fn().mockResolvedValue({}),
      discountApproved: jest.fn().mockResolvedValue({}),
      discountRejected: jest.fn().mockResolvedValue({}),
      discountChanged: jest.fn().mockResolvedValue({}),
    };
    const notifications = {
      create: jest.fn().mockResolvedValue({}),
      resolveForEntity: jest.fn().mockResolvedValue(0),
    };
    const dealNumberService = {
      generateDealNumber: jest.fn().mockResolvedValue('2026-0001'),
    };
    const documentGeneration = {
      generateForDeal: jest.fn().mockResolvedValue({ id: 'doc-1' }),
    };
    const rbacService = {
      findApproverRoles: jest.fn().mockResolvedValue([
        { id: 'role-sales-head', isBranchScoped: true, discountLimit: 15 },
        {
          id: 'role-company-admin',
          isBranchScoped: false,
          discountLimit: null,
        },
      ]),
      findRoleIdsWithPermission: jest
        .fn()
        .mockResolvedValue(['role-sales-manager']),
    };
    const tasksService = {
      createAutomated: jest.fn().mockResolvedValue(null),
      handOverOpenTasks: jest.fn().mockResolvedValue([]),
      cancelOpenTasksForDeal: jest.fn().mockResolvedValue(0),
      completeAutomatedTasks: jest.fn().mockResolvedValue(0),
    };

    const moneyHeld = { notifyIfHeld: jest.fn().mockResolvedValue(undefined) };
    const scheduleNeeded = {
      notifyActivated: jest.fn().mockResolvedValue(undefined),
      resolveScheduled: jest.fn().mockResolvedValue(undefined),
    };
    const receiptNumbers = { next: jest.fn().mockResolvedValue('R-2026-0001') };

    const service = new DealsService(
      prisma,
      mapper,
      domain,
      activityService as any,
      notifications as any,
      dealNumberService,
      documentGeneration as any,
      rbacService as any,
      tasksService as any,
      moneyHeld as any,
      scheduleNeeded as any,
      receiptNumbers,
    );

    return {
      service,
      prisma,
      activityService,
      notifications,
      dealNumberService,
      documentGeneration,
      tasksService,
      moneyHeld,
      scheduleNeeded,
      rbacService,
    };
  }

  describe('reserveUnit', () => {
    const reserveDto = (overrides: Record<string, unknown> = {}) =>
      ({
        unitId: 'unit-1',
        clientId: 'client-1',
        salePrice: 100000,
        ...overrides,
      }) as any;

    const openProject = { name: 'Sunrise', status: 'ACTIVE' };
    const onSaleBlock = { name: 'A', salesStatus: 'ON_SALE' };

    function build(
      opts: {
        unit?: unknown;
        client?: unknown;
        activeDeal?: unknown;
        company?: unknown;
      } = {},
    ) {
      const b = buildBase();
      b.prisma.unit.findFirst.mockResolvedValue(
        opts.unit === undefined
          ? {
              id: 'unit-1',
              price: new Prisma.Decimal(100000),
              status: UnitStatus.AVAILABLE,
              projectId: 'p1',
              number: '101',
              project: openProject,
              block: onSaleBlock,
            }
          : opts.unit,
      );
      b.prisma.client.findFirst.mockResolvedValue(
        opts.client === undefined
          ? { id: 'client-1', branchId: 'branch-1' }
          : opts.client,
      );
      b.prisma.user.findFirstOrThrow.mockResolvedValue({
        id: 'manager-1',
        branchId: 'branch-1',
      });
      b.prisma.deal.findFirst.mockResolvedValue(opts.activeDeal ?? null);
      b.prisma.deal.create.mockImplementation(({ data }: any) =>
        Promise.resolve({ id: 'deal-1', ...data }),
      );
      if (opts.company)
        b.prisma.company.findUniqueOrThrow.mockResolvedValue(opts.company);
      return b;
    }

    it('throws UnitNotFoundException when the unit is missing or outside the company', async () => {
      const { service } = build({ unit: null });
      await expect(
        service.reserveUnit(managerUser, reserveDto()),
      ).rejects.toThrow(UnitNotFoundException);
    });

    it("refuses to book in another manager's name without deals.reassign", async () => {
      const { service, prisma } = build();
      await expect(
        service.reserveUnit(
          managerUser,
          reserveDto({ managerId: 'manager-2' }),
        ),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.deal.create).not.toHaveBeenCalled();
    });

    it("books in another manager's name when the actor holds deals.reassign", async () => {
      const { service, prisma } = build();
      const head = { ...salesHeadUser, permissions: ['deals.reassign'] };
      await service.reserveUnit(head, reserveDto({ managerId: 'manager-1' }));
      expect(prisma.deal.create).toHaveBeenCalled();
    });

    it("books in the actor's own name when no manager is given", async () => {
      const { service, prisma } = build();
      await service.reserveUnit(managerUser, reserveDto());
      expect(prisma.deal.create.mock.calls[0][0].data.managerId).toBe(
        managerUser.id,
      );
    });

    it('looks the unit up excluding soft-deleted units and projects', async () => {
      const { service, prisma } = build();
      await service.reserveUnit(managerUser, reserveDto());

      expect(prisma.unit.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            id: 'unit-1',
            deletedAt: null,
            project: { companyId: 'company-1', deletedAt: null },
          },
        }),
      );
    });

    it.each(['DRAFT', 'PAUSED', 'SOLDOUT', 'ARCHIVED'])(
      'throws ProjectNotOpenForSalesException when the project is %s, before claiming the unit',
      async (status) => {
        const { service, prisma } = build({
          unit: {
            id: 'unit-1',
            price: new Prisma.Decimal(100000),
            status: UnitStatus.AVAILABLE,
            projectId: 'p1',
            number: '101',
            project: { name: 'Sunrise', status },
            block: onSaleBlock,
          },
        });

        await expect(
          service.reserveUnit(managerUser, reserveDto()),
        ).rejects.toThrow(ProjectNotOpenForSalesException);
        expect(prisma.unit.updateMany).not.toHaveBeenCalled();
        expect(prisma.deal.create).not.toHaveBeenCalled();
      },
    );

    it.each(['PLANNING', 'ACTIVE', 'COMPLETED'])(
      'allows booking when the project is %s',
      async (status) => {
        const { service, prisma } = build({
          unit: {
            id: 'unit-1',
            price: new Prisma.Decimal(100000),
            status: UnitStatus.AVAILABLE,
            projectId: 'p1',
            number: '101',
            project: { name: 'Sunrise', status },
            block: onSaleBlock,
          },
        });

        await service.reserveUnit(managerUser, reserveDto());
        expect(prisma.deal.create).toHaveBeenCalled();
      },
    );

    const unitInBlock = (salesStatus: string) => ({
      id: 'unit-1',
      price: new Prisma.Decimal(100000),
      status: UnitStatus.AVAILABLE,
      projectId: 'p1',
      number: '101',
      project: openProject,
      block: { name: 'B', salesStatus },
    });

    it('refuses a unit in a block not on sale yet, before claiming it', async () => {
      const { service, prisma } = build({ unit: unitInBlock('UPCOMING') });

      await expect(
        service.reserveUnit(managerUser, reserveDto()),
      ).rejects.toThrow(BlockNotOnSaleException);
      expect(prisma.unit.updateMany).not.toHaveBeenCalled();
      expect(prisma.deal.create).not.toHaveBeenCalled();
    });

    it.each(['ON_SALE', 'COMPLETED'])(
      'books a unit in a block that is %s',
      async (salesStatus) => {
        const { service, prisma } = build({ unit: unitInBlock(salesStatus) });

        await service.reserveUnit(managerUser, reserveDto());
        expect(prisma.deal.create).toHaveBeenCalled();
      },
    );

    it('defaults the expiry to the company default term when none is given', async () => {
      const { service, prisma } = build({
        company: company({ reservationDefaultDays: 3 }),
      });
      const before = Date.now();

      await service.reserveUnit(managerUser, reserveDto());

      const { reservationExpiresAt } = prisma.deal.create.mock.calls[0][0].data;
      const days =
        (reservationExpiresAt.getTime() - before) / (24 * 60 * 60 * 1000);
      expect(days).toBeGreaterThanOrEqual(3);
      expect(days).toBeLessThan(3.01);
    });

    it('keeps a requested expiry within the company maximum term', async () => {
      const { service, prisma } = build();
      const requested = new Date(
        Date.now() + 10 * 24 * 60 * 60 * 1000,
      ).toISOString();

      await service.reserveUnit(
        managerUser,
        reserveDto({ reservationExpiresAt: requested }),
      );

      expect(
        prisma.deal.create.mock.calls[0][0].data.reservationExpiresAt,
      ).toEqual(new Date(requested));
    });

    it('rejects a requested expiry beyond the company maximum term, before claiming the unit', async () => {
      const { service, prisma } = build();
      const requested = new Date(
        Date.now() + 15 * 24 * 60 * 60 * 1000,
      ).toISOString();

      await expect(
        service.reserveUnit(
          managerUser,
          reserveDto({ reservationExpiresAt: requested }),
        ),
      ).rejects.toThrow(ReservationDateInvalidException);
      expect(prisma.unit.updateMany).not.toHaveBeenCalled();
    });

    it('throws ClientNotFoundException when the client is outside caller scope', async () => {
      const { service } = build({ client: null });
      await expect(
        service.reserveUnit(managerUser, reserveDto()),
      ).rejects.toThrow(ClientNotFoundException);
    });

    it('throws UnitNotAvailableException when the unit is not AVAILABLE', async () => {
      const { service } = build({
        unit: {
          id: 'unit-1',
          price: new Prisma.Decimal(100000),
          status: UnitStatus.RESERVED,
          projectId: 'p1',
          number: '101',
          project: openProject,
          block: onSaleBlock,
        },
      });
      await expect(
        service.reserveUnit(managerUser, reserveDto()),
      ).rejects.toThrow(UnitNotAvailableException);
    });

    it('throws ActiveDealExistsException when the unit already has an active deal', async () => {
      const { service } = build({ activeDeal: { id: 'other-deal' } });
      await expect(
        service.reserveUnit(managerUser, reserveDto()),
      ).rejects.toThrow(ActiveDealExistsException);
    });

    it('throws SalePriceMismatchException when the submitted price disagrees with the computed one', async () => {
      const { service } = build();
      await expect(
        service.reserveUnit(managerUser, reserveDto({ salePrice: 50000 })),
      ).rejects.toThrow(SalePriceMismatchException);
    });

    it('accepts a matching sale price with no discount and creates the deal ACTIVE at that price with no approval required', async () => {
      const { service, prisma } = build();
      await service.reserveUnit(managerUser, reserveDto({ salePrice: 100000 }));

      const createArgs = prisma.deal.create.mock.calls[0][0].data;
      expect(createArgs.salePrice.toString()).toBe('100000');
      expect(createArgs.discountApprovalStatus).toBe(
        DiscountApprovalStatus.NONE,
      );
      expect(createArgs.status).toBe(DealStatus.RESERVED);
    });

    it('computes discount amount from discountPercent and requires approval once it exceeds the acting role limit', async () => {
      const { service, prisma } = build();
      // SALES_MANAGER limit is 5%; 10% must go to approval.
      await service.reserveUnit(
        managerUser,
        reserveDto({ discountPercent: 10, salePrice: 90000 }),
      );

      const createArgs = prisma.deal.create.mock.calls[0][0].data;
      expect(createArgs.discountApprovalStatus).toBe(
        DiscountApprovalStatus.PENDING,
      );
      // Held at list price while pending.
      expect(createArgs.salePrice.toString()).toBe('100000');
      expect(createArgs.requestedDiscountPercent.toString()).toBe('10');
      expect(createArgs.requestedDiscountAmount.toString()).toBe('10000');
    });

    it('allows a discount within the acting role limit without requiring approval', async () => {
      const { service, prisma } = build();
      await service.reserveUnit(
        managerUser,
        reserveDto({ discountPercent: 5, salePrice: 95000 }),
      );

      const createArgs = prisma.deal.create.mock.calls[0][0].data;
      expect(createArgs.discountApprovalStatus).toBe(
        DiscountApprovalStatus.NONE,
      );
      expect(createArgs.salePrice.toString()).toBe('95000');
    });

    it('derives the deal branchId from the client, not from the acting user', async () => {
      const { service, prisma } = build({
        client: { id: 'client-1', branchId: 'branch-9' },
      });
      await service.reserveUnit(adminUser, reserveDto({ salePrice: 100000 }));

      expect(prisma.deal.create.mock.calls[0][0].data.branchId).toBe(
        'branch-9',
      );
    });

    it('records an initial deposit payment when a deposit is given', async () => {
      const { service, prisma } = build();
      await service.reserveUnit(
        managerUser,
        reserveDto({ salePrice: 100000, deposit: 5000 }),
      );

      expect(prisma.payment.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            amount: 5000,
            dealId: 'deal-1',
            receiptNumber: 'R-2026-0001',
          }),
        }),
      );
    });

    it('skips the deposit payment when none is given', async () => {
      const { service, prisma } = build();
      await service.reserveUnit(managerUser, reserveDto({ salePrice: 100000 }));

      expect(prisma.payment.create).not.toHaveBeenCalled();
    });

    it('flips the unit to RESERVED', async () => {
      const { service, prisma } = build();
      await service.reserveUnit(managerUser, reserveDto({ salePrice: 100000 }));

      expect(prisma.unit.updateMany).toHaveBeenCalledWith({
        where: { id: 'unit-1', status: UnitStatus.AVAILABLE },
        data: { status: UnitStatus.RESERVED },
      });
      expect(prisma.unit.update).not.toHaveBeenCalled();
    });

    it('fails without creating a deal when a concurrent booking claimed the unit first', async () => {
      const { service, prisma } = build();
      prisma.unit.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        service.reserveUnit(
          managerUser,
          reserveDto({ salePrice: 100000, deposit: 5000 }),
        ),
      ).rejects.toThrow(UnitNotAvailableException);
      expect(prisma.deal.create).not.toHaveBeenCalled();
      expect(prisma.payment.create).not.toHaveBeenCalled();
    });

    it('routes discount-approval notifications to SALES_HEADs on the branch when within their band', async () => {
      const { service, prisma } = build();
      prisma.user.findMany.mockResolvedValue([
        { id: 'head-1' },
        { id: 'head-2' },
      ]);

      // 10% is above the SALES_MANAGER limit (5%) but within the SALES_HEAD limit (15%).
      await service.reserveUnit(
        managerUser,
        reserveDto({ discountPercent: 10, salePrice: 90000 }),
      );

      expect(prisma.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            roleId: { in: ['role-sales-head'] },
            branchId: 'branch-1',
          }),
        }),
      );
    });

    it('routes discount-approval notifications to COMPANY_ADMINs once above the sales head band', async () => {
      const { service, prisma } = build();
      prisma.user.findMany.mockResolvedValue([{ id: 'admin-1' }]);

      // 20% is above even the SALES_HEAD limit (15%).
      await service.reserveUnit(
        managerUser,
        reserveDto({ discountPercent: 20, salePrice: 80000 }),
      );

      expect(prisma.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            roleId: { in: ['role-company-admin'] },
          }),
        }),
      );
    });

    it('never queries approvers when no approval is required', async () => {
      const { service, prisma } = build();
      await service.reserveUnit(managerUser, reserveDto({ salePrice: 100000 }));

      expect(prisma.user.findMany).not.toHaveBeenCalled();
    });

    it('auto-creates a document-confirmation task assigned to the deal manager', async () => {
      const { service, prisma, tasksService } = build();
      prisma.deal.findUniqueOrThrow.mockResolvedValue({
        id: 'deal-1',
        clientId: 'client-1',
        managerId: 'manager-1',
        dealNumber: 'D-2026-0001',
      });

      await service.reserveUnit(managerUser, reserveDto({ salePrice: 100000 }));

      expect(tasksService.createAutomated).toHaveBeenCalledWith(
        expect.objectContaining({
          companyId: 'company-1',
          assignedToId: 'manager-1',
          actorId: managerUser.id,
          dealId: 'deal-1',
        }),
      );
    });

    it('does not fail the reservation when task auto-creation throws', async () => {
      const { service, prisma, tasksService } = build();
      prisma.deal.findUniqueOrThrow.mockResolvedValue({
        id: 'deal-1',
        clientId: 'client-1',
        managerId: 'manager-1',
        dealNumber: 'D-2026-0001',
      });
      tasksService.createAutomated.mockRejectedValue(new Error('boom'));

      await expect(
        service.reserveUnit(managerUser, reserveDto({ salePrice: 100000 })),
      ).resolves.toBeDefined();
    });
  });

  describe('extendReservation', () => {
    it('throws DealNotFoundException outside caller scope', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findFirst.mockResolvedValue(null);
      await expect(
        service.extendReservation(managerUser, 'deal-1', {
          reservationExpiresAt: new Date(Date.now() + 60000).toISOString(),
        } as any),
      ).rejects.toThrow(DealNotFoundException);
    });

    it('rejects extending a deal that is not RESERVED', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findFirst.mockResolvedValue({
        id: 'deal-1',
        status: DealStatus.ACTIVE,
        reservationExpiresAt: null,
      });
      await expect(
        service.extendReservation(managerUser, 'deal-1', {
          reservationExpiresAt: new Date(Date.now() + 60000).toISOString(),
        } as any),
      ).rejects.toThrow();
    });

    const DAY = 24 * 60 * 60 * 1000;
    const reservedDeal = (overrides: Record<string, unknown> = {}) => ({
      id: 'deal-1',
      status: DealStatus.RESERVED,
      reservationExpiresAt: new Date(Date.now() + 2 * DAY),
      reservationExtensionCount: 0,
      clientId: 'c1',
      ...overrides,
    });
    const extendTo = (ms: number) =>
      ({
        reservationExpiresAt: new Date(Date.now() + ms).toISOString(),
      }) as any;

    it('pushes the expiry out and counts the extension, conditional on the count it read', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findFirst.mockResolvedValue(
        reservedDeal({ reservationExtensionCount: 1 }),
      );
      const dto = extendTo(5 * DAY);

      await service.extendReservation(managerUser, 'deal-1', dto);

      expect(prisma.deal.updateMany).toHaveBeenCalledWith({
        where: {
          id: 'deal-1',
          status: DealStatus.RESERVED,
          reservationExtensionCount: 1,
        },
        data: {
          reservationExpiresAt: new Date(dto.reservationExpiresAt),
          reservationExtensionCount: { increment: 1 },
        },
      });
    });

    it('refuses once the company extension limit is used up', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findFirst.mockResolvedValue(
        reservedDeal({ reservationExtensionCount: 2 }),
      );

      await expect(
        service.extendReservation(managerUser, 'deal-1', extendTo(5 * DAY)),
      ).rejects.toThrow(ReservationExtensionLimitException);
      expect(prisma.deal.updateMany).not.toHaveBeenCalled();
    });

    it('refuses a new expiry beyond the company maximum term', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findFirst.mockResolvedValue(reservedDeal());

      await expect(
        service.extendReservation(managerUser, 'deal-1', extendTo(15 * DAY)),
      ).rejects.toThrow(ReservationDateInvalidException);
    });

    it('refuses a new expiry that is not later than the current one', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findFirst.mockResolvedValue(
        reservedDeal({ reservationExpiresAt: new Date(Date.now() + 5 * DAY) }),
      );

      await expect(
        service.extendReservation(managerUser, 'deal-1', extendTo(4 * DAY)),
      ).rejects.toThrow(ReservationDateInvalidException);
    });

    it('409s when a concurrent extension changed the deal first', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findFirst.mockResolvedValue(reservedDeal());
      prisma.deal.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        service.extendReservation(managerUser, 'deal-1', extendTo(5 * DAY)),
      ).rejects.toThrow(ConflictException);
    });

    describe('past the limit (SH-11)', () => {
      const head: AuthUser = {
        ...salesHeadUser,
        permissions: ['deals.manage', 'deals.extend_beyond_limit'],
      };
      const atLimit = () =>
        reservedDeal({
          reservationExtensionCount: 2,
          managerId: 'manager-1',
          dealNumber: '2026-0007',
          companyId: 'company-1',
        });
      const withReason = (ms: number, reason: string) => ({
        ...extendTo(ms),
        reason,
      });

      function headBuild() {
        const built = buildBase();
        built.prisma.deal.findFirst.mockResolvedValue(atLimit());
        built.prisma.deal.findUniqueOrThrow.mockImplementation(
          ({ where }: any) =>
            Promise.resolve({
              ...atLimit(),
              id: where.id,
              reservationExpiresAt: new Date(Date.now() + 5 * DAY),
            }),
        );
        return built;
      }

      it('needs a reason', async () => {
        const { service, prisma } = headBuild();
        await expect(
          service.extendReservation(head, 'deal-1', withReason(5 * DAY, '  ')),
        ).rejects.toThrow(BadRequestException);
        expect(prisma.deal.updateMany).not.toHaveBeenCalled();
      });

      it('extends with the permission and a reason, logged as past the limit', async () => {
        const { service, prisma, activityService } = headBuild();
        await service.extendReservation(
          head,
          'deal-1',
          withReason(5 * DAY, 'Mortgage approval due Friday'),
        );

        expect(prisma.deal.updateMany).toHaveBeenCalledWith(
          expect.objectContaining({
            where: {
              id: 'deal-1',
              status: DealStatus.RESERVED,
              reservationExtensionCount: 2,
            },
          }),
        );
        expect(activityService.extendReservation).toHaveBeenCalledWith(
          expect.objectContaining({
            metadata: expect.objectContaining({
              extension: 3,
              maxExtensions: 2,
              pastLimit: true,
              reason: 'Mortgage approval due Friday',
            }),
          }),
          true,
        );
      });

      it('still keeps to the company maximum term', async () => {
        const { service } = headBuild();
        await expect(
          service.extendReservation(
            head,
            'deal-1',
            withReason(15 * DAY, 'Mortgage'),
          ),
        ).rejects.toThrow(ReservationDateInvalidException);
      });

      it('closes the open asks and tells the manager who extended it and why', async () => {
        const { service, notifications } = headBuild();
        await service.extendReservation(
          head,
          'deal-1',
          withReason(5 * DAY, 'Mortgage approval due Friday'),
        );

        expect(notifications.resolveForEntity).toHaveBeenCalledWith(
          expect.objectContaining({
            type: 'RESERVATION_EXTENSION_REQUESTED',
            entityId: 'deal-1',
            resolvedType: 'RESERVATION_EXTENDED',
            templateKey: 'reservationExtensionGranted',
          }),
        );
        expect(notifications.create).toHaveBeenCalledWith(
          expect.objectContaining({
            userId: 'manager-1',
            type: 'RESERVATION_EXTENDED',
            templateKey: 'reservationExtendedPastLimit',
            params: expect.objectContaining({
              dealNumber: '2026-0007',
              byName: head.name,
              reason: 'Mortgage approval due Friday',
            }),
          }),
        );
      });

      it('sends nothing for an extension within the limit', async () => {
        const { service, prisma, notifications } = buildBase();
        prisma.deal.findFirst.mockResolvedValue(
          reservedDeal({ reservationExtensionCount: 1 }),
        );
        await service.extendReservation(head, 'deal-1', extendTo(5 * DAY));
        expect(notifications.resolveForEntity).not.toHaveBeenCalled();
        expect(notifications.create).not.toHaveBeenCalled();
      });

      it('keeps the extension when notifying fails', async () => {
        const { service, notifications } = headBuild();
        notifications.resolveForEntity.mockRejectedValue(
          new Error('socket down'),
        );
        await expect(
          service.extendReservation(
            head,
            'deal-1',
            withReason(5 * DAY, 'Mortgage'),
          ),
        ).resolves.toBeDefined();
      });
    });
  });

  describe('requestExtension (SH-11)', () => {
    const DAY = 24 * 60 * 60 * 1000;
    const deal = (overrides: Record<string, unknown> = {}) => ({
      id: 'deal-1',
      dealNumber: '2026-0007',
      status: DealStatus.RESERVED,
      branchId: 'branch-1',
      clientId: 'c1',
      reservationExpiresAt: new Date(Date.now() + 2 * DAY),
      reservationExtensionCount: 2,
      ...overrides,
    });

    function build(users: { id: string; branchId: string | null }[]) {
      const built = buildBase();
      built.prisma.deal.findFirst.mockResolvedValue(deal());
      built.rbacService.findRoleIdsWithPermission.mockResolvedValue([
        'role-sales-head',
        'role-company-admin',
      ]);
      built.prisma.user.findMany.mockResolvedValue(users);
      return built;
    }

    it("asks the branch's team leads, not company-wide ones, and logs it", async () => {
      const { service, prisma, notifications, rbacService, activityService } =
        build([
          { id: 'head-1', branchId: 'branch-1' },
          { id: 'admin-1', branchId: null },
        ]);

      await expect(
        service.requestExtension(managerUser, 'deal-1'),
      ).resolves.toEqual({ notified: 1 });

      expect(rbacService.findRoleIdsWithPermission).toHaveBeenCalledWith(
        'company-1',
        'deals.extend_beyond_limit',
      );
      expect(prisma.user.findMany.mock.calls[0][0].where).toEqual(
        expect.objectContaining({
          companyId: 'company-1',
          isActive: true,
          id: { not: 'manager-1' },
        }),
      );
      expect(notifications.create).toHaveBeenCalledTimes(1);
      expect(notifications.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'head-1',
          type: 'RESERVATION_EXTENSION_REQUESTED',
          templateKey: 'reservationExtensionRequested',
          params: expect.objectContaining({
            dealNumber: '2026-0007',
            byName: 'Manager',
          }),
          entityType: 'DEAL',
          entityId: 'deal-1',
        }),
      );
      expect(activityService.extensionRequested).toHaveBeenCalled();
    });

    it('falls back to company-wide people when the branch has none', async () => {
      const { service, notifications } = build([
        { id: 'admin-1', branchId: null },
      ]);
      await service.requestExtension(managerUser, 'deal-1');
      expect(notifications.create).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'admin-1' }),
      );
    });

    it('409s when nobody may go past the limit', async () => {
      const { service } = build([]);
      await expect(
        service.requestExtension(managerUser, 'deal-1'),
      ).rejects.toThrow(ConflictException);
    });

    it('refuses while the reservation can still be extended normally', async () => {
      const { service, prisma } = build([
        { id: 'head-1', branchId: 'branch-1' },
      ]);
      prisma.deal.findFirst.mockResolvedValue(
        deal({ reservationExtensionCount: 1 }),
      );
      await expect(
        service.requestExtension(managerUser, 'deal-1'),
      ).rejects.toThrow(BadRequestException);
    });

    it('refuses for a deal that is no longer reserved, or already lapsed', async () => {
      const { service, prisma } = build([
        { id: 'head-1', branchId: 'branch-1' },
      ]);
      prisma.deal.findFirst.mockResolvedValue(
        deal({ status: DealStatus.ACTIVE }),
      );
      await expect(
        service.requestExtension(managerUser, 'deal-1'),
      ).rejects.toThrow(ConflictException);
      prisma.deal.findFirst.mockResolvedValue(
        deal({ reservationExpiresAt: new Date(Date.now() - DAY) }),
      );
      await expect(
        service.requestExtension(managerUser, 'deal-1'),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('signContract', () => {
    it('refuses a contract dated after today, before touching the deal', async () => {
      const { service, prisma } = buildBase();
      const tomorrow = new Date(
        Date.now() + 2 * 24 * 60 * 60 * 1000,
      ).toISOString();
      await expect(
        service.signContract(managerUser, 'deal-1', {
          contractNumber: 'C1',
          contractDate: tomorrow,
        } as any),
      ).rejects.toThrow(ContractDateInFutureException);
      expect(prisma.deal.findFirst).not.toHaveBeenCalled();
    });

    it('keeps a contract signed before the deal was entered (an existing sale brought in late)', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findFirst.mockResolvedValue(null);
      await expect(
        service.signContract(managerUser, 'deal-1', {
          contractNumber: 'C1',
          contractDate: '2025-03-01T00:00:00.000Z',
        } as any),
      ).rejects.toThrow(DealNotFoundException);
    });

    it('throws DealNotFoundException outside caller scope', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findFirst.mockResolvedValue(null);
      await expect(
        service.signContract(managerUser, 'deal-1', {
          contractNumber: 'C1',
          contractDate: new Date().toISOString(),
        } as any),
      ).rejects.toThrow(DealNotFoundException);
    });

    it('rejects signing a deal that is not RESERVED', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findFirst.mockResolvedValue({
        id: 'deal-1',
        status: DealStatus.ACTIVE,
        discountApprovalStatus: DiscountApprovalStatus.NONE,
      });
      await expect(
        service.signContract(managerUser, 'deal-1', {
          contractNumber: 'C1',
          contractDate: new Date().toISOString(),
        } as any),
      ).rejects.toThrow();
    });

    it('rejects signing while a discount request is still PENDING', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findFirst.mockResolvedValue({
        id: 'deal-1',
        status: DealStatus.RESERVED,
        discountApprovalStatus: DiscountApprovalStatus.PENDING,
      });
      await expect(
        service.signContract(managerUser, 'deal-1', {
          contractNumber: 'C1',
          contractDate: new Date().toISOString(),
        } as any),
      ).rejects.toThrow();
    });

    it('moves the deal to CONTRACT_SIGNED and notifies the manager', async () => {
      const { service, prisma, notifications } = buildBase();
      prisma.deal.findFirst.mockResolvedValue({
        id: 'deal-1',
        status: DealStatus.RESERVED,
        discountApprovalStatus: DiscountApprovalStatus.NONE,
        managerId: 'manager-1',
        clientId: 'c1',
        dealNumber: '2026-0001',
        note: null,
      });

      await service.signContract(managerUser, 'deal-1', {
        contractNumber: 'C1',
        contractDate: new Date().toISOString(),
      });

      expect(prisma.deal.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: DealStatus.CONTRACT_SIGNED }),
        }),
      );
      expect(notifications.create).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'manager-1' }),
      );
    });

    // E2E-6
    it('marks the unit sold at signing, with a line in its history', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findFirst.mockResolvedValue({
        id: 'deal-1',
        status: DealStatus.RESERVED,
        discountApprovalStatus: DiscountApprovalStatus.NONE,
        managerId: null,
        clientId: 'c1',
        dealNumber: '2026-0001',
        note: null,
        unitId: 'unit-1',
        companyId: 'company-1',
      });

      await service.signContract(managerUser, 'deal-1', {
        contractNumber: 'C1',
        contractDate: new Date().toISOString(),
      });

      expect(prisma.unit.updateMany).toHaveBeenCalledWith({
        where: { id: 'unit-1', status: { not: UnitStatus.SOLD } },
        data: { status: UnitStatus.SOLD },
      });
      expect(prisma.activity.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            unitId: 'unit-1',
            templateKey: 'unitMarkedSold',
            metadata: { toStatus: UnitStatus.SOLD, dealId: 'deal-1' },
          }),
        }),
      );
    });

    // E2E-9
    it('closes the "confirm documents" task when the contract is signed', async () => {
      const { service, prisma, tasksService } = buildBase();
      prisma.deal.findFirst.mockResolvedValue({
        id: 'deal-1',
        status: DealStatus.RESERVED,
        discountApprovalStatus: DiscountApprovalStatus.NONE,
        managerId: null,
        clientId: 'c1',
        dealNumber: '2026-0001',
        note: null,
        unitId: 'unit-1',
        companyId: 'company-1',
      });

      await service.signContract(managerUser, 'deal-1', {
        contractNumber: 'C1',
        contractDate: new Date().toISOString(),
      });

      expect(tasksService.completeAutomatedTasks).toHaveBeenCalledWith(
        prisma,
        expect.objectContaining({
          templateKey: 'confirmDealDocuments',
          dealId: 'deal-1',
          actorId: managerUser.id,
        }),
      );
    });
  });

  describe('activate', () => {
    it('rejects activating a deal that is not CONTRACT_SIGNED', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findFirst.mockResolvedValue({
        id: 'deal-1',
        status: DealStatus.RESERVED,
      });
      await expect(service.activate(managerUser, 'deal-1')).rejects.toThrow();
    });

    it('moves the deal to ACTIVE', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findFirst.mockResolvedValue({
        id: 'deal-1',
        status: DealStatus.CONTRACT_SIGNED,
        managerId: null,
        clientId: 'c1',
        dealNumber: '2026-0001',
      });

      await service.activate(managerUser, 'deal-1');

      expect(prisma.deal.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { status: DealStatus.ACTIVE } }),
      );
    });

    it('completes the deal on activation when it was paid in full beforehand', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findFirst.mockResolvedValue({
        id: 'deal-1',
        status: DealStatus.CONTRACT_SIGNED,
        managerId: null,
        clientId: 'c1',
        dealNumber: '2026-0001',
      });
      const tryComplete = jest
        .spyOn(service, 'tryCompleteWithinTransaction')
        .mockResolvedValue(true);

      await service.activate(managerUser, 'deal-1');

      expect(tryComplete).toHaveBeenCalledWith(prisma, managerUser, 'deal-1');
    });

    // E2E-4
    it('asks Finance for a payment schedule when the deal is left ACTIVE', async () => {
      const { service, prisma, scheduleNeeded } = buildBase();
      prisma.deal.findFirst.mockResolvedValue({
        id: 'deal-1',
        status: DealStatus.CONTRACT_SIGNED,
        managerId: null,
        clientId: 'c1',
        dealNumber: '2026-0001',
      });
      prisma.deal.findUniqueOrThrow.mockResolvedValue({
        id: 'deal-1',
        status: DealStatus.ACTIVE,
      });
      jest
        .spyOn(service, 'tryCompleteWithinTransaction')
        .mockResolvedValue(false);

      await service.activate(managerUser, 'deal-1');

      expect(scheduleNeeded.notifyActivated).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'deal-1' }),
        managerUser.id,
      );
    });

    it('does not ask for a schedule when activation completed the deal', async () => {
      const { service, prisma, scheduleNeeded } = buildBase();
      prisma.deal.findFirst.mockResolvedValue({
        id: 'deal-1',
        status: DealStatus.CONTRACT_SIGNED,
        managerId: null,
        clientId: 'c1',
        dealNumber: '2026-0001',
      });
      prisma.deal.findUniqueOrThrow.mockResolvedValue({
        id: 'deal-1',
        status: DealStatus.COMPLETED,
      });
      jest
        .spyOn(service, 'tryCompleteWithinTransaction')
        .mockResolvedValue(true);

      await service.activate(managerUser, 'deal-1');

      expect(scheduleNeeded.notifyActivated).not.toHaveBeenCalled();
    });
  });

  describe('approveDiscount at less than asked (E2E-21)', () => {
    const pending = {
      id: 'deal-1',
      companyId: 'company-1',
      branchId: 'branch-1',
      discountApprovalStatus: DiscountApprovalStatus.PENDING,
      requestedDiscountPercent: new Prisma.Decimal(20),
      requestedDiscountAmount: new Prisma.Decimal(20000),
      listPrice: new Prisma.Decimal(100000),
      managerId: 'manager-1',
      clientId: 'c1',
      dealNumber: '2026-0001',
    };

    it('applies the smaller discount and tells the manager both figures', async () => {
      const { service, prisma, notifications, activityService } = buildBase();
      prisma.deal.findFirst.mockResolvedValue(pending);

      await service.approveDiscount(adminUser, 'deal-1', {
        discountPercent: 12,
      });

      const data = prisma.deal.update.mock.calls[0][0].data;
      expect(data.discountPercent.toNumber()).toBe(12);
      expect(data.discountAmount.toNumber()).toBe(12000);
      expect(data.salePrice.toNumber()).toBe(88000);
      expect(notifications.create).toHaveBeenCalledWith(
        expect.objectContaining({
          templateKey: 'discountApprovedPartially',
          params: { dealNumber: '2026-0001', percent: 12, requested: 20 },
        }),
      );
      expect(activityService.discountApproved).toHaveBeenCalledWith(
        expect.anything(),
        { percent: 12, requested: 20 },
      );
    });

    it('refuses to approve more than was asked', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findFirst.mockResolvedValue(pending);
      await expect(
        service.approveDiscount(adminUser, 'deal-1', { discountPercent: 25 }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('requestDiscount (E2E-21)', () => {
    const reserved = (overrides: Record<string, unknown> = {}) => ({
      id: 'deal-1',
      companyId: 'company-1',
      branchId: 'branch-1',
      status: DealStatus.RESERVED,
      discountApprovalStatus: DiscountApprovalStatus.REJECTED,
      listPrice: new Prisma.Decimal(100000),
      managerId: 'manager-1',
      clientId: 'c1',
      dealNumber: '2026-0001',
      ...overrides,
    });

    it("above the asker's limit: waits for approval at list price and asks the approvers", async () => {
      const {
        service,
        prisma,
        notifications,
        activityService,
        documentGeneration,
      } = buildBase();
      prisma.deal.findFirst.mockResolvedValue(reserved());
      prisma.user.findMany.mockResolvedValue([{ id: 'head-1' }]);

      await service.requestDiscount(managerUser, 'deal-1', {
        discountPercent: 12,
      });

      const data = prisma.deal.update.mock.calls[0][0].data;
      expect(data.discountApprovalStatus).toBe(DiscountApprovalStatus.PENDING);
      expect(data.requestedDiscountPercent.toNumber()).toBe(12);
      expect(data.salePrice.toNumber()).toBe(100000);
      expect(data.discountRejectionReason).toBeNull();
      expect(activityService.discountRequested).toHaveBeenCalled();
      expect(notifications.create).toHaveBeenCalledWith(
        expect.objectContaining({ templateKey: 'discountApprovalRequested' }),
      );
      expect(documentGeneration.generateForDeal).not.toHaveBeenCalled();
    });

    it("within the asker's limit: applies at once and reissues the reservation agreement", async () => {
      const { service, prisma, activityService, documentGeneration } =
        buildBase();
      prisma.deal.findFirst.mockResolvedValue(reserved());

      await service.requestDiscount(managerUser, 'deal-1', {
        discountPercent: 4,
      });

      const data = prisma.deal.update.mock.calls[0][0].data;
      expect(data.discountApprovalStatus).toBe(DiscountApprovalStatus.NONE);
      expect(data.salePrice.toNumber()).toBe(96000);
      expect(activityService.discountChanged).toHaveBeenCalledWith(
        expect.anything(),
        4,
      );
      expect(documentGeneration.generateForDeal).toHaveBeenCalled();
    });

    it('refuses while another request is still waiting', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findFirst.mockResolvedValue(
        reserved({ discountApprovalStatus: DiscountApprovalStatus.PENDING }),
      );
      await expect(
        service.requestDiscount(managerUser, 'deal-1', { discountPercent: 12 }),
      ).rejects.toThrow(ConflictException);
    });

    it('only on a reservation: a signed deal keeps its price', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findFirst.mockResolvedValue(
        reserved({ status: DealStatus.CONTRACT_SIGNED }),
      );
      await expect(
        service.requestDiscount(managerUser, 'deal-1', { discountPercent: 3 }),
      ).rejects.toThrow();
    });
  });

  describe('approveDiscount / rejectDiscount', () => {
    function pendingDeal(overrides: Record<string, unknown> = {}) {
      return {
        id: 'deal-1',
        discountApprovalStatus: DiscountApprovalStatus.PENDING,
        requestedDiscountPercent: new Prisma.Decimal(10),
        requestedDiscountAmount: new Prisma.Decimal(10000),
        listPrice: new Prisma.Decimal(100000),
        managerId: 'manager-1',
        clientId: 'c1',
        dealNumber: '2026-0001',
        ...overrides,
      };
    }

    it('approveDiscount: rejects when the deal has no pending discount request', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findFirst.mockResolvedValue(
        pendingDeal({ discountApprovalStatus: DiscountApprovalStatus.NONE }),
      );
      await expect(
        service.approveDiscount(adminUser, 'deal-1'),
      ).rejects.toThrow(DiscountNotPendingException);
    });

    it('approveDiscount: rejects a SALES_HEAD approving a request above their own band', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findFirst.mockResolvedValue(
        pendingDeal({ requestedDiscountPercent: new Prisma.Decimal(20) }),
      );
      await expect(
        service.approveDiscount(salesHeadUser, 'deal-1'),
      ).rejects.toThrow(DiscountApprovalNotAllowedException);
    });

    it('approveDiscount: a SALES_HEAD may approve a request within their own band', async () => {
      const b = buildBase();
      b.prisma.deal.findFirst.mockResolvedValue(pendingDeal());
      await expect(
        b.service.approveDiscount(salesHeadUser, 'deal-1'),
      ).resolves.toBeDefined();
    });

    it('approveDiscount: refuses when the client has already paid more than the discounted price', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findFirst.mockResolvedValue(pendingDeal());
      prisma.payment.aggregate.mockResolvedValue({
        _sum: { amount: new Prisma.Decimal(95000) },
      });

      await expect(
        service.approveDiscount(adminUser, 'deal-1'),
      ).rejects.toThrow(PaidExceedsDiscountedPriceException);
      expect(prisma.deal.update).not.toHaveBeenCalled();
    });

    it('approveDiscount: allows it when what was paid fits within the discounted price', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findFirst.mockResolvedValue(pendingDeal());
      prisma.payment.aggregate.mockResolvedValue({
        _sum: { amount: new Prisma.Decimal(90000) },
      });

      await expect(
        service.approveDiscount(adminUser, 'deal-1'),
      ).resolves.toBeDefined();
    });

    it('approveDiscount: recomputes salePrice from listPrice minus the requested discount amount', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findFirst.mockResolvedValue(pendingDeal());

      await service.approveDiscount(adminUser, 'deal-1');

      const data = prisma.deal.update.mock.calls[0][0].data;
      expect(data.discountApprovalStatus).toBe(DiscountApprovalStatus.APPROVED);
      expect(data.salePrice.toString()).toBe('90000');
    });

    it('approveDiscount: notifies the manager unless the approver is the manager themselves', async () => {
      const { service, prisma, notifications } = buildBase();
      prisma.deal.findFirst.mockResolvedValue(
        pendingDeal({ managerId: 'admin-1' }),
      );

      await service.approveDiscount(adminUser, 'deal-1');
      expect(notifications.create).not.toHaveBeenCalled();
    });

    it('approveDiscount: rewrites the approvers\' "approval needed" notifications to say who approved it', async () => {
      const { service, prisma, notifications } = buildBase();
      prisma.deal.findFirst.mockResolvedValue(pendingDeal());
      prisma.deal.findUniqueOrThrow.mockResolvedValue({
        id: 'deal-1',
        companyId: 'company-1',
        dealNumber: '2026-0001',
        requestedDiscountPercent: new Prisma.Decimal(10),
      });

      await service.approveDiscount(salesHeadUser, 'deal-1');

      expect(notifications.resolveForEntity).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'DISCOUNT_APPROVAL_REQUESTED',
          entityType: 'DEAL',
          entityId: 'deal-1',
          resolvedType: 'DISCOUNT_DECIDED',
          templateKey: 'discountRequestApproved',
          params: {
            dealNumber: '2026-0001',
            percent: 10,
            byName: salesHeadUser.name,
          },
        }),
      );
    });

    it('rejectDiscount: rewrites them to say who rejected it', async () => {
      const { service, prisma, notifications } = buildBase();
      prisma.deal.findFirst.mockResolvedValue(pendingDeal());

      await service.rejectDiscount(adminUser, 'deal-1', {
        reason: 'too high',
      });

      expect(notifications.resolveForEntity).toHaveBeenCalledWith(
        expect.objectContaining({ templateKey: 'discountRequestRejected' }),
      );
    });

    it('approveDiscount: still succeeds if updating the old notifications fails', async () => {
      const { service, prisma, notifications } = buildBase();
      prisma.deal.findFirst.mockResolvedValue(pendingDeal());
      notifications.resolveForEntity.mockRejectedValue(new Error('boom'));

      await expect(
        service.approveDiscount(adminUser, 'deal-1'),
      ).resolves.toBeDefined();
    });

    it('approveDiscount: reissues the reservation agreement at the approved price', async () => {
      const { service, prisma, documentGeneration } = buildBase();
      prisma.deal.findFirst.mockResolvedValue(pendingDeal());

      await service.approveDiscount(adminUser, 'deal-1');

      expect(documentGeneration.generateForDeal).toHaveBeenCalledWith(
        expect.objectContaining({ dealId: 'deal-1', type: 'RESERVATION' }),
      );
    });

    it('rejectDiscount: leaves the reservation agreement as it is (the deal stays at list price)', async () => {
      const { service, prisma, documentGeneration } = buildBase();
      prisma.deal.findFirst.mockResolvedValue(pendingDeal());

      await service.rejectDiscount(adminUser, 'deal-1', {
        reason: 'too high',
      });

      expect(documentGeneration.generateForDeal).not.toHaveBeenCalled();
    });

    it('rejectDiscount: rejects when the deal has no pending discount request', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findFirst.mockResolvedValue(
        pendingDeal({
          discountApprovalStatus: DiscountApprovalStatus.APPROVED,
        }),
      );
      await expect(
        service.rejectDiscount(adminUser, 'deal-1', {
          reason: 'too high',
        } as any),
      ).rejects.toThrow(DiscountNotPendingException);
    });

    it('rejectDiscount: sets REJECTED status with the given reason and never touches salePrice', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findFirst.mockResolvedValue(pendingDeal());

      await service.rejectDiscount(adminUser, 'deal-1', {
        reason: 'too high',
      });

      const data = prisma.deal.update.mock.calls[0][0].data;
      expect(data.discountApprovalStatus).toBe(DiscountApprovalStatus.REJECTED);
      expect(data.discountRejectionReason).toBe('too high');
      expect(data.salePrice).toBeUndefined();
    });
  });

  describe('reassignManager', () => {
    it('rejects when the deal is not assigned to a branch', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findFirst.mockResolvedValue({ id: 'deal-1', branchId: null });
      await expect(
        service.reassignManager(salesHeadUser, 'deal-1', {
          managerId: 'new-manager',
        } as any),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects a target who is not an active SALES_MANAGER on the same branch', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findFirst.mockResolvedValue({
        id: 'deal-1',
        branchId: 'branch-1',
      });
      prisma.user.findFirst.mockResolvedValue(null);
      await expect(
        service.reassignManager(salesHeadUser, 'deal-1', {
          managerId: 'new-manager',
        } as any),
      ).rejects.toThrow(BadRequestException);
    });

    it('lets the Sales Head take a deal over: team leads are valid targets (SH-12)', async () => {
      const { service, prisma, rbacService } = buildBase();
      prisma.deal.findFirst.mockResolvedValue({
        id: 'deal-1',
        branchId: 'branch-1',
        managerId: 'old-manager',
        clientId: 'c1',
      });
      prisma.user.findFirst.mockResolvedValue({
        id: 'head-1',
        roleId: 'role-sales-head',
        isActive: true,
      });

      await service.reassignManager(salesHeadUser, 'deal-1', {
        managerId: 'head-1',
      });

      // Every role that works deals, with no team-lead exclusion.
      expect(rbacService.findRoleIdsWithPermission).toHaveBeenCalledWith(
        'company-1',
        'deals.manage',
      );
      expect(prisma.deal.update).toHaveBeenCalledWith({
        where: { id: 'deal-1' },
        data: { managerId: 'head-1' },
      });
    });

    it('reassigns and records the from/to manager ids', async () => {
      const { service, prisma, activityService } = buildBase();
      prisma.deal.findFirst.mockResolvedValue({
        id: 'deal-1',
        branchId: 'branch-1',
        managerId: 'old-manager',
        clientId: 'c1',
      });
      prisma.user.findFirst.mockResolvedValue({
        id: 'new-manager',
        roleId: 'role-sales-manager',
        isActive: true,
      });

      await service.reassignManager(salesHeadUser, 'deal-1', {
        managerId: 'new-manager',
      });

      expect(prisma.deal.update).toHaveBeenCalledWith({
        where: { id: 'deal-1' },
        data: { managerId: 'new-manager' },
      });
      expect(activityService.reassignManager).toHaveBeenCalledWith(
        expect.objectContaining({
          metadata: {
            fromManagerId: 'old-manager',
            toManagerId: 'new-manager',
            movedTaskCount: 0,
          },
        }),
      );
    });

    it("hands the previous manager's open tasks to the new one and tells them, after the change commits", async () => {
      const { service, prisma, tasksService, notifications } = buildBase();
      prisma.deal.findFirst.mockResolvedValue({
        id: 'deal-1',
        branchId: 'branch-1',
        managerId: 'old-manager',
        clientId: 'c1',
      });
      prisma.user.findFirst.mockResolvedValue({
        id: 'new-manager',
        roleId: 'role-sales-manager',
        isActive: true,
      });
      tasksService.handOverOpenTasks.mockResolvedValue([
        { id: 't1', title: 'Call' },
        { id: 't2', title: 'Confirm documents' },
      ]);

      await service.reassignManager(salesHeadUser, 'deal-1', {
        managerId: 'new-manager',
      });

      expect(tasksService.handOverOpenTasks).toHaveBeenCalledWith(
        prisma,
        expect.objectContaining({
          link: { dealId: 'deal-1' },
          fromUserId: 'old-manager',
          toUserId: 'new-manager',
        }),
      );
      expect(notifications.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'new-manager',
          type: 'DEAL_REASSIGNED',
          templateKey: 'dealReassigned',
          params: expect.objectContaining({ tasks: 2 }),
          entityId: 'deal-1',
        }),
      );
    });

    it('sends no notification when the deal stays with the same manager', async () => {
      const { service, prisma, notifications } = buildBase();
      prisma.deal.findFirst.mockResolvedValue({
        id: 'deal-1',
        branchId: 'branch-1',
        managerId: 'new-manager',
        clientId: 'c1',
      });
      prisma.user.findFirst.mockResolvedValue({
        id: 'new-manager',
        roleId: 'role-sales-manager',
        isActive: true,
      });

      await service.reassignManager(salesHeadUser, 'deal-1', {
        managerId: 'new-manager',
      });

      expect(notifications.create).not.toHaveBeenCalled();
    });
  });

  describe('bulkReassign (SH-5)', () => {
    const deals = [
      {
        id: 'd1',
        dealNumber: '2026-0001',
        managerId: 'm-old',
        branchId: 'branch-1',
        clientId: 'c1',
      },
      {
        id: 'd2',
        dealNumber: '2026-0002',
        managerId: 'm-new',
        branchId: 'branch-1',
        clientId: 'c2',
      },
    ];

    it("moves the deals the new manager doesn't hold yet, with their tasks, and sends one notification", async () => {
      const { service, prisma, tasksService, activityService, notifications } =
        buildBase();
      prisma.deal.findMany.mockResolvedValue(deals);
      prisma.user.findFirst.mockResolvedValue({ id: 'm-new' });
      tasksService.handOverOpenTasks.mockResolvedValue([
        { id: 't1' },
        { id: 't2' },
      ]);

      const result = await service.bulkReassign(
        salesHeadUser,
        ['d1', 'd2'],
        'm-new',
      );

      expect(prisma.deal.findMany.mock.calls[0][0].where).toEqual(
        expect.objectContaining({
          id: { in: ['d1', 'd2'] },
          companyId: 'company-1',
          branchId: 'branch-1',
        }),
      );
      expect(prisma.deal.update).toHaveBeenCalledTimes(1);
      expect(prisma.deal.update).toHaveBeenCalledWith({
        where: { id: 'd1' },
        data: { managerId: 'm-new' },
      });
      expect(activityService.reassignManager).toHaveBeenCalledTimes(1);
      expect(result).toEqual({ deals: 1, tasks: 2 });
      expect(notifications.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'm-new',
          templateKey: 'dealsReassigned',
          params: { deals: 1, byName: 'Manager', tasks: 2 },
        }),
      );
    });

    it("refuses a target who isn't an individual contributor on the branch, and moves nothing", async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findMany.mockResolvedValue(deals);
      prisma.user.findFirst.mockResolvedValue(null);

      await expect(
        service.bulkReassign(salesHeadUser, ['d1', 'd2'], 'finance-1'),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.deal.update).not.toHaveBeenCalled();
    });

    it("refuses when a deal is outside the caller's reach", async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findMany.mockResolvedValue(deals.slice(0, 1));
      await expect(
        service.bulkReassign(salesHeadUser, ['d1', 'other'], 'm-new'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('cancelDeal', () => {
    it('rejects cancelling a deal already in a finished state', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findFirst.mockResolvedValue({
        id: 'deal-1',
        status: DealStatus.COMPLETED,
      });
      await expect(
        service.cancelDeal(managerUser, 'deal-1', {} as any),
      ).rejects.toThrow();
    });

    it('withdraws a discount request still waiting on the cancelled reservation', async () => {
      const { service, prisma, notifications } = buildBase();
      prisma.deal.findFirst.mockResolvedValue({
        id: 'deal-1',
        status: DealStatus.RESERVED,
        unitId: 'unit-1',
        managerId: null,
        clientId: 'c1',
        dealNumber: '2026-0001',
      });
      prisma.deal.findUniqueOrThrow.mockResolvedValue({
        id: 'deal-1',
        discountApprovalStatus: DiscountApprovalStatus.PENDING,
      });

      await service.cancelDeal(managerUser, 'deal-1', {});

      expect(notifications.resolveForEntity).toHaveBeenCalledWith(
        expect.objectContaining({ templateKey: 'discountRequestWithdrawn' }),
      );
    });

    it('leaves notifications alone when no discount request was waiting', async () => {
      const { service, prisma, notifications } = buildBase();
      prisma.deal.findFirst.mockResolvedValue({
        id: 'deal-1',
        status: DealStatus.ACTIVE,
        unitId: 'unit-1',
        managerId: null,
        clientId: 'c1',
        dealNumber: '2026-0001',
      });

      await service.cancelDeal(managerUser, 'deal-1', {});

      expect(notifications.resolveForEntity).not.toHaveBeenCalled();
    });

    it("cancels the deal's open tasks in the same transaction and records how many (SH-3)", async () => {
      const { service, prisma, tasksService, activityService } = buildBase();
      prisma.deal.findFirst.mockResolvedValue({
        id: 'deal-1',
        companyId: 'company-1',
        status: DealStatus.RESERVED,
        unitId: 'unit-1',
        managerId: null,
        clientId: 'c1',
        dealNumber: '2026-0001',
      });
      tasksService.cancelOpenTasksForDeal.mockResolvedValue(2);

      await service.cancelDeal(salesHeadUser, 'deal-1', {
        reason: 'client backed out',
      });

      expect(tasksService.cancelOpenTasksForDeal).toHaveBeenCalledWith(prisma, {
        companyId: 'company-1',
        dealId: 'deal-1',
        actorId: 'head-1',
      });
      expect(activityService.cancelReservation).toHaveBeenCalledWith(
        expect.objectContaining({
          metadata: { reason: 'client backed out', tasksCancelled: 2 },
        }),
      );
    });

    it('releases the unit back to AVAILABLE', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findFirst.mockResolvedValue({
        id: 'deal-1',
        status: DealStatus.ACTIVE,
        unitId: 'unit-1',
        managerId: null,
        clientId: 'c1',
        dealNumber: '2026-0001',
      });

      await service.cancelDeal(managerUser, 'deal-1', {
        reason: 'client backed out',
      });

      expect(prisma.unit.update).toHaveBeenCalledWith({
        where: { id: 'unit-1' },
        data: { status: UnitStatus.AVAILABLE },
      });
    });

    it('soft-deletes only outstanding (PENDING/PARTIAL/OVERDUE) payment schedules', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findFirst.mockResolvedValue({
        id: 'deal-1',
        status: DealStatus.ACTIVE,
        unitId: 'unit-1',
        managerId: null,
        clientId: 'c1',
        dealNumber: '2026-0001',
      });

      await service.cancelDeal(managerUser, 'deal-1', {});

      expect(prisma.paymentSchedule.updateMany).toHaveBeenCalledWith({
        where: {
          dealId: 'deal-1',
          deletedAt: null,
          status: {
            in: [
              PaymentScheduleStatus.PENDING,
              PaymentScheduleStatus.PARTIAL,
              PaymentScheduleStatus.OVERDUE,
            ],
          },
        },
        data: { deletedAt: expect.any(Date) },
      });
    });

    it('records the cancellation reason and cancelledAt', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findFirst.mockResolvedValue({
        id: 'deal-1',
        status: DealStatus.RESERVED,
        unitId: 'unit-1',
        managerId: null,
        clientId: 'c1',
        dealNumber: '2026-0001',
      });

      await service.cancelDeal(managerUser, 'deal-1', {
        reason: 'client backed out',
      });

      expect(prisma.deal.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: DealStatus.CANCELLED,
            cancelReason: 'client backed out',
          }),
        }),
      );
    });

    it('asks Finance to refund whatever the cancelled deal still holds', async () => {
      const { service, prisma, moneyHeld } = buildBase();
      prisma.deal.findFirst.mockResolvedValue({
        id: 'deal-1',
        status: DealStatus.RESERVED,
        unitId: 'unit-1',
        managerId: null,
        clientId: 'c1',
        dealNumber: '2026-0001',
      });

      await service.cancelDeal(managerUser, 'deal-1', {});

      expect(moneyHeld.notifyIfHeld).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'deal-1' }),
      );
    });
  });

  describe('complete / tryCompleteWithinTransaction', () => {
    it('throws DealNotFoundException when eligibility checking is asked to throw and the deal is out of scope', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findFirst.mockResolvedValue(null);
      await expect(service.complete(managerUser, 'deal-1')).rejects.toThrow(
        DealNotFoundException,
      );
    });

    it('silently returns false (no throw) when called without throwOnIneligible and the deal is unpaid', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findFirst.mockResolvedValue({
        id: 'deal-1',
        status: DealStatus.ACTIVE,
        salePrice: new Prisma.Decimal(1000),
        unitId: 'unit-1',
        managerId: null,
        clientId: 'c1',
        dealNumber: '2026-0001',
        companyId: 'company-1',
      });
      prisma.payment.aggregate.mockResolvedValue({
        _sum: { amount: new Prisma.Decimal(0) },
      });

      const result = await service.tryCompleteWithinTransaction(
        prisma,
        managerUser,
        'deal-1',
        false,
      );
      expect(result).toBe(false);
      expect(prisma.deal.update).not.toHaveBeenCalled();
    });

    it('throws when throwOnIneligible is true and the deal is not fully paid', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findFirst.mockResolvedValue({
        id: 'deal-1',
        status: DealStatus.ACTIVE,
        salePrice: new Prisma.Decimal(1000),
        unitId: 'unit-1',
        managerId: null,
        clientId: 'c1',
        dealNumber: '2026-0001',
        companyId: 'company-1',
      });
      prisma.payment.aggregate.mockResolvedValue({
        _sum: { amount: new Prisma.Decimal(0) },
      });

      await expect(service.complete(managerUser, 'deal-1')).rejects.toThrow();
    });

    it('marks the deal COMPLETED and the unit SOLD once fully paid with every schedule PAID', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findFirst.mockResolvedValue({
        id: 'deal-1',
        status: DealStatus.ACTIVE,
        salePrice: new Prisma.Decimal(1000),
        unitId: 'unit-1',
        managerId: 'manager-1',
        clientId: 'c1',
        dealNumber: '2026-0001',
        companyId: 'company-1',
      });
      prisma.payment.aggregate.mockResolvedValue({
        _sum: { amount: new Prisma.Decimal(1000) },
      });
      prisma.paymentSchedule.findMany.mockResolvedValue([
        { status: PaymentScheduleStatus.PAID },
      ]);

      await service.complete(managerUser, 'deal-1');

      expect(prisma.deal.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { status: DealStatus.COMPLETED } }),
      );
      expect(prisma.unit.updateMany).toHaveBeenCalledWith({
        where: { id: 'unit-1', status: { not: UnitStatus.SOLD } },
        data: { status: UnitStatus.SOLD },
      });
    });

    // E2E-6: since signing marks the unit sold, completion usually finds it sold.
    it('does not log the unit as sold a second time on completion', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findFirst.mockResolvedValue({
        id: 'deal-1',
        status: DealStatus.ACTIVE,
        salePrice: new Prisma.Decimal(1000),
        unitId: 'unit-1',
        managerId: null,
        clientId: 'c1',
        dealNumber: '2026-0001',
        companyId: 'company-1',
      });
      prisma.payment.aggregate.mockResolvedValue({
        _sum: { amount: new Prisma.Decimal(1000) },
      });
      prisma.paymentSchedule.findMany.mockResolvedValue([
        { status: PaymentScheduleStatus.PAID },
      ]);
      prisma.unit.updateMany.mockResolvedValue({ count: 0 });

      await service.complete(managerUser, 'deal-1');

      expect(prisma.activity.create).not.toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ templateKey: 'unitMarkedSold' }),
        }),
      );
    });
  });

  describe('findAll / findOne', () => {
    it('scopes findAll to the branch for branch-scoped roles', async () => {
      const { service, prisma } = buildBase();
      await service.findAll(managerUser, {});

      expect(prisma.deal.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            companyId: 'company-1',
            branchId: 'branch-1',
          }),
        }),
      );
    });

    it('narrows findAll to pending discount requests on reservations, alongside the status filter', async () => {
      const { service, prisma } = buildBase();
      await service.findAll(managerUser, {
        attention: 'discount_pending',
        status: DealStatus.RESERVED,
      });

      const where = prisma.deal.findMany.mock.calls[0][0].where;
      expect(where.status).toBe(DealStatus.RESERVED);
      expect(where.AND).toEqual([
        expect.objectContaining({
          status: DealStatus.RESERVED,
          discountApprovalStatus: DiscountApprovalStatus.PENDING,
        }),
      ]);
    });

    it('narrows findAll to in-progress deals with an overdue installment', async () => {
      const { service, prisma } = buildBase();
      await service.findAll(managerUser, { attention: 'overdue_payments' });

      const where = prisma.deal.findMany.mock.calls[0][0].where;
      expect(where.AND).toEqual([
        expect.objectContaining({
          status: { in: ['RESERVED', 'CONTRACT_SIGNED', 'ACTIVE'] },
          paymentSchedules: { some: { deletedAt: null, status: 'OVERDUE' } },
        }),
      ]);
    });

    it('narrows findAll to reservations that run out within three days', async () => {
      const { service, prisma } = buildBase();
      await service.findAll(managerUser, {
        attention: 'expiring_reservations',
      });

      const [filter] = prisma.deal.findMany.mock.calls[0][0].where.AND;
      expect(filter).toMatchObject({
        deletedAt: null,
        status: DealStatus.RESERVED,
      });
      const daysAhead =
        (filter.reservationExpiresAt.lte.getTime() - Date.now()) / 86_400_000;
      expect(daysAhead).toBeCloseTo(3, 2);
    });

    it('adds what is overdue on each listed deal, and null where nothing is', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findMany.mockResolvedValue([
        { id: 'deal-1' },
        { id: 'deal-2' },
      ]);
      prisma.paymentSchedule.groupBy.mockResolvedValue([
        {
          dealId: 'deal-1',
          _sum: {
            amount: new Prisma.Decimal(3000),
            paidAmount: new Prisma.Decimal(1000),
          },
          _min: { dueDate: new Date('2026-09-01') },
          _count: { _all: 2 },
        },
      ]);

      const result = await service.findAll(managerUser, {});

      expect(prisma.paymentSchedule.groupBy.mock.calls[0][0].where).toEqual(
        expect.objectContaining({
          status: 'OVERDUE',
          dealId: { in: ['deal-1', 'deal-2'] },
        }),
      );
      expect(result.items).toEqual([
        expect.objectContaining({
          id: 'deal-1',
          overdue: {
            amount: 2000,
            installments: 2,
            since: new Date('2026-09-01'),
          },
        }),
        expect.objectContaining({ id: 'deal-2', overdue: null }),
      ]);
    });

    describe('findOne discountDecision (SH-1)', () => {
      const pendingDeal = (percent: number) => ({
        id: 'deal-1',
        companyId: 'company-1',
        branchId: 'branch-1',
        discountApprovalStatus: DiscountApprovalStatus.PENDING,
        requestedDiscountPercent: new Prisma.Decimal(percent),
      });

      function withPending(percent: number) {
        const base = buildBase();
        base.prisma.deal.findFirst.mockResolvedValue(pendingDeal(percent));
        base.prisma.payment.findMany = jest.fn().mockResolvedValue([]);
        base.prisma.user.findMany.mockImplementation(({ where }: any) =>
          Promise.resolve(
            where.roleId.in.includes('role-sales-head')
              ? [{ id: 'head-1', fullName: 'Nurlan Asanova' }]
              : [{ id: 'admin-1', fullName: 'Admin User' }],
          ),
        );
        return base;
      }

      it('lets a Sales Head decide a request within their own limit, and names them as the approver', async () => {
        const { service } = withPending(10);
        const result = await service.findOne(salesHeadUser, 'deal-1');
        expect(result.discountDecision).toEqual({
          canDecide: true,
          approvers: [{ id: 'head-1', fullName: 'Nurlan Asanova' }],
        });
      });

      it('tells a Sales Head a request above their limit is with the Company Admin', async () => {
        const { service } = withPending(20);
        const result = await service.findOne(salesHeadUser, 'deal-1');
        expect(result.discountDecision).toEqual({
          canDecide: false,
          approvers: [{ id: 'admin-1', fullName: 'Admin User' }],
        });
      });

      it('never lets the requester decide, whatever the percent', async () => {
        const { service } = withPending(3);
        const result = await service.findOne(managerUser, 'deal-1');
        expect(result.discountDecision?.canDecide).toBe(false);
      });

      it('is null when nothing is pending', async () => {
        const { service, prisma } = withPending(10);
        prisma.deal.findFirst.mockResolvedValue({
          ...pendingDeal(10),
          discountApprovalStatus: DiscountApprovalStatus.APPROVED,
        });
        const result = await service.findOne(salesHeadUser, 'deal-1');
        expect(result.discountDecision).toBeNull();
      });
    });

    it('findOne throws DealNotFoundException outside caller scope', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findFirst.mockResolvedValue(null);
      await expect(service.findOne(managerUser, 'missing')).rejects.toThrow(
        DealNotFoundException,
      );
    });
  });

  // E2E-7
  describe('discountApproversFor', () => {
    it("says a discount within the user's own limit needs no approval", async () => {
      const { service, prisma } = buildBase();
      const result = await service.discountApproversFor(
        managerUser,
        5,
        'client-1',
      );
      expect(result).toEqual({
        requiresApproval: false,
        limit: 5,
        approvers: [],
      });
      expect(prisma.user.findMany).not.toHaveBeenCalled();
    });

    it("names who decides a discount above it, for the client's branch", async () => {
      const { service, prisma } = buildBase();
      prisma.client.findFirst.mockResolvedValue({ branchId: 'branch-2' });
      prisma.user.findMany.mockResolvedValue([
        { id: 'head-2', fullName: 'Aibek Head' },
      ]);

      const result = await service.discountApproversFor(
        managerUser,
        7,
        'client-1',
      );

      expect(result).toEqual({
        requiresApproval: true,
        limit: 5,
        approvers: [{ id: 'head-2', fullName: 'Aibek Head' }],
      });
      expect(prisma.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ branchId: 'branch-2' }),
        }),
      );
    });
  });

  describe('generateDocument', () => {
    it('rejects a document type that cannot be generated on demand', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.findFirst.mockResolvedValue({ id: 'deal-1' });
      await expect(
        service.generateDocument(managerUser, 'deal-1', 'INVOICE' as any),
      ).rejects.toThrow(BadRequestException);
    });

    // E2E-5
    it('refuses the schedule annex until the deal has a schedule', async () => {
      const { service, prisma, documentGeneration } = buildBase();
      prisma.deal.findFirst.mockResolvedValue({ id: 'deal-1', clientId: 'c1' });
      prisma.paymentSchedule.count = jest.fn().mockResolvedValue(0);
      await expect(
        service.generateDocument(
          managerUser,
          'deal-1',
          DocumentType.PAYMENT_SCHEDULE,
        ),
      ).rejects.toThrow(BadRequestException);
      expect(documentGeneration.generateForDeal).not.toHaveBeenCalled();
    });

    it('generates the schedule annex once the deal has a schedule', async () => {
      const { service, prisma, documentGeneration } = buildBase();
      prisma.deal.findFirst.mockResolvedValue({ id: 'deal-1', clientId: 'c1' });
      prisma.paymentSchedule.count = jest.fn().mockResolvedValue(6);
      await service.generateDocument(
        managerUser,
        'deal-1',
        DocumentType.PAYMENT_SCHEDULE,
      );
      expect(documentGeneration.generateForDeal).toHaveBeenCalledWith(
        expect.objectContaining({
          dealId: 'deal-1',
          type: DocumentType.PAYMENT_SCHEDULE,
        }),
      );
    });
  });

  describe('getStatusSummary', () => {
    it('fills every DealStatus with a zero count when groupBy omits it', async () => {
      const { service, prisma } = buildBase();
      prisma.deal.groupBy.mockResolvedValue([
        { status: DealStatus.ACTIVE, _count: { _all: 4 } },
      ]);

      const summary = await service.getStatusSummary(adminUser);

      expect(summary).toEqual(
        Object.values(DealStatus).map((status) => ({
          status,
          count: status === DealStatus.ACTIVE ? 4 : 0,
        })),
      );
    });

    it('scopes branch-scoped roles to their own branch, ignoring a passed branchId', async () => {
      const { service, prisma } = buildBase();
      await service.getStatusSummary(managerUser, undefined, 'other-branch');

      expect(prisma.deal.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ branchId: 'branch-1' }),
        }),
      );
    });

    // SM-A1: `mine` backs the dashboard's self-scoped "deals by stage"
    // cards. It must stay opt-in and permission-gated, since this same
    // endpoint also backs the standalone Deals list page, which never
    // passes it and must stay whole-branch regardless of caller.
    it('does not scope by manager when mine is omitted, even for a caller with dashboard.my_performance', async () => {
      const { service, prisma } = buildBase();
      const selfScopedManager = {
        ...managerUser,
        permissions: ['dashboard.my_performance'],
      };
      await service.getStatusSummary(selfScopedManager);

      expect(prisma.deal.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.not.objectContaining({ managerId: expect.anything() }),
        }),
      );
    });

    it('scopes by manager when mine is true and the caller holds dashboard.my_performance', async () => {
      const { service, prisma } = buildBase();
      const selfScopedManager = {
        ...managerUser,
        permissions: ['dashboard.my_performance'],
      };
      await service.getStatusSummary(
        selfScopedManager,
        undefined,
        undefined,
        true,
      );

      expect(prisma.deal.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ managerId: 'manager-1' }),
        }),
      );
    });

    it('ignores mine: true for a caller without dashboard.my_performance', async () => {
      const { service, prisma } = buildBase();
      await service.getStatusSummary(adminUser, undefined, undefined, true);

      expect(prisma.deal.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.not.objectContaining({ managerId: expect.anything() }),
        }),
      );
    });
  });
});
