import { NotFoundException } from '@nestjs/common';
import { OutboundMessageService } from './outbound-message.service';
import {
  OutboundChannel,
  OutboundMessageStatus,
} from '@/generated/prisma/client';

const client = {
  id: 'client-1',
  fullName: 'Jane Client',
  whatsapp: null as string | null,
  phone: '+996700000000',
  email: null as string | null,
};

/** supported: the channels a real gateway is configured for. */
function build(supported: OutboundChannel[] = []) {
  const prisma = {
    outboundMessage: {
      create: jest
        .fn()
        .mockImplementation(({ data }) =>
          Promise.resolve({ id: 'msg-1', ...data }),
        ),
      update: jest
        .fn()
        .mockImplementation(({ data }) =>
          Promise.resolve({ id: 'msg-1', ...data }),
        ),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
    },
  };
  const provider = {
    supports: jest.fn((channel: OutboundChannel) =>
      supported.includes(channel),
    ),
    send: jest.fn().mockResolvedValue({ providerMessageId: 'provider-123' }),
  };

  const service = new OutboundMessageService(prisma as any, provider);
  return { service, prisma, provider };
}

const baseParams = {
  companyId: 'company-1',
  companyName: 'Acme Homes',
  companyLocale: 'ru-RU',
  companyCurrency: 'KGS',
  client,
  dealNumber: '2026-0001',
  scheduleId: 'schedule-1',
  scheduleAmount: 1200000,
  scheduleDueDate: new Date('2026-09-15'),
  templateKey: 'payment_due_soon',
};

describe('OutboundMessageService', () => {
  describe('sendReminder', () => {
    it('with no gateway, leaves it to the manager and never claims it was sent', async () => {
      const { service, provider, prisma } = build();

      await service.sendReminder({
        ...baseParams,
        client: { ...client, whatsapp: '+996700000099' },
      });

      expect(provider.send).not.toHaveBeenCalled();
      const data = prisma.outboundMessage.create.mock.calls[0][0].data;
      expect(data).toMatchObject({
        status: OutboundMessageStatus.AWAITING_MANAGER,
        channel: OutboundChannel.WHATSAPP,
      });
      expect(data.sentAt).toBeUndefined();
    });

    it('never falls back to SMS, which has no gateway', async () => {
      const { service, provider, prisma } = build([OutboundChannel.EMAIL]);

      await service.sendReminder(baseParams);

      expect(provider.send).not.toHaveBeenCalled();
      expect(prisma.outboundMessage.create.mock.calls[0][0].data.status).toBe(
        OutboundMessageStatus.AWAITING_MANAGER,
      );
    });

    it('emails a client with an address when email is configured', async () => {
      const { service, provider, prisma } = build([OutboundChannel.EMAIL]);

      await service.sendReminder({
        ...baseParams,
        client: { ...client, email: 'jane@example.test' },
      });

      expect(provider.send).toHaveBeenCalledWith(
        expect.objectContaining({
          channel: OutboundChannel.EMAIL,
          to: 'jane@example.test',
        }),
      );
      expect(prisma.outboundMessage.create.mock.calls[0][0].data).toMatchObject(
        {
          status: OutboundMessageStatus.SENT,
          providerMessageId: 'provider-123',
        },
      );
    });

    it('prefers WhatsApp once a WhatsApp gateway is configured', async () => {
      const { service, provider } = build([
        OutboundChannel.WHATSAPP,
        OutboundChannel.EMAIL,
      ]);

      await service.sendReminder({
        ...baseParams,
        client: {
          ...client,
          whatsapp: '+996700000099',
          email: 'jane@example.test',
        },
      });

      expect(provider.send).toHaveBeenCalledWith(
        expect.objectContaining({
          channel: OutboundChannel.WHATSAPP,
          to: '+996700000099',
          language: 'ru',
        }),
      );
    });

    it('keeps the text the gateway actually sent, when it used its own wording', async () => {
      const { service, provider, prisma } = build([OutboundChannel.WHATSAPP]);
      provider.send.mockResolvedValueOnce({
        providerMessageId: 'wamid-1',
        renderedBody: 'Approved template text',
      });

      await service.sendReminder({
        ...baseParams,
        client: { ...client, whatsapp: '+996700000099' },
      });

      expect(prisma.outboundMessage.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          status: OutboundMessageStatus.SENT,
          body: 'Approved template text',
          providerMessageId: 'wamid-1',
        }),
      });
    });

    it("hands a failed send to the manager, with the gateway's reason", async () => {
      const { service, provider, prisma } = build([OutboundChannel.EMAIL]);
      provider.send.mockRejectedValue(new Error('SMTP down'));

      await service.sendReminder({
        ...baseParams,
        client: { ...client, email: 'jane@example.test' },
      });

      expect(prisma.outboundMessage.create.mock.calls[0][0].data).toMatchObject(
        {
          status: OutboundMessageStatus.AWAITING_MANAGER,
          failureReason: 'SMTP down',
        },
      );
    });

    it("writes the text in the company's language, with its currency", async () => {
      const { service, prisma } = build();

      await service.sendReminder(baseParams);
      await service.sendReminder({ ...baseParams, companyLocale: 'ky-KG' });
      await service.sendReminder({
        ...baseParams,
        companyLocale: 'en-US',
        companyCurrency: 'USD',
        scheduleAmount: 500,
      });

      // Intl groups thousands with a non-breaking space.
      const [ru, ky, en] = prisma.outboundMessage.create.mock.calls.map(
        ([{ data }]) => data.body.replace(/\s/g, ' '),
      );
      expect(ru).toBe(
        'Здравствуйте, Jane Client! Напоминаем: 15.09.2026 наступает срок оплаты 1 200 000 сом по договору 2026-0001. — Acme Homes',
      );
      expect(ky).toContain('1 200 000 сом');
      expect(ky).toContain('келишими');
      expect(en).toBe(
        'Hi Jane Client, a payment of $500 for deal 2026-0001 is due on 09/15/2026. — Acme Homes',
      );
    });

    it('rejects an unknown template key', async () => {
      const { service } = build();
      await expect(
        service.sendReminder({ ...baseParams, templateKey: 'nope' }),
      ).rejects.toThrow(/nope/);
    });
  });

  describe('markSent', () => {
    const user = {
      id: 'manager-1',
      companyId: 'company-1',
      isBranchScoped: false,
    } as any;
    const waiting = {
      id: 'msg-1',
      status: OutboundMessageStatus.AWAITING_MANAGER,
      taskId: 'task-1',
      companyId: 'company-1',
      recipientClientId: 'client-1',
      paymentScheduleId: 'schedule-1',
      templateKey: 'payment_due_today',
      body: 'text',
    };

    it('records who sent a waiting reminder, how and when, and returns its task', async () => {
      const { service, prisma } = build();
      prisma.outboundMessage.findFirst.mockResolvedValue(waiting);

      const result = await service.markSent(
        user,
        'msg-1',
        OutboundChannel.WHATSAPP,
      );

      expect(prisma.outboundMessage.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'msg-1' },
          data: expect.objectContaining({
            status: OutboundMessageStatus.SENT,
            channel: OutboundChannel.WHATSAPP,
            sentById: 'manager-1',
          }),
        }),
      );
      expect(result.taskId).toBe('task-1');
    });

    it('keeps an emailed reminder as it was and records the call as another contact', async () => {
      const { service, prisma } = build();
      prisma.outboundMessage.findFirst.mockResolvedValue({
        ...waiting,
        status: OutboundMessageStatus.SENT,
      });

      await service.markSent(user, 'msg-1', OutboundChannel.PHONE_CALL);

      expect(prisma.outboundMessage.update).not.toHaveBeenCalled();
      expect(prisma.outboundMessage.create.mock.calls[0][0].data).toMatchObject(
        {
          channel: OutboundChannel.PHONE_CALL,
          status: OutboundMessageStatus.SENT,
          sentById: 'manager-1',
          paymentScheduleId: 'schedule-1',
        },
      );
    });

    it("only finds the caller's own company's reminders, and their branch's", async () => {
      const { service, prisma } = build();

      await expect(
        service.markSent(
          { ...user, isBranchScoped: true, branchId: 'branch-1' },
          'msg-x',
          OutboundChannel.OTHER,
        ),
      ).rejects.toThrow(NotFoundException);
      expect(
        prisma.outboundMessage.findFirst.mock.calls[0][0].where.AND[0],
      ).toEqual({
        companyId: 'company-1',
        paymentScheduleId: { not: null },
        paymentSchedule: { deal: { branchId: 'branch-1' } },
      });
    });
  });

  it('alreadySentToday reflects whether a matching message exists since midnight', async () => {
    const { service, prisma } = build();

    expect(
      await service.alreadySentToday('schedule-1', 'payment_due_soon'),
    ).toBe(false);
    prisma.outboundMessage.findFirst.mockResolvedValue({ id: 'msg-1' });
    expect(
      await service.alreadySentToday('schedule-1', 'payment_due_soon'),
    ).toBe(true);
  });

  it('skipStale marks waiting reminders skipped and returns their tasks', async () => {
    const { service, prisma } = build();
    prisma.outboundMessage.findMany.mockResolvedValue([
      { id: 'm1', taskId: 't1' },
      { id: 'm2', taskId: null },
    ]);

    expect(await service.skipStale({ paymentScheduleId: 's1' })).toEqual([
      't1',
    ]);
    expect(prisma.outboundMessage.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['m1', 'm2'] } },
      data: { status: OutboundMessageStatus.SKIPPED },
    });
  });
});
