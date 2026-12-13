import { ForbiddenException } from '@nestjs/common';
import {
  DealStatus,
  PaymentMethod,
  PaymentScheduleStatus,
  PaymentType,
  Prisma,
} from '@/generated/prisma/client';
import { foreignCurrency, PaymentService } from './payment.service';
import { BadRequestException } from '@nestjs/common';
import { DealDomainService } from '../deal-domain.service';
import {
  DealNotFoundException,
  OffsetPaymentInvalidException,
  PaymentDateInFutureException,
  PaymentExceedsBalanceException,
  RefundExceedsPaidException,
} from '../../exceptions';

/**
 * Recording a payment/refund is where real money changes state: it must
 * reject overpayment/over-refund (delegated to DealDomainService, used here
 * for real rather than mocked), apply forward payments against outstanding
 * installments oldest-first, and never let a refund silently rewrite the
 * schedule.
 */
describe('PaymentService.create', () => {
  const user = {
    id: 'user-1',
    roleId: 'role-company-admin',
    roleName: 'Company Admin',
    companyId: 'company-1',
    branchId: null,
  } as any;

  function schedule(overrides: Record<string, unknown> = {}) {
    return {
      id: 'sch-1',
      order: 1,
      amount: new Prisma.Decimal(300),
      paidAmount: new Prisma.Decimal(0),
      status: PaymentScheduleStatus.PENDING,
      ...overrides,
    };
  }

  function build(opts: {
    deal?: Record<string, unknown> | null;
    totalPaid?: number;
    schedules?: ReturnType<typeof schedule>[];
  }) {
    const deal =
      opts.deal === null
        ? null
        : {
            id: 'deal-1',
            dealNumber: '2026-0001',
            status: DealStatus.ACTIVE,
            salePrice: new Prisma.Decimal(1000),
            managerId: 'manager-1',
            clientId: 'client-1',
            ...opts.deal,
          };

    const prisma = {
      deal: {
        findFirst: jest.fn().mockResolvedValue(deal),
        findUniqueOrThrow: jest.fn().mockResolvedValue(deal),
      },
      payment: {
        aggregate: jest.fn().mockResolvedValue({
          _sum: {
            amount:
              opts.totalPaid !== undefined
                ? new Prisma.Decimal(opts.totalPaid)
                : null,
          },
        }),
        create: jest.fn().mockResolvedValue({}),
      },
      paymentSchedule: {
        findMany: jest.fn().mockResolvedValue(opts.schedules ?? []),
        update: jest.fn().mockResolvedValue({}),
      },
      $transaction: jest.fn(async (fn: any) => fn(prisma)),
    };

    const mapper = { toDetails: jest.fn((d: unknown) => d) };
    const domain = new DealDomainService();
    const activityService = {
      paymentReceived: jest.fn().mockResolvedValue({}),
      paymentRefunded: jest.fn().mockResolvedValue({}),
    };
    const dealsService = {
      tryCompleteWithinTransaction: jest.fn().mockResolvedValue(undefined),
    };
    const notifications = { create: jest.fn().mockResolvedValue({}) };

    const receiptNumbers = { next: jest.fn().mockResolvedValue('R-2026-0042') };

    const service = new PaymentService(
      prisma,
      mapper as any,
      domain,
      activityService as any,
      dealsService as any,
      notifications as any,
      receiptNumbers,
    );
    return {
      service,
      prisma,
      activityService,
      dealsService,
      notifications,
      receiptNumbers,
    };
  }

  const paymentDto = (overrides: Record<string, unknown> = {}) =>
    ({
      amount: 200,
      paymentMethod: PaymentMethod.CASH,
      paymentType: PaymentType.DEPOSIT,
      paidAt: '2026-01-01T00:00:00.000Z',
      ...overrides,
    }) as any;

  it('rejects when the acting user has no company', async () => {
    const { service } = build({});
    await expect(
      service.create({ ...user, companyId: null }, 'deal-1', paymentDto()),
    ).rejects.toThrow(ForbiddenException);
  });

  it('throws DealNotFoundException when the deal is missing or out of scope', async () => {
    const { service } = build({ deal: null });
    await expect(service.create(user, 'deal-1', paymentDto())).rejects.toThrow(
      DealNotFoundException,
    );
  });

  it.each([DealStatus.RESERVED, DealStatus.CONTRACT_SIGNED])(
    'accepts money on a %s deal before activation, outside any schedule and without completing it',
    async (status) => {
      const { service, prisma, dealsService } = build({
        deal: { status },
        totalPaid: 0,
      });

      await service.create(user, 'deal-1', paymentDto({ amount: 500 }));

      expect(prisma.payment.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ amount: new Prisma.Decimal(500) }),
        }),
      );
      expect(prisma.paymentSchedule.update).not.toHaveBeenCalled();
      expect(dealsService.tryCompleteWithinTransaction).toHaveBeenCalled(); // a no-op until ACTIVE
    },
  );

  it('still refuses money on a completed deal', async () => {
    const { service, prisma } = build({
      deal: { status: DealStatus.COMPLETED },
      totalPaid: 1000,
    });

    await expect(
      service.create(user, 'deal-1', paymentDto({ amount: 1 })),
    ).rejects.toThrow();
    expect(prisma.payment.create).not.toHaveBeenCalled();
  });

  it.each([DealStatus.CANCELLED, DealStatus.EXPIRED, DealStatus.RESERVED])(
    'records a refund of the deposit on a %s deal, without touching a schedule or completing it',
    async (status) => {
      const { service, prisma, dealsService, activityService } = build({
        deal: { status },
        totalPaid: 500,
      });

      await service.create(
        user,
        'deal-1',
        paymentDto({ amount: 500, paymentType: PaymentType.REFUND }),
      );

      expect(prisma.payment.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ amount: new Prisma.Decimal(-500) }),
        }),
      );
      expect(activityService.paymentRefunded).toHaveBeenCalled();
      expect(prisma.paymentSchedule.update).not.toHaveBeenCalled();
      expect(dealsService.tryCompleteWithinTransaction).not.toHaveBeenCalled();
    },
  );

  it('rejects a forward payment on a cancelled deal', async () => {
    const { service, prisma } = build({
      deal: { status: DealStatus.CANCELLED },
      totalPaid: 500,
    });

    await expect(
      service.create(
        user,
        'deal-1',
        paymentDto({ paymentType: PaymentType.INSTALLMENT }),
      ),
    ).rejects.toThrow();
    expect(prisma.payment.create).not.toHaveBeenCalled();
  });

  it('rejects a refund on a completed deal', async () => {
    const { service } = build({
      deal: { status: DealStatus.COMPLETED },
      totalPaid: 1000,
    });

    await expect(
      service.create(
        user,
        'deal-1',
        paymentDto({ amount: 100, paymentType: PaymentType.REFUND }),
      ),
    ).rejects.toThrow();
  });

  it('refunds what a completed deal holds beyond its price, and no more', async () => {
    const { service, prisma } = build({
      deal: { status: DealStatus.COMPLETED },
      totalPaid: 1200,
    });
    await service.create(
      user,
      'deal-1',
      paymentDto({ amount: 200, paymentType: PaymentType.REFUND }),
    );
    expect(Number(prisma.payment.create.mock.calls[0][0].data.amount)).toBe(
      -200,
    );

    const again = build({
      deal: { status: DealStatus.COMPLETED },
      totalPaid: 1200,
    });
    await expect(
      again.service.create(
        user,
        'deal-1',
        paymentDto({ amount: 300, paymentType: PaymentType.REFUND }),
      ),
    ).rejects.toThrow();
  });

  it('rejects a payment that would overpay the deal balance', async () => {
    const { service } = build({ totalPaid: 900 });
    await expect(
      service.create(user, 'deal-1', paymentDto({ amount: 200 })),
    ).rejects.toThrow(PaymentExceedsBalanceException);
  });

  it('rejects a refund larger than what has actually been paid', async () => {
    const { service } = build({ totalPaid: 100 });
    await expect(
      service.create(
        user,
        'deal-1',
        paymentDto({ amount: 200, paymentType: PaymentType.REFUND }),
      ),
    ).rejects.toThrow(RefundExceedsPaidException);
  });

  it('stores a forward payment as a positive signed amount', async () => {
    const { service, prisma } = build({ totalPaid: 0 });
    await service.create(user, 'deal-1', paymentDto({ amount: 200 }));

    expect(prisma.payment.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        amount: expect.objectContaining({ s: 1 }),
      }),
    });
    const created = (prisma.payment.create as jest.Mock).mock.calls[0][0].data
      .amount as Prisma.Decimal;
    expect(created.toString()).toBe('200');
  });

  it('stores a translatable notice for the manager: amount, company currency, refund or not', async () => {
    const { service, notifications } = build({ totalPaid: 300 });
    const kgsUser = {
      ...user,
      company: {
        id: 'company-1',
        name: 'C',
        currency: 'KGS',
        locale: null,
        timezone: null,
      },
    };

    await service.create(kgsUser, 'deal-1', paymentDto({ amount: 200 }));
    await service.create(
      kgsUser,
      'deal-1',
      paymentDto({ amount: 50, paymentType: PaymentType.REFUND }),
    );

    const [payment, refund] = notifications.create.mock.calls.map(
      (call) => call[0],
    );
    expect(payment).toMatchObject({
      templateKey: 'paymentReceived',
      params: { amount: 200, currency: 'KGS' },
      message: '200.00 KGS',
    });
    expect(refund).toMatchObject({
      templateKey: 'refundIssued',
      params: { amount: 50, currency: 'KGS' },
    });
  });

  it('stores a refund as a negated (negative) signed amount', async () => {
    const { service, prisma } = build({ totalPaid: 300 });
    await service.create(
      user,
      'deal-1',
      paymentDto({ amount: 200, paymentType: PaymentType.REFUND }),
    );

    const created = (prisma.payment.create as jest.Mock).mock.calls[0][0].data
      .amount as Prisma.Decimal;
    expect(created.toString()).toBe('-200');
  });

  it('applies a forward payment against outstanding installments oldest-first, filling one before moving to the next', async () => {
    const { service, prisma } = build({
      totalPaid: 0,
      schedules: [
        schedule({
          id: 'sch-1',
          order: 1,
          amount: new Prisma.Decimal(300),
          paidAmount: new Prisma.Decimal(0),
        }),
        schedule({
          id: 'sch-2',
          order: 2,
          amount: new Prisma.Decimal(300),
          paidAmount: new Prisma.Decimal(0),
        }),
      ],
    });

    await service.create(user, 'deal-1', paymentDto({ amount: 400 }));

    const updateCalls = (prisma.paymentSchedule.update as jest.Mock).mock.calls;
    expect(updateCalls).toHaveLength(2);
    expect(updateCalls[0][0]).toEqual({
      where: { id: 'sch-1' },
      data: {
        paidAmount: new Prisma.Decimal(300),
        status: PaymentScheduleStatus.PAID,
      },
    });
    expect(updateCalls[1][0]).toEqual({
      where: { id: 'sch-2' },
      data: {
        paidAmount: new Prisma.Decimal(100),
        status: PaymentScheduleStatus.PARTIAL,
      },
    });
  });

  it('stops applying once the payment is exhausted, leaving later installments untouched', async () => {
    const { service, prisma } = build({
      totalPaid: 0,
      schedules: [
        schedule({
          id: 'sch-1',
          order: 1,
          amount: new Prisma.Decimal(300),
          paidAmount: new Prisma.Decimal(0),
        }),
        schedule({
          id: 'sch-2',
          order: 2,
          amount: new Prisma.Decimal(300),
          paidAmount: new Prisma.Decimal(0),
        }),
      ],
    });

    await service.create(user, 'deal-1', paymentDto({ amount: 100 }));

    const updateCalls = (prisma.paymentSchedule.update as jest.Mock).mock.calls;
    expect(updateCalls).toHaveLength(1);
    expect(updateCalls[0][0]).toEqual({
      where: { id: 'sch-1' },
      data: {
        paidAmount: new Prisma.Decimal(100),
        status: PaymentScheduleStatus.PARTIAL,
      },
    });
  });

  it('refuses a payment dated after today, before touching the deal', async () => {
    const { service, prisma } = build({ totalPaid: 0 });
    const tomorrow = new Date(
      Date.now() + 2 * 24 * 60 * 60 * 1000,
    ).toISOString();

    await expect(
      service.create(user, 'deal-1', paymentDto({ paidAt: tomorrow })),
    ).rejects.toBeInstanceOf(PaymentDateInFutureException);
    expect(prisma.payment.create).not.toHaveBeenCalled();
  });

  it('accepts a payment dated today', async () => {
    const { service, prisma } = build({ totalPaid: 0 });

    await service.create(
      user,
      'deal-1',
      paymentDto({ paidAt: new Date().toISOString() }),
    );

    expect(prisma.payment.create).toHaveBeenCalled();
  });

  it('keeps a part-paid overdue installment OVERDUE, so the remainder still counts as overdue', async () => {
    const { service, prisma } = build({
      totalPaid: 0,
      schedules: [
        schedule({ id: 'sch-1', status: PaymentScheduleStatus.OVERDUE }),
        schedule({ id: 'sch-2', order: 2 }),
      ],
    });

    await service.create(user, 'deal-1', paymentDto({ amount: 100 }));

    expect(
      (prisma.paymentSchedule.update as jest.Mock).mock.calls[0][0],
    ).toEqual({
      where: { id: 'sch-1' },
      data: {
        paidAmount: new Prisma.Decimal(100),
        status: PaymentScheduleStatus.OVERDUE,
      },
    });
  });

  it('marks an overdue installment PAID once it is covered in full', async () => {
    const { service, prisma } = build({
      totalPaid: 0,
      schedules: [
        schedule({ id: 'sch-1', status: PaymentScheduleStatus.OVERDUE }),
      ],
    });

    await service.create(user, 'deal-1', paymentDto({ amount: 300 }));

    expect(
      (prisma.paymentSchedule.update as jest.Mock).mock.calls[0][0],
    ).toEqual({
      where: { id: 'sch-1' },
      data: {
        paidAmount: new Prisma.Decimal(300),
        status: PaymentScheduleStatus.PAID,
      },
    });
  });

  it("gives incoming money a receipt number, inside the payment's transaction", async () => {
    const { service, prisma, receiptNumbers } = build({ totalPaid: 0 });

    await service.create(
      user,
      'deal-1',
      paymentDto({ paymentType: PaymentType.INSTALLMENT }),
    );

    expect(receiptNumbers.next).toHaveBeenCalledWith(prisma, 'company-1');
    expect(prisma.payment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ receiptNumber: 'R-2026-0042' }),
      }),
    );
  });

  it('gives a refund no receipt number', async () => {
    const { service, prisma, receiptNumbers } = build({ totalPaid: 300 });

    await service.create(
      user,
      'deal-1',
      paymentDto({ amount: 100, paymentType: PaymentType.REFUND }),
    );

    expect(receiptNumbers.next).not.toHaveBeenCalled();
    expect(prisma.payment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ receiptNumber: null }),
      }),
    );
  });

  it('never touches payment-schedule rows for a refund', async () => {
    const { service, prisma } = build({
      totalPaid: 300,
      schedules: [schedule()],
    });

    await service.create(
      user,
      'deal-1',
      paymentDto({ amount: 100, paymentType: PaymentType.REFUND }),
    );

    expect(prisma.paymentSchedule.update).not.toHaveBeenCalled();
  });

  it('logs a refund activity and never attempts deal completion on a refund', async () => {
    const { service, activityService, dealsService } = build({
      totalPaid: 300,
    });
    await service.create(
      user,
      'deal-1',
      paymentDto({ amount: 100, paymentType: PaymentType.REFUND }),
    );

    expect(activityService.paymentRefunded).toHaveBeenCalled();
    expect(activityService.paymentReceived).not.toHaveBeenCalled();
    expect(dealsService.tryCompleteWithinTransaction).not.toHaveBeenCalled();
  });

  it('logs a payment-received activity and attempts deal completion on a forward payment', async () => {
    const { service, activityService, dealsService } = build({ totalPaid: 0 });
    await service.create(user, 'deal-1', paymentDto({ amount: 200 }));

    expect(activityService.paymentReceived).toHaveBeenCalled();
    expect(activityService.paymentRefunded).not.toHaveBeenCalled();
    expect(dealsService.tryCompleteWithinTransaction).toHaveBeenCalled();
  });

  it('notifies the deal manager when one is assigned', async () => {
    const { service, notifications } = build({
      totalPaid: 0,
      deal: { managerId: 'manager-1' },
    });
    await service.create(user, 'deal-1', paymentDto({ amount: 200 }));

    expect(notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'manager-1', entityId: 'deal-1' }),
    );
  });

  it('skips the notification when the deal has no manager', async () => {
    const { service, notifications } = build({
      totalPaid: 0,
      deal: { managerId: null },
    });
    await service.create(user, 'deal-1', paymentDto({ amount: 200 }));

    expect(notifications.create).not.toHaveBeenCalled();
  });

  it('scopes the deal lookup to the requesting branch for branch-scoped roles', async () => {
    const branchUser = {
      id: 'u2',
      roleId: 'role-sales-manager',
      roleName: 'Sales Manager',
      isBranchScoped: true,
      companyId: 'company-1',
      branchId: 'branch-9',
    } as any;
    const { service, prisma } = build({ totalPaid: 0 });
    await service.create(branchUser, 'deal-1', paymentDto({ amount: 100 }));

    expect(prisma.deal.findFirst).toHaveBeenCalledWith({
      where: { id: 'deal-1', companyId: 'company-1', branchId: 'branch-9' },
    });
  });

  describe('as a set-off (barter)', () => {
    const offset = (extra: Record<string, unknown> = {}) =>
      paymentDto({
        paymentMethod: PaymentMethod.OFFSET,
        paymentType: PaymentType.INSTALLMENT,
        note: 'Plastering of block B, act No. 14',
        ...extra,
      });

    it('pays the debt down and the schedule with it, but gets no receipt', async () => {
      const { service, prisma, receiptNumbers } = build({
        totalPaid: 0,
        schedules: [schedule()],
      });
      await service.create(user, 'deal-1', offset({ amount: 300 }));
      expect(receiptNumbers.next).not.toHaveBeenCalled();
      const data = prisma.payment.create.mock.calls[0][0].data;
      expect(data).toMatchObject({
        paymentMethod: PaymentMethod.OFFSET,
        receiptNumber: null,
      });
      expect(Number(data.amount)).toBe(300);
      expect(prisma.paymentSchedule.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: PaymentScheduleStatus.PAID,
          }),
        }),
      );
    });

    it('needs a note saying what was taken', async () => {
      const { service, prisma } = build({ totalPaid: 0 });
      await expect(
        service.create(user, 'deal-1', offset({ note: '  ' })),
      ).rejects.toBeInstanceOf(OffsetPaymentInvalidException);
      expect(prisma.payment.create).not.toHaveBeenCalled();
    });

    it('has no foreign amount', async () => {
      const { service } = build({ totalPaid: 0 });
      await expect(
        service.create(
          { ...user, company: { currency: 'USD' } },
          'deal-1',
          offset({ receivedCurrency: 'KGS', receivedAmount: 17500 }),
        ),
      ).rejects.toBeInstanceOf(OffsetPaymentInvalidException);
    });
  });

  describe('in another currency (FX)', () => {
    const usdUser = { ...user, company: { currency: 'USD' } };

    it('credits the company-currency amount and keeps what was handed over', async () => {
      const { service, prisma, activityService } = build({ totalPaid: 0 });
      await service.create(
        usdUser,
        'deal-1',
        paymentDto({ receivedCurrency: 'KGS', receivedAmount: 17500 }),
      );
      const data = prisma.payment.create.mock.calls[0][0].data;
      expect(Number(data.amount)).toBe(200);
      expect(data.receivedCurrency).toBe('KGS');
      expect(Number(data.receivedAmount)).toBe(17500);
      expect(Number(data.exchangeRate)).toBe(87.5);
      expect(
        activityService.paymentReceived.mock.calls[0][0].metadata,
      ).toMatchObject({ receivedCurrency: 'KGS', receivedAmount: 17500 });
    });

    it('signs the received amount of a refund like the amount', async () => {
      const { service, prisma } = build({ totalPaid: 500 });
      await service.create(
        usdUser,
        'deal-1',
        paymentDto({
          paymentType: PaymentType.REFUND,
          receivedCurrency: 'KGS',
          receivedAmount: 17600,
        }),
      );
      const data = prisma.payment.create.mock.calls[0][0].data;
      expect(Number(data.amount)).toBe(-200);
      expect(Number(data.receivedAmount)).toBe(-17600);
      expect(Number(data.exchangeRate)).toBe(88);
    });

    it('leaves a plain payment without FX fields', async () => {
      const { service, prisma } = build({ totalPaid: 0 });
      await service.create(usdUser, 'deal-1', paymentDto());
      const data = prisma.payment.create.mock.calls[0][0].data;
      expect(data.receivedCurrency).toBeUndefined();
      expect(data.exchangeRate).toBeUndefined();
    });

    it('rejects half an FX pair, the company currency and unknown codes', () => {
      expect(() => foreignCurrency({ receivedCurrency: 'KGS' }, 'USD')).toThrow(
        BadRequestException,
      );
      expect(() =>
        foreignCurrency({ receivedCurrency: 'USD', receivedAmount: 1 }, 'usd'),
      ).toThrow(/company currency/);
      expect(() =>
        foreignCurrency({ receivedCurrency: 'XYZ1', receivedAmount: 1 }, 'USD'),
      ).toThrow(/Unknown currency/);
      expect(foreignCurrency({}, 'USD')).toBeNull();
    });
  });
});
