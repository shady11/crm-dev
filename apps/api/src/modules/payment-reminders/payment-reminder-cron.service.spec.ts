import { PaymentReminderCronService } from './payment-reminder-cron.service';
import {
  NotificationEntityType,
  PaymentScheduleStatus,
} from '@/generated/prisma/client';

function daysFromToday(offset: number): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + offset);
  return d;
}

function scheduleRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'schedule-1',
    dueDate: daysFromToday(0),
    amount: 500,
    status: PaymentScheduleStatus.PENDING,
    deal: {
      id: 'deal-1',
      dealNumber: '2026-0001',
      companyId: 'company-1',
      clientId: 'client-1',
      managerId: 'manager-1',
      branchId: 'branch-1',
      client: {
        id: 'client-1',
        fullName: 'Jane Client',
        whatsapp: null,
        phone: '+996700000000',
        email: null,
      },
      company: { name: 'Acme Homes', locale: 'ru-RU', currency: 'KGS' },
    },
    ...overrides,
  };
}

function build(schedules: ReturnType<typeof scheduleRow>[]) {
  const prisma = {
    paymentSchedule: {
      findMany: jest.fn().mockResolvedValue(schedules),
      update: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    user: {
      findMany: jest.fn().mockResolvedValue([]),
    },
    notification: {
      findFirst: jest.fn().mockResolvedValue(null),
    },
    outboundMessage: {
      findMany: jest.fn().mockResolvedValue([]),
      update: jest.fn().mockResolvedValue({}),
    },
  };
  const outboundMessages = {
    alreadySentToday: jest.fn().mockResolvedValue(false),
    sendReminder: jest.fn().mockResolvedValue({ id: 'msg-1' }),
    skipStale: jest.fn().mockResolvedValue([]),
  };
  const tasks = {
    createAutomated: jest.fn().mockResolvedValue({ id: 'task-1' }),
    closeAutomatedTasks: jest.fn().mockResolvedValue(0),
  };
  const notifications = {
    create: jest.fn().mockResolvedValue({}),
  };

  const rbacService = {
    findRoleIdsWithPermission: jest.fn().mockResolvedValue(['role-sales-head']),
  };
  const service = new PaymentReminderCronService(
    prisma as any,
    outboundMessages as any,
    notifications as any,
    rbacService as any,
    tasks as any,
  );
  return { service, prisma, outboundMessages, notifications, tasks };
}

describe('PaymentReminderCronService', () => {
  it('marks unpaid installments due before today as OVERDUE, apart from the 8 AM run', async () => {
    jest.useFakeTimers({ now: new Date('2026-11-20T01:30:00') });
    try {
      const { service, prisma } = build([]);
      await service.markOverdue();

      const args = prisma.paymentSchedule.updateMany.mock.calls[0][0];
      expect(args.data).toEqual({ status: PaymentScheduleStatus.OVERDUE });
      expect(args.where.status).toEqual({
        in: [PaymentScheduleStatus.PENDING, PaymentScheduleStatus.PARTIAL],
      });
      expect(args.where.dueDate).toEqual({
        lt: new Date('2026-11-20T00:00:00'),
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it('does not let a failed overdue sweep stop startup', async () => {
    const { service, prisma } = build([]);
    prisma.paymentSchedule.updateMany.mockRejectedValue(new Error('db down'));

    await expect(service.onApplicationBootstrap()).resolves.toBeUndefined();
  });

  it('flips a schedule to OVERDUE once its due date has passed, even off the reminder timeline', async () => {
    const { service, prisma } = build([
      scheduleRow({ dueDate: daysFromToday(-5) }),
    ]);

    await service.runDailyReminders();

    expect(prisma.paymentSchedule.update).toHaveBeenCalledWith({
      where: { id: 'schedule-1' },
      data: { status: PaymentScheduleStatus.OVERDUE },
    });
  });

  it('loads OVERDUE installments, so the later escalation stages can reach them', async () => {
    const { service, prisma } = build([]);

    await service.runDailyReminders();

    const [[findManyArgs]] = prisma.paymentSchedule.findMany.mock.calls as [
      [{ where: { status: { in: PaymentScheduleStatus[] } } }],
    ];
    expect(findManyArgs.where.status.in).toEqual(
      expect.arrayContaining([
        PaymentScheduleStatus.PENDING,
        PaymentScheduleStatus.PARTIAL,
        PaymentScheduleStatus.OVERDUE,
      ]),
    );
  });

  it('does not re-flip a schedule already marked OVERDUE', async () => {
    const { service, prisma } = build([
      scheduleRow({
        dueDate: daysFromToday(-5),
        status: PaymentScheduleStatus.OVERDUE,
      }),
    ]);

    await service.runDailyReminders();

    expect(prisma.paymentSchedule.update).not.toHaveBeenCalled();
  });

  it('sends a reminder and notifies the manager on an exact escalation day', async () => {
    const { service, outboundMessages, notifications } = build([
      scheduleRow({ dueDate: daysFromToday(0) }),
    ]);

    await service.runDailyReminders();

    expect(outboundMessages.sendReminder).toHaveBeenCalledWith(
      expect.objectContaining({
        templateKey: 'payment_due_today',
        scheduleId: 'schedule-1',
      }),
    );
    expect(notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'manager-1',
        entityType: NotificationEntityType.PAYMENT_SCHEDULE,
        entityId: 'schedule-1',
      }),
    );
  });

  it('does nothing for a day that is not on the reminder timeline', async () => {
    const { service, outboundMessages, notifications } = build([
      scheduleRow({ dueDate: daysFromToday(2) }),
    ]);

    await service.runDailyReminders();

    expect(outboundMessages.sendReminder).not.toHaveBeenCalled();
    expect(notifications.create).not.toHaveBeenCalled();
  });

  it('skips both the client reminder and the manager notification when already sent today', async () => {
    const { service, outboundMessages, notifications } = build([
      scheduleRow({ dueDate: daysFromToday(0) }),
    ]);
    outboundMessages.alreadySentToday.mockResolvedValue(true);

    await service.runDailyReminders();

    expect(outboundMessages.sendReminder).not.toHaveBeenCalled();
    expect(notifications.create).not.toHaveBeenCalled();
  });

  it('skips the manager notification if one already fired in the last 24h', async () => {
    const { service, notifications, prisma } = build([
      scheduleRow({ dueDate: daysFromToday(0) }),
    ]);
    prisma.notification.findFirst.mockResolvedValue({ id: 'existing' });

    await service.runDailyReminders();

    expect(notifications.create).not.toHaveBeenCalled();
  });

  it('additionally notifies the branch sales head at the 30-day overdue escalation', async () => {
    const { service, prisma, notifications } = build([
      scheduleRow({
        dueDate: daysFromToday(-30),
        status: PaymentScheduleStatus.OVERDUE,
      }),
    ]);
    prisma.user.findMany.mockResolvedValue([{ id: 'sales-head-1' }]);

    await service.runDailyReminders();

    const [[findManyArgs]] = prisma.user.findMany.mock.calls as [
      [{ where: Record<string, unknown> }],
    ];
    expect(findManyArgs.where).toMatchObject({
      branchId: 'branch-1',
      roleId: { in: ['role-sales-head'] },
      isActive: true,
    });
    expect(notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'sales-head-1' }),
    );
    expect(notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'manager-1' }),
    );
  });

  it('does not notify a sales head for an earlier escalation stage', async () => {
    const { service, prisma } = build([
      scheduleRow({ dueDate: daysFromToday(0) }),
    ]);

    await service.runDailyReminders();

    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });

  it("gives the manager a task to send it, linked to the message, in the company's language", async () => {
    const { service, outboundMessages, tasks, prisma } = build([
      scheduleRow({ dueDate: daysFromToday(-1) }),
    ]);

    await service.runDailyReminders();

    expect(outboundMessages.sendReminder).toHaveBeenCalledWith(
      expect.objectContaining({
        companyLocale: 'ru-RU',
        companyCurrency: 'KGS',
      }),
    );
    expect(tasks.createAutomated).toHaveBeenCalledWith(
      expect.objectContaining({
        assignedToId: 'manager-1',
        // No "new task" notification on top of the reminder's own.
        actorId: 'manager-1',
        dealId: 'deal-1',
        clientId: 'client-1',
        priority: 'HIGH',
        text: expect.objectContaining({ templateKey: 'paymentReminder' }),
      }),
    );
    expect(prisma.outboundMessage.update).toHaveBeenCalledWith({
      where: { id: 'msg-1' },
      data: { taskId: 'task-1' },
    });
  });

  it("closes the installment's earlier reminder task when a later stage replaces it", async () => {
    const { service, outboundMessages, tasks, prisma } = build([
      scheduleRow({ dueDate: daysFromToday(-7) }),
    ]);
    prisma.outboundMessage.findMany.mockResolvedValue([{ taskId: 'task-old' }]);

    await service.runDailyReminders();

    expect(outboundMessages.skipStale).toHaveBeenCalledWith({
      paymentScheduleId: 'schedule-1',
    });
    expect(tasks.closeAutomatedTasks).toHaveBeenCalledWith(
      expect.objectContaining({ taskIds: ['task-old'], status: 'CANCELLED' }),
    );
  });

  it('drops reminders nobody sent once their installment is paid', async () => {
    const { service, outboundMessages, tasks } = build([]);
    outboundMessages.skipStale.mockResolvedValueOnce(['task-paid']);

    await service.runDailyReminders();

    expect(tasks.closeAutomatedTasks).toHaveBeenCalledWith(
      expect.objectContaining({ taskIds: ['task-paid'], status: 'CANCELLED' }),
    );
  });

  it('makes no task for a deal without a manager; the reminder still waits in the list', async () => {
    const row = scheduleRow();
    const { service, tasks, outboundMessages } = build([
      { ...row, deal: { ...row.deal, managerId: null } } as any,
    ]);

    await service.runDailyReminders();

    expect(outboundMessages.sendReminder).toHaveBeenCalled();
    expect(tasks.createAutomated).not.toHaveBeenCalled();
  });
});
