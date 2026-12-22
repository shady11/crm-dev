import { Injectable, Logger } from '@nestjs/common';
import {
  ActivityAction,
  ActivityType,
  InstagramVerdict,
  LeadStatus,
  NotificationEntityType,
  NotificationType,
  Prisma,
  TaskPriority,
  TaskType,
} from '@/generated/prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { NotificationsService } from '@/modules/notifications/notifications.service';
import { RbacService } from '@/modules/rbac/rbac.service';
import { TasksService } from '@/modules/tasks/tasks.service';
import { taskText } from '@/modules/tasks/task-templates';
import { activityText } from '@/modules/activities/activity-templates';
import { OPEN_LEAD_STATUSES } from '@/modules/leads/lead.constants';
import type { LeadDetails } from './lead-agent.service';

/** Same spelling as the web app's LEAD_SOURCES. */
const LEAD_SOURCE = 'Instagram';

type Db = Prisma.TransactionClient;
type LeadRow = Prisma.LeadGetPayload<object>;
type Outcome = {
  lead: LeadRow;
  /** What to tell people about: nothing, a new lead, or news on theirs. */
  news: 'lead' | 'message' | null;
  branchId: string | null;
  username: string | null;
};

/**
 * The lead a conversation is about now: its latest one that wasn't deleted
 * or lost. Someone who writes again after that is a new enquiry.
 */
export function currentLead(db: Db, conversationId: string) {
  return db.lead.findFirst({
    where: {
      instagramConversationId: conversationId,
      deletedAt: null,
      status: { not: LeadStatus.LOST },
    },
    orderBy: { createdAt: 'desc' },
  });
}

@Injectable()
export class InstagramLeadsService {
  private readonly logger = new Logger(InstagramLeadsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly rbac: RbacService,
    private readonly tasks: TasksService,
  ) {}

  /**
   * Makes the conversation's lead, or returns the one it already has.
   * `actorId` is who pressed the button; the agent's own leads are logged
   * under the person who connected the account.
   */
  async createFromConversation(
    conversationId: string,
    details: LeadDetails | null,
    actorId?: string,
  ) {
    const { lead, news, branchId, username } = await this.prisma.$transaction(
      async (db): Promise<Outcome> => {
        // One at a time per conversation, or the agent and a person
        // pressing "Create lead" would make two.
        await db.$queryRaw`SELECT 1 FROM "InstagramConversation" WHERE "id" = ${conversationId} FOR UPDATE`;
        const conversation = await db.instagramConversation.findUniqueOrThrow({
          where: { id: conversationId },
          include: {
            account: {
              include: { manager: { select: { id: true, isActive: true } } },
            },
          },
        });
        const { account, companyId, username } = conversation;
        const userId = actorId ?? account.connectedById;
        await db.instagramConversation.update({
          where: { id: conversationId },
          data: {
            verdict: InstagramVerdict.LEAD,
            // The agent's reason doesn't explain a person's decision.
            ...(actorId ? { verdictReason: null } : {}),
          },
        });

        const existing = await currentLead(db, conversationId);
        if (existing) {
          const lead = await this.fillBlanks(db, existing, details);
          return { lead, news: null, branchId: account.branchId, username };
        }

        // Already in work under this number: the same person, now in Direct.
        const known = details?.phone
          ? await db.lead.findFirst({
              where: {
                companyId,
                phone: details.phone,
                deletedAt: null,
                instagramConversationId: null,
                status: { in: OPEN_LEAD_STATUSES },
              },
              orderBy: { createdAt: 'desc' },
            })
          : null;
        if (known) {
          const lead = await db.lead.update({
            where: { id: known.id },
            data: { instagramConversationId: conversationId },
          });
          await db.activity.create({
            data: {
              companyId,
              userId,
              leadId: lead.id,
              action: ActivityAction.UPDATED,
              type: ActivityType.LEAD_UPDATED,
              ...activityText('leadLinkedInstagram', {
                username: username ?? '',
              }),
            },
          });
          return {
            lead,
            news: 'message',
            branchId: account.branchId,
            username,
          };
        }

        const lead = await db.lead.create({
          data: {
            companyId,
            instagramConversationId: conversationId,
            source: LEAD_SOURCE,
            fullName:
              details?.fullName ?? (username ? `@${username}` : LEAD_SOURCE),
            phone: details?.phone,
            rooms: details?.rooms,
            budget: details?.budget,
            financingType: details?.financingType,
            preferredProjectId: details?.projectId,
            comment: details?.summary,
            branchId: account.branchId,
            managerId: account.manager?.isActive ? account.manager.id : null,
          },
        });
        await db.activity.create({
          data: {
            companyId,
            userId,
            leadId: lead.id,
            action: ActivityAction.CREATED,
            type: ActivityType.LEAD_CREATED,
            ...activityText('leadFromInstagram', { name: lead.fullName }),
          },
        });
        return { lead, news: 'lead', branchId: account.branchId, username };
      },
    );

    if (news) {
      // The lead is saved; failing to announce it must not undo or repeat it.
      try {
        if (news === 'lead') {
          await this.announce(lead, branchId, username);
        } else {
          await this.notifyNewMessage(lead);
        }
      } catch (error) {
        this.logger.error(
          `Could not announce Instagram lead ${lead.id}`,
          error as Error,
        );
      }
    }
    return lead;
  }

  /** What the client has told us since, without touching what is filled in. */
  async enrich(leadId: string, details: LeadDetails) {
    const lead = await this.prisma.lead.findUniqueOrThrow({
      where: { id: leadId },
    });
    return this.fillBlanks(this.prisma, lead, details);
  }

  /** At most one unread "new message" per lead and reader. */
  async notifyNewMessage(lead: {
    id: string;
    companyId: string;
    managerId: string | null;
    fullName: string;
  }) {
    if (!lead.managerId) return;
    const unread = await this.prisma.notification.findFirst({
      where: {
        userId: lead.managerId,
        entityType: NotificationEntityType.LEAD,
        entityId: lead.id,
        type: {
          in: [
            NotificationType.INSTAGRAM_MESSAGE,
            NotificationType.INSTAGRAM_LEAD,
          ],
        },
        isRead: false,
      },
      select: { id: true },
    });
    if (unread) return;
    await this.notifications.create({
      companyId: lead.companyId,
      userId: lead.managerId,
      type: NotificationType.INSTAGRAM_MESSAGE,
      title: `New Instagram message from ${lead.fullName}`,
      templateKey: 'instagramMessage',
      params: { leadName: lead.fullName },
      entityType: NotificationEntityType.LEAD,
      entityId: lead.id,
    });
  }

  private async fillBlanks(
    db: Db,
    lead: LeadRow,
    details: LeadDetails | null,
  ): Promise<LeadRow> {
    if (!details) return lead;
    const data: Prisma.LeadUncheckedUpdateInput = {};
    if (details.fullName && lead.fullName.startsWith('@')) {
      data.fullName = details.fullName;
    }
    if (details.phone && !lead.phone) data.phone = details.phone;
    if (details.rooms !== null && lead.rooms === null) {
      data.rooms = details.rooms;
    }
    if (details.budget !== null && lead.budget === null) {
      data.budget = details.budget;
    }
    if (details.financingType && !lead.financingType) {
      data.financingType = details.financingType;
    }
    if (details.projectId && !lead.preferredProjectId) {
      data.preferredProjectId = details.projectId;
    }
    if (details.summary && !lead.comment) data.comment = details.summary;
    if (Object.keys(data).length === 0) return lead;
    return db.lead.update({ where: { id: lead.id }, data });
  }

  private async announce(
    lead: LeadRow,
    branchId: string | null,
    username: string | null,
  ) {
    if (lead.managerId) {
      await this.tasks.createAutomated({
        companyId: lead.companyId,
        assignedToId: lead.managerId,
        // The notification below already tells them, so no "new task" one.
        actorId: lead.managerId,
        text: taskText('instagramReply', { name: lead.fullName }),
        type: TaskType.FOLLOW_UP,
        priority: TaskPriority.HIGH,
        // Instagram takes replies for 24 hours.
        dueDate: new Date(Date.now() + 24 * 60 * 60 * 1000),
        leadId: lead.id,
      });
    }
    for (const userId of await this.whoToTell(lead, branchId)) {
      await this.notifications.create({
        companyId: lead.companyId,
        userId,
        type: NotificationType.INSTAGRAM_LEAD,
        title: `New lead from Instagram: ${lead.fullName}`,
        templateKey: 'instagramLead',
        params: { leadName: lead.fullName, username: username ?? '' },
        entityType: NotificationEntityType.LEAD,
        entityId: lead.id,
      });
    }
  }

  /** The lead's manager, or whoever can give it one. */
  private async whoToTell(
    lead: { companyId: string; managerId: string | null },
    branchId: string | null,
  ): Promise<string[]> {
    if (lead.managerId) return [lead.managerId];
    const roleIds = await this.rbac.findRoleIdsWithPermission(
      lead.companyId,
      'leads.assign',
    );
    const users = await this.prisma.user.findMany({
      where: {
        companyId: lead.companyId,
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
