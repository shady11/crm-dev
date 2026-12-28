import { ForbiddenException } from '@nestjs/common';
import {
  NotificationEntityType,
  NotificationType,
} from '@/generated/prisma/client';
import { AuthUser } from '@/common/types/auth-user.type';
import { NotificationsService } from './notifications.service';

/**
 * NotificationsService is a thin persistence layer over a realtime push —
 * every mutation that changes what's unread must push a fresh
 * "notification:unread-count" over the gateway to the affected user, and
 * every read is scoped to the caller's own company+userId so one user can
 * never see or mark another's notifications.
 */
describe('NotificationsService', () => {
  const user: AuthUser = {
    id: 'user-1',
    email: 'user@crm.dev',
    name: 'User',
    roleId: 'role-sales-manager',
    roleName: 'Sales Manager',
    companyId: 'company-1',
    company: null,
    branchId: 'branch-1',
    branch: null,
  };

  function build(opts: { unreadCount?: number } = {}) {
    const prisma = {
      notification: {
        create: jest
          .fn()
          .mockImplementation(({ data }) =>
            Promise.resolve({ id: 'notif-1', isRead: false, ...data }),
          ),
        count: jest.fn().mockResolvedValue(opts.unreadCount ?? 0),
        findMany: jest.fn().mockResolvedValue([]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const gateway = { emitToUser: jest.fn() };

    const push = { send: jest.fn().mockResolvedValue(undefined) };

    const service = new NotificationsService(
      prisma as any,
      gateway as any,
      push as any,
    );
    return { service, prisma, gateway, push };
  }

  const createParams = (overrides: Record<string, unknown> = {}) => ({
    companyId: 'company-1',
    userId: 'user-1',
    type: NotificationType.TASK_ASSIGNED,
    title: 'New task assigned to you',
    ...overrides,
  });

  describe('create', () => {
    it("sends the stored notification to the user's devices", async () => {
      const { service, push } = build();
      const notification = await service.create(createParams());
      expect(push.send).toHaveBeenCalledWith(notification);
    });

    it('persists the notification with exactly the given params', async () => {
      const { service, prisma } = build();
      await service.create(
        createParams({
          message: 'hello',
          entityType: NotificationEntityType.TASK,
          entityId: 'task-1',
        }),
      );

      expect(prisma.notification.create).toHaveBeenCalledWith({
        data: createParams({
          message: 'hello',
          entityType: NotificationEntityType.TASK,
          entityId: 'task-1',
        }),
      });
    });

    it('pushes both the new notification and a fresh unread count to the recipient', async () => {
      const { service, gateway } = build({ unreadCount: 3 });
      await service.create(createParams());

      expect(gateway.emitToUser).toHaveBeenCalledWith(
        'user-1',
        'notification:new',
        expect.objectContaining({ id: 'notif-1' }),
      );
      expect(gateway.emitToUser).toHaveBeenCalledWith(
        'user-1',
        'notification:unread-count',
        { count: 3 },
      );
    });

    it('recomputes the unread count scoped to the recipient after creating', async () => {
      const { service, prisma } = build();
      await service.create(createParams());

      expect(prisma.notification.count).toHaveBeenCalledWith({
        where: { userId: 'user-1', isRead: false },
      });
    });

    it('returns the created notification', async () => {
      const { service } = build();
      const result = await service.create(createParams());
      expect(result).toMatchObject({ id: 'notif-1' });
    });
  });

  describe('findAll', () => {
    it('rejects when the user has no company', async () => {
      const { service } = build();
      await expect(
        service.findAll({ ...user, companyId: null }, {}),
      ).rejects.toThrow(ForbiddenException);
    });

    it('scopes the query to the caller own company and userId, never anyone else', async () => {
      const { service, prisma } = build();
      await service.findAll(user, {});

      expect(prisma.notification.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            companyId: 'company-1',
            userId: 'user-1',
            isRead: undefined,
          },
        }),
      );
    });

    it('filters by isRead when given', async () => {
      const { service, prisma } = build();
      await service.findAll(user, { isRead: true });

      expect(prisma.notification.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ isRead: true }),
        }),
      );
    });

    it('computes pagination meta from total and limit', async () => {
      const { service, prisma } = build();
      prisma.notification.count.mockResolvedValue(41);

      const result = await service.findAll(user, { page: 1, limit: 20 });

      expect(result.meta).toEqual({ page: 1, limit: 20, total: 41, pages: 3 });
    });
  });

  describe('platform operator', () => {
    const operator = { ...user, companyId: null, isSuperAdmin: true };

    it('reads only their own notifications, by userId', async () => {
      const { service, prisma } = build();
      await service.findAll(operator, {});

      expect(prisma.notification.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId: 'user-1', isRead: undefined },
        }),
      );
    });

    it('counts and marks read only their own', async () => {
      const { service, prisma } = build();
      await service.getUnreadCount(operator);
      await service.markAllAsRead(operator);

      expect(prisma.notification.count).toHaveBeenCalledWith({
        where: { userId: 'user-1', isRead: false },
      });
      expect(prisma.notification.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { userId: 'user-1', isRead: false } }),
      );
    });
  });

  describe('getUnreadCount', () => {
    it('rejects when the user has no company', async () => {
      const { service } = build();
      await expect(
        service.getUnreadCount({ ...user, companyId: null }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('scopes the count to the caller company and userId', async () => {
      const { service, prisma } = build({ unreadCount: 7 });
      const result = await service.getUnreadCount(user);

      expect(prisma.notification.count).toHaveBeenCalledWith({
        where: { companyId: 'company-1', userId: 'user-1', isRead: false },
      });
      expect(result).toEqual({ count: 7 });
    });
  });

  describe('markAsRead', () => {
    it("scopes the update to the notification id AND the caller userId, never another user's notification", async () => {
      const { service, prisma } = build();
      await service.markAsRead(user, 'notif-1');

      expect(prisma.notification.updateMany).toHaveBeenCalledWith({
        where: { id: 'notif-1', userId: 'user-1' },
        data: { isRead: true, readAt: expect.any(Date) },
      });
    });

    it('pushes the recomputed unread count to the caller after marking read', async () => {
      const { service, gateway } = build({ unreadCount: 2 });
      await service.markAsRead(user, 'notif-1');

      expect(gateway.emitToUser).toHaveBeenCalledWith(
        'user-1',
        'notification:unread-count',
        { count: 2 },
      );
    });
  });

  describe('markAllAsRead', () => {
    it('rejects when the user has no company', async () => {
      const { service } = build();
      await expect(
        service.markAllAsRead({ ...user, companyId: null }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('marks only the caller own unread notifications as read', async () => {
      const { service, prisma } = build();
      await service.markAllAsRead(user);

      expect(prisma.notification.updateMany).toHaveBeenCalledWith({
        where: { companyId: 'company-1', userId: 'user-1', isRead: false },
        data: { isRead: true, readAt: expect.any(Date) },
      });
    });

    it('pushes an unread count of zero without re-querying the database', async () => {
      const { service, gateway, prisma } = build();
      await service.markAllAsRead(user);

      expect(gateway.emitToUser).toHaveBeenCalledWith(
        'user-1',
        'notification:unread-count',
        { count: 0 },
      );
      expect(prisma.notification.count).not.toHaveBeenCalled();
    });
  });

  describe('resolveForEntity', () => {
    const resolveParams = {
      companyId: 'company-1',
      type: NotificationType.DISCOUNT_APPROVAL_REQUESTED,
      entityType: 'DEAL' as const,
      entityId: 'deal-1',
      resolvedType: NotificationType.DISCOUNT_DECIDED,
      title: 'Discount for deal D-1 approved by Nurlan',
      templateKey: 'discountRequestApproved' as const,
      params: { dealNumber: 'D-1', percent: 10, byName: 'Nurlan' },
    };

    it('does nothing when nobody was notified about that record', async () => {
      const { service, prisma, gateway } = build();

      await expect(service.resolveForEntity(resolveParams)).resolves.toBe(0);
      expect(prisma.notification.updateMany).not.toHaveBeenCalled();
      expect(gateway.emitToUser).not.toHaveBeenCalled();
    });

    it("marks them read before rewriting their content, then tells each reader's bell", async () => {
      const { service, prisma, gateway } = build({ unreadCount: 4 });
      prisma.notification.findMany.mockResolvedValue([
        { userId: 'head-1' },
        { userId: 'admin-1' },
      ]);

      await service.resolveForEntity(resolveParams);

      const [readCall, contentCall] = prisma.notification.updateMany.mock.calls;
      const where = {
        companyId: 'company-1',
        type: 'DISCOUNT_APPROVAL_REQUESTED',
        entityType: 'DEAL',
        entityId: 'deal-1',
      };
      expect(readCall[0]).toEqual({
        where: { ...where, isRead: false },
        data: { isRead: true, readAt: expect.any(Date) },
      });
      expect(contentCall[0]).toEqual({
        where,
        data: {
          type: 'DISCOUNT_DECIDED',
          title: 'Discount for deal D-1 approved by Nurlan',
          message: null,
          templateKey: 'discountRequestApproved',
          params: { dealNumber: 'D-1', percent: 10, byName: 'Nurlan' },
        },
      });
      for (const userId of ['head-1', 'admin-1']) {
        expect(gateway.emitToUser).toHaveBeenCalledWith(
          userId,
          'notification:updated',
          { entityType: 'DEAL', entityId: 'deal-1' },
        );
        expect(gateway.emitToUser).toHaveBeenCalledWith(
          userId,
          'notification:unread-count',
          { count: 4 },
        );
      }
    });
  });
});
