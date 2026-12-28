import { BadRequestException, ForbiddenException } from '@nestjs/common';
import * as webpush from 'web-push';
import { isPushServiceUrl, pushPayload, PushService } from './push.service';

jest.mock('web-push', () => ({
  ...jest.requireActual<typeof webpush>('web-push'),
  sendNotification: jest.fn(),
}));
const sendNotification = jest.mocked(webpush.sendNotification);

const HOUR = 60 * 60 * 1000;
const ENDPOINT = 'https://web.push.apple.com/device-1';

const notification = {
  id: 'n1',
  companyId: 'company-1',
  userId: 'user-1',
  title: 'New task assigned to you',
  message: 'Call Aibek',
  templateKey: 'taskAssigned',
  params: { taskTitle: 'Call Aibek' },
  entityType: 'TASK',
  entityId: 'task-1',
} as any;

const device = (overrides: Record<string, unknown> = {}) => ({
  id: 'sub-1',
  endpoint: ENDPOINT,
  p256dh: 'p',
  auth: 'a',
  language: 'ru',
  lastSeenAt: new Date(),
  ...overrides,
});

function build(user: Record<string, unknown> | null = {}) {
  const keys = { id: 'default', ...webpush.generateVAPIDKeys() };
  const prisma = {
    user: {
      findUnique: jest.fn().mockResolvedValue(
        user && {
          isActive: true,
          sessionsValidFrom: new Date(Date.now() - 24 * HOUR),
          company: { currency: 'KGS', suspendedAt: null, deletedAt: null },
          pushSubscriptions: [device()],
          ...user,
        },
      ),
    },
    pushKey: {
      findUnique: jest.fn().mockResolvedValue(null),
      createMany: jest.fn().mockResolvedValue({ count: 1 }),
      findUniqueOrThrow: jest.fn().mockResolvedValue(keys),
    },
    pushSubscription: {
      upsert: jest.fn().mockResolvedValue({}),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
  };
  return { service: new PushService(prisma as any), prisma, keys };
}

describe('PushService', () => {
  beforeAll(() => {
    process.env.FRONTEND_URL = 'http://192.168.1.10,https://crm.example.kg';
  });
  beforeEach(() => {
    sendNotification.mockReset().mockResolvedValue({} as any);
  });

  describe('send', () => {
    it("reaches the user's device in its language", async () => {
      const { service, keys } = build();
      await service.send(notification);

      expect(sendNotification).toHaveBeenCalledTimes(1);
      const [subscription, payload, options] = sendNotification.mock.calls[0];
      expect(subscription).toEqual({
        endpoint: ENDPOINT,
        keys: { p256dh: 'p', auth: 'a' },
      });
      expect(JSON.parse(payload as string)).toMatchObject({
        id: 'n1',
        templateKey: 'taskAssigned',
        language: 'ru',
        currency: 'KGS',
      });
      expect(options?.vapidDetails).toEqual({
        subject: 'https://crm.example.kg',
        publicKey: keys.publicKey,
        privateKey: keys.privateKey,
      });
    });

    it.each([
      ['a deactivated user', { isActive: false }],
      ['a suspended company', { company: { suspendedAt: new Date() } }],
      ['a deleted company', { company: { deletedAt: new Date() } }],
      [
        'a device whose session was revoked since',
        {
          sessionsValidFrom: new Date(),
          pushSubscriptions: [
            device({ lastSeenAt: new Date(Date.now() - HOUR) }),
          ],
        },
      ],
      [
        'a device not opened for longer than a session lasts',
        {
          sessionsValidFrom: new Date(0),
          pushSubscriptions: [
            device({ lastSeenAt: new Date(Date.now() - 31 * 24 * HOUR) }),
          ],
        },
      ],
    ])('sends nothing to %s', async (_, user) => {
      const { service } = build(user);
      await service.send(notification);
      expect(sendNotification).not.toHaveBeenCalled();
    });

    it('forgets a device that is gone', async () => {
      const { service, prisma } = build();
      sendNotification.mockRejectedValue(
        new webpush.WebPushError('gone', 410, {}, '', ENDPOINT),
      );
      await service.send(notification);
      expect(prisma.pushSubscription.deleteMany).toHaveBeenCalledWith({
        where: { id: 'sub-1' },
      });
    });

    it('keeps the device and never rejects on any other failure', async () => {
      const { service, prisma } = build();
      sendNotification.mockRejectedValue(new Error('timeout'));
      await expect(service.send(notification)).resolves.toBeUndefined();
      expect(prisma.pushSubscription.deleteMany).not.toHaveBeenCalled();

      prisma.user.findUnique.mockRejectedValue(new Error('db down'));
      await expect(service.send(notification)).resolves.toBeUndefined();
    });
  });

  describe('subscribe', () => {
    const dto = {
      endpoint: ENDPOINT,
      keys: { p256dh: 'p', auth: 'a' },
      language: 'ru' as const,
    };

    it('moves a shared device to whoever signed in last', async () => {
      const { service, prisma } = build();
      await service.subscribe({ id: 'user-2' } as any, dto);
      const { where, update } = prisma.pushSubscription.upsert.mock.calls[0][0];
      expect(where).toEqual({ endpoint: ENDPOINT });
      expect(update).toMatchObject({ userId: 'user-2' });
    });

    it('is refused while viewing the app as someone else', async () => {
      const { service, prisma } = build();
      await expect(
        service.subscribe({ id: 'u', impersonation: {} } as any, dto),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.pushSubscription.upsert).not.toHaveBeenCalled();
    });

    it('refuses an address that is not a push service', async () => {
      const { service } = build();
      await expect(
        service.subscribe({ id: 'u' } as any, {
          ...dto,
          endpoint: 'https://192.168.1.1/admin',
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  it.each([
    ['https://fcm.googleapis.com/fcm/send/abc', true],
    ['https://web.push.apple.com/abc', true],
    ['https://updates.push.services.mozilla.com/wpush/v2/abc', true],
    ['https://wns2-par02p.notify.windows.com/w/?token=abc', true],
    ['http://fcm.googleapis.com/fcm/send/abc', false],
    ['https://fcm.googleapis.com:8443/abc', false],
    ['https://fcm.googleapis.com.evil.test/abc', false],
    ['https://user@db:5432/', false],
    ['nonsense', false],
  ])('isPushServiceUrl(%s) is %s', (url, expected) => {
    expect(isPushServiceUrl(url)).toBe(expected);
  });

  it('keeps an oversized notification within what push services take', () => {
    const payload = pushPayload(
      { ...notification, message: 'я'.repeat(5000) },
      { language: 'ru', currency: null },
    );
    expect(Buffer.byteLength(payload)).toBeLessThan(3500);
    expect(JSON.parse(payload)).toMatchObject({
      id: 'n1',
      entityId: 'task-1',
      templateKey: null,
    });
  });
});
