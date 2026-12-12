import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';

import { PrismaService } from '@/database/prisma.service';
import {
  NotificationEntityType,
  NotificationType,
  PaymentScheduleStatus,
  TaskPriority,
  TaskStatus,
  TaskType,
} from '@/generated/prisma/client';
import { TasksService } from '@/modules/tasks/tasks.service';
import { taskText } from '@/modules/tasks/task-templates';
import { NotificationsService } from '@/modules/notifications/notifications.service';
import type { NotificationTemplate } from '@/modules/notifications/notification-templates';
import { RbacService } from '@/modules/rbac/rbac.service';
import { markOverdueInstallments } from '@/modules/deals/services/payments/overdue-installments';

import { REMINDER_STAGES } from './payment-reminders.constants';
import { OutboundMessageService } from './outbound-message.service';

const DAY_MS = 24 * 60 * 60 * 1000;

function startOfDay(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

@Injectable()
export class PaymentReminderCronService implements OnApplicationBootstrap {
  private readonly logger = new Logger(PaymentReminderCronService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly outboundMessages: OutboundMessageService,
    private readonly notifications: NotificationsService,
    private readonly rbacService: RbacService,
    private readonly tasks: TasksService,
  ) {}

  /**
   * Overdue status, hourly and at startup, apart from the 8 AM reminders:
   * an installment due yesterday is overdue from just after midnight, and
   * a server that was down at 8 AM still catches up.
   */
  @Cron(CronExpression.EVERY_HOUR)
  async markOverdue() {
    try {
      const count = await markOverdueInstallments(this.prisma);
      if (count > 0) this.logger.log(`${count} installment(s) marked overdue`);
    } catch (error) {
      this.logger.error('Marking overdue installments failed', error as Error);
    }
  }

  async onApplicationBootstrap() {
    await this.markOverdue();
  }

  /**
   * Once daily — a due date has day granularity, so hourly resolution
   * (as the reservation/task cron jobs use) buys nothing here. Runs two
   * things per open schedule row: the OVERDUE status fix (see the spec —
   * this transition never existed before), and, on an exact escalation
   * day, the client reminder + internal notification from REMINDER_STAGES.
   */
  @Cron(CronExpression.EVERY_DAY_AT_8AM)
  async runDailyReminders() {
    const today = startOfDay(new Date());

    const schedules = await this.prisma.paymentSchedule.findMany({
      where: {
        // OVERDUE rows too: the -7 and -30 day escalations land on
        // installments the -1 day run has already flipped to OVERDUE.
        status: {
          in: [
            PaymentScheduleStatus.PENDING,
            PaymentScheduleStatus.PARTIAL,
            PaymentScheduleStatus.OVERDUE,
          ],
        },
        deletedAt: null,
        deal: { deletedAt: null },
      },
      include: {
        deal: {
          include: { client: true, company: true },
        },
      },
    });

    await this.dropRemindersNoLongerNeeded();

    let overdueFixed = 0;
    let remindersSent = 0;

    for (const schedule of schedules) {
      const deal = schedule.deal;
      const dueDay = startOfDay(schedule.dueDate);
      const diffDays = Math.round(
        (dueDay.getTime() - today.getTime()) / DAY_MS,
      );

      if (diffDays < 0 && schedule.status !== PaymentScheduleStatus.OVERDUE) {
        await this.prisma.paymentSchedule.update({
          where: { id: schedule.id },
          data: { status: PaymentScheduleStatus.OVERDUE },
        });
        overdueFixed++;
      }

      const stage = REMINDER_STAGES.find((s) => s.offsetDays === diffDays);
      if (!stage) continue;

      const alreadySent = await this.outboundMessages.alreadySentToday(
        schedule.id,
        stage.templateKey,
      );
      if (alreadySent) continue;

      // This stage replaces the installment's earlier one: its task, if still
      // open, and its message, if nobody sent it.
      await this.replaceEarlierReminders(schedule.id);

      const message = await this.outboundMessages.sendReminder({
        companyId: deal.companyId,
        companyName: deal.company.name,
        companyLocale: deal.company.locale,
        companyCurrency: deal.company.currency,
        client: deal.client,
        dealNumber: deal.dealNumber,
        scheduleId: schedule.id,
        scheduleAmount: schedule.amount,
        scheduleDueDate: schedule.dueDate,
        templateKey: stage.templateKey,
      });
      remindersSent++;

      if (deal.managerId) {
        await this.createReminderTask({
          companyId: deal.companyId,
          managerId: deal.managerId,
          clientId: deal.clientId,
          clientName: deal.client.fullName,
          dealId: deal.id,
          dealNumber: deal.dealNumber,
          messageId: message.id,
          overdue: diffDays < 0,
        });
      }

      if (deal.managerId) {
        await this.notifyOnce({
          userId: deal.managerId,
          companyId: deal.companyId,
          type: stage.notificationType,
          entityId: schedule.id,
          title: stage.managerTitle(deal.dealNumber),
          template: stage.managerTemplate(deal.dealNumber),
        });
      }

      if (stage.notifySalesHead && deal.branchId) {
        // The branch's team lead(s) — whoever holds deals.reassign, the
        // permission that marks a role as a team lead rather than an
        // individual contributor (see RbacService.findRoleIdsWithPermission
        // and its other callers).
        const teamLeadRoleIds =
          await this.rbacService.findRoleIdsWithPermission(
            deal.companyId,
            'deals.reassign',
          );

        const salesHeads = await this.prisma.user.findMany({
          where: {
            companyId: deal.companyId,
            branchId: deal.branchId,
            roleId: { in: teamLeadRoleIds },
            isActive: true,
          },
          select: { id: true },
        });

        for (const head of salesHeads) {
          await this.notifyOnce({
            userId: head.id,
            companyId: deal.companyId,
            type: stage.notificationType,
            entityId: schedule.id,
            title: stage.managerTitle(deal.dealNumber),
            template: stage.managerTemplate(deal.dealNumber),
          });
        }
      }
    }

    this.logger.log(
      `Payment reminders: ${overdueFixed} schedule(s) marked overdue, ${remindersSent} reminder(s) sent`,
    );
  }

  /**
   * The manager's task for a reminder: send it from their own WhatsApp (or
   * call) when no gateway could, or follow up on an emailed one. The
   * message is on the task (Task.paymentReminder); marking it sent closes
   * the task. Best effort: a failure here never stops the other reminders.
   */
  private async createReminderTask(params: {
    companyId: string;
    managerId: string;
    clientId: string;
    clientName: string;
    dealId: string;
    dealNumber: string;
    messageId: string;
    overdue: boolean;
  }) {
    try {
      const task = await this.tasks.createAutomated({
        companyId: params.companyId,
        assignedToId: params.managerId,
        // The manager already hears about the reminder (notifyOnce below),
        // so the task doesn't add a "new task" notification of its own.
        actorId: params.managerId,
        text: taskText('paymentReminder', {
          name: params.clientName,
          dealNumber: params.dealNumber,
        }),
        type: TaskType.CALL,
        priority: params.overdue ? TaskPriority.HIGH : TaskPriority.MEDIUM,
        dueDate: new Date(),
        clientId: params.clientId,
        dealId: params.dealId,
      });
      if (task) {
        await this.prisma.outboundMessage.update({
          where: { id: params.messageId },
          data: { taskId: task.id },
        });
      }
    } catch (error) {
      this.logger.error(
        `Failed to create the reminder task for deal ${params.dealId}`,
        error as Error,
      );
    }
  }

  /** An installment's earlier reminder, once a later stage takes over. */
  private async replaceEarlierReminders(scheduleId: string) {
    await this.outboundMessages.skipStale({ paymentScheduleId: scheduleId });
    const earlier = await this.prisma.outboundMessage.findMany({
      where: { paymentScheduleId: scheduleId, taskId: { not: null } },
      select: { taskId: true },
    });
    await this.tasks.closeAutomatedTasks({
      taskIds: earlier.map((m) => m.taskId!),
      status: TaskStatus.CANCELLED,
      outcome: 'Replaced by a later payment reminder',
    });
  }

  /** Reminders nobody sent for installments since paid, cancelled or deleted. */
  private async dropRemindersNoLongerNeeded() {
    const where = {
      OR: [
        {
          paymentSchedule: {
            status: {
              notIn: [
                PaymentScheduleStatus.PENDING,
                PaymentScheduleStatus.PARTIAL,
                PaymentScheduleStatus.OVERDUE,
              ],
            },
          },
        },
        { paymentSchedule: { deletedAt: { not: null } } },
        { paymentSchedule: { deal: { deletedAt: { not: null } } } },
      ],
    };
    const taskIds = await this.outboundMessages.skipStale(where);
    await this.tasks.closeAutomatedTasks({
      taskIds,
      status: TaskStatus.CANCELLED,
      outcome: 'The installment no longer needs a reminder',
    });
  }

  /** Same lookback-dedup convention as NotificationsCronService.notifyOnce. */
  private async notifyOnce(params: {
    userId: string;
    companyId: string;
    type: NotificationType;
    entityId: string;
    title: string;
    template: NotificationTemplate;
  }) {
    const existing = await this.prisma.notification.findFirst({
      where: {
        userId: params.userId,
        type: params.type,
        entityType: NotificationEntityType.PAYMENT_SCHEDULE,
        entityId: params.entityId,
        createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
      },
    });

    if (existing) return;

    await this.notifications.create({
      userId: params.userId,
      companyId: params.companyId,
      type: params.type,
      entityType: NotificationEntityType.PAYMENT_SCHEDULE,
      entityId: params.entityId,
      title: params.title,
      ...params.template,
    });
  }
}
