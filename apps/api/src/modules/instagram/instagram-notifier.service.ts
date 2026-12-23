import { Injectable, Logger } from '@nestjs/common';
import {
  NotificationEntityType,
  NotificationType,
} from '@/generated/prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { NotificationsService } from '@/modules/notifications/notifications.service';
import { RbacService } from '@/modules/rbac/rbac.service';

type Conversation = {
  id: string;
  companyId: string;
  username: string | null;
  /** The account's branch: whose inbox it is in. */
  branchId: string | null;
};
type Lead = { id: string; managerId: string | null; fullName: string };

/** Tells people about new Direct messages. */
@Injectable()
export class InstagramNotifierService {
  private readonly logger = new Logger(InstagramNotifierService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly rbac: RbacService,
  ) {}

  /** A lead's manager hears about their lead; the rest is news in the inbox. */
  async newMessage(conversation: Conversation, lead: Lead | null) {
    try {
      if (lead?.managerId) {
        await this.tellManager(conversation, lead, lead.managerId);
      } else {
        await this.tellInbox(conversation);
      }
    } catch (error) {
      // The message is stored; failing to announce it must not stop the sync.
      this.logger.error(
        `Could not announce a message in conversation ${conversation.id}`,
        error as Error,
      );
    }
  }

  /** At most one unread per lead. */
  private async tellManager(
    { companyId }: Conversation,
    lead: Lead,
    userId: string,
  ) {
    const about = {
      entityType: NotificationEntityType.LEAD,
      entityId: lead.id,
    };
    if (await this.hasUnread(userId, about)) return;
    await this.notifications.create({
      companyId,
      userId,
      type: NotificationType.INSTAGRAM_MESSAGE,
      title: `New Instagram message from ${lead.fullName}`,
      templateKey: 'instagramMessage',
      params: { leadName: lead.fullName },
      ...about,
    });
  }

  /**
   * At most one unread for the whole inbox: private chats land there too,
   * and one notification for each would bury everything else.
   */
  private async tellInbox({ id, companyId, username, branchId }: Conversation) {
    const entityType = NotificationEntityType.INSTAGRAM_CONVERSATION;
    for (const userId of await this.inboxReaders(companyId, branchId)) {
      if (await this.hasUnread(userId, { entityType })) continue;
      await this.notifications.create({
        companyId,
        userId,
        type: NotificationType.INSTAGRAM_MESSAGE,
        title: 'New messages in Instagram Direct',
        templateKey: 'instagramInbox',
        params: { username: username ?? '' },
        entityType,
        entityId: id,
      });
    }
  }

  private async hasUnread(
    userId: string,
    about: { entityType: NotificationEntityType; entityId?: string },
  ) {
    const unread = await this.prisma.notification.findFirst({
      where: {
        userId,
        type: NotificationType.INSTAGRAM_MESSAGE,
        isRead: false,
        ...about,
      },
      select: { id: true },
    });
    return unread !== null;
  }

  /** Whoever can open the inbox (GET /instagram/conversations). */
  private async inboxReaders(companyId: string, branchId: string | null) {
    const roleIds = await this.rbac.findRoleIdsWithPermission(
      companyId,
      'leads.assign',
    );
    const users = await this.prisma.user.findMany({
      where: {
        companyId,
        isActive: true,
        roleId: { in: roleIds },
        OR: [
          { role: { isBranchScoped: false } },
          ...(branchId ? [{ branchId }] : []),
        ],
      },
      select: { id: true },
    });
    return users.map((u) => u.id);
  }
}
