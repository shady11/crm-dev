import { Injectable, Logger } from '@nestjs/common';
import {
  NotificationEntityType,
  NotificationType,
} from '@/generated/prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { NotificationsService } from '@/modules/notifications/notifications.service';

/**
 * Tells the other side of a support request about it, in their bell. Never
 * lets a failure here undo the message: it is saved either way.
 */
@Injectable()
export class SupportNotifierService {
  private readonly logger = new Logger(SupportNotifierService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  /** To every active operator. */
  async companyWrote(
    requestId: string,
    byName: string,
    { isNew }: { isNew: boolean },
  ) {
    await this.safely(async () => {
      const request = await this.request(requestId);
      const operators = await this.prisma.user.findMany({
        where: { isSuperAdmin: true, isActive: true, deletedAt: null },
        select: { id: true },
      });
      const params = {
        companyName: request.company.name,
        subject: request.subject,
        byName,
      };

      for (const { id: userId } of operators) {
        await this.notifications.create({
          companyId: request.companyId,
          userId,
          type: NotificationType.SUPPORT_MESSAGE,
          entityType: NotificationEntityType.SUPPORT_REQUEST,
          entityId: requestId,
          title: isNew
            ? `${params.companyName} wrote to support`
            : `${params.companyName} replied to support`,
          message: request.subject,
          templateKey: isNew ? 'supportRequested' : 'supportMessage',
          params,
        });
      }
    });
  }

  async supportReplied(requestId: string) {
    await this.toCompany(requestId, 'supportReplied', 'Support replied');
  }

  async supportClosed(requestId: string) {
    await this.toCompany(
      requestId,
      'supportClosed',
      'Support closed your request',
    );
  }

  /** To everyone at the company who has written in the request. */
  private async toCompany(
    requestId: string,
    templateKey: 'supportReplied' | 'supportClosed',
    title: string,
  ) {
    await this.safely(async () => {
      const request = await this.request(requestId);
      const writers = await this.prisma.user.findMany({
        where: {
          companyId: request.companyId,
          isActive: true,
          deletedAt: null,
          supportMessages: { some: { requestId } },
        },
        select: { id: true },
      });

      for (const { id: userId } of writers) {
        await this.notifications.create({
          companyId: request.companyId,
          userId,
          type: NotificationType.SUPPORT_MESSAGE,
          entityType: NotificationEntityType.SUPPORT_REQUEST,
          entityId: requestId,
          title,
          message: request.subject,
          templateKey,
          params: { subject: request.subject },
        });
      }
    });
  }

  private request(id: string) {
    return this.prisma.supportRequest.findUniqueOrThrow({
      where: { id },
      select: {
        subject: true,
        companyId: true,
        company: { select: { name: true } },
      },
    });
  }

  private async safely(work: () => Promise<void>) {
    try {
      await work();
    } catch (error) {
      this.logger.error(
        `Couldn't notify about a support message: ${(error as Error).message}`,
      );
    }
  }
}
