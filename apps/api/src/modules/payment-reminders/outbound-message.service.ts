import {
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import * as Handlebars from 'handlebars';

import { PrismaService } from '@/database/prisma.service';
import {
  OutboundChannel,
  OutboundMessageStatus,
  PaymentScheduleStatus,
  Prisma,
} from '@/generated/prisma/client';
import { AuthUser } from '@/common/types/auth-user.type';

import { REMINDER_TEMPLATES, reminderLanguage } from './reminder-templates';
import { buildReminderContext } from './reminder-context.builder';
import { MESSAGE_PROVIDER, MessageProvider } from './message-provider';

interface ReminderClient {
  id: string;
  fullName: string;
  whatsapp: string | null;
  phone: string;
  email: string | null;
}

interface SendReminderParams {
  companyId: string;
  companyName: string;
  /** The company's locale and currency: the text is in its language. */
  companyLocale?: string | null;
  companyCurrency?: string | null;
  client: ReminderClient;
  dealNumber: string;
  scheduleId: string;
  scheduleAmount: Prisma.Decimal | number;
  scheduleDueDate: Date;
  templateKey: string;
}

/** How someone reminded the client by hand. */
export const MANUAL_CHANNELS = [
  OutboundChannel.WHATSAPP,
  OutboundChannel.PHONE_CALL,
  OutboundChannel.OTHER,
] as const;
export type ManualChannel = (typeof MANUAL_CHANNELS)[number];

/** Installments a reminder is still worth sending for. */
const UNPAID: PaymentScheduleStatus[] = [
  PaymentScheduleStatus.PENDING,
  PaymentScheduleStatus.PARTIAL,
  PaymentScheduleStatus.OVERDUE,
];

export const REMINDER_SELECT = {
  id: true,
  status: true,
  channel: true,
  templateKey: true,
  body: true,
  failureReason: true,
  createdAt: true,
  sentAt: true,
  taskId: true,
  sentBy: { select: { id: true, fullName: true } },
  recipientClient: {
    select: {
      id: true,
      fullName: true,
      phone: true,
      whatsapp: true,
      email: true,
    },
  },
  paymentSchedule: {
    select: {
      id: true,
      amount: true,
      dueDate: true,
      status: true,
      deal: {
        select: {
          id: true,
          dealNumber: true,
          managerId: true,
          manager: { select: { id: true, fullName: true } },
        },
      },
    },
  },
} satisfies Prisma.OutboundMessageSelect;

@Injectable()
export class OutboundMessageService {
  private readonly logger = new Logger(OutboundMessageService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(MESSAGE_PROVIDER) private readonly provider: MessageProvider,
  ) {}

  /**
   * The channel a gateway can reach this client on by itself: WhatsApp
   * first (what clients here actually read), then email. null when none
   * can — no WhatsApp gateway yet and no email address, the usual case at
   * launch — and the reminder waits for the manager. SMS is never picked:
   * no gateway has been chosen for it.
   */
  private automaticChannel(
    client: ReminderClient,
  ): { channel: OutboundChannel; to: string } | null {
    if (client.whatsapp && this.provider.supports(OutboundChannel.WHATSAPP)) {
      return { channel: OutboundChannel.WHATSAPP, to: client.whatsapp };
    }
    if (client.email && this.provider.supports(OutboundChannel.EMAIL)) {
      return { channel: OutboundChannel.EMAIL, to: client.email };
    }
    return null;
  }

  /**
   * Sends the reminder if a gateway can, and records it. When none can, or
   * the send fails, it is recorded as AWAITING_MANAGER: the cron gives the
   * deal's manager a task to send it themselves, and nothing claims it
   * reached the client until they mark it sent.
   */
  async sendReminder(params: SendReminderParams) {
    const language = reminderLanguage(params.companyLocale);
    const templates = REMINDER_TEMPLATES[language];
    const template = templates[params.templateKey];
    if (!template) {
      throw new Error(
        `No reminder template registered for key "${params.templateKey}"`,
      );
    }

    const context = buildReminderContext({
      clientFullName: params.client.fullName,
      dealNumber: params.dealNumber,
      scheduleAmount: params.scheduleAmount,
      scheduleDueDate: params.scheduleDueDate,
      companyName: params.companyName,
      locale: params.companyLocale,
      currency: params.companyCurrency,
    });

    const body = Handlebars.compile(template, { strict: true })(context);
    const base = {
      companyId: params.companyId,
      recipientClientId: params.client.id,
      paymentScheduleId: params.scheduleId,
      templateKey: params.templateKey,
      body,
    };

    const automatic = this.automaticChannel(params.client);
    let failureReason: string | undefined;

    if (automatic) {
      try {
        const result = await this.provider.send({
          channel: automatic.channel,
          to: automatic.to,
          body,
          templateKey: params.templateKey,
          context,
          language,
        });

        return this.prisma.outboundMessage.create({
          data: {
            ...base,
            body: result.renderedBody ?? body,
            channel: automatic.channel,
            status: OutboundMessageStatus.SENT,
            providerMessageId: result.providerMessageId,
            sentAt: new Date(),
          },
        });
      } catch (error) {
        failureReason = error instanceof Error ? error.message : String(error);
        this.logger.error(
          `Failed to send ${params.templateKey} to client ${params.client.id} by ${automatic.channel}: ${failureReason}`,
        );
      }
    }

    // The manager sends it, from WhatsApp by default.
    return this.prisma.outboundMessage.create({
      data: {
        ...base,
        channel: OutboundChannel.WHATSAPP,
        status: OutboundMessageStatus.AWAITING_MANAGER,
        failureReason,
      },
    });
  }

  /**
   * Dedup for the daily cron: has this exact stage already fired for this
   * schedule today? Mirrors NotificationsCronService.notifyOnce's
   * lookback-query convention rather than a separate flag column.
   */
  async alreadySentToday(
    scheduleId: string,
    templateKey: string,
  ): Promise<boolean> {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const existing = await this.prisma.outboundMessage.findFirst({
      where: {
        paymentScheduleId: scheduleId,
        templateKey,
        createdAt: { gte: startOfToday },
      },
    });

    return existing !== null;
  }

  /**
   * Reminders still waiting for the manager on installments that no longer
   * need them (paid, or a later reminder replaced them). Marked SKIPPED;
   * returns their task ids for the caller to close.
   */
  async skipStale(where: Prisma.OutboundMessageWhereInput): Promise<string[]> {
    const stale = await this.prisma.outboundMessage.findMany({
      where: { status: OutboundMessageStatus.AWAITING_MANAGER, ...where },
      select: { id: true, taskId: true },
    });
    if (stale.length === 0) return [];

    await this.prisma.outboundMessage.updateMany({
      where: { id: { in: stale.map((m) => m.id) } },
      data: { status: OutboundMessageStatus.SKIPPED },
    });
    return stale.flatMap((m) => (m.taskId ? [m.taskId] : []));
  }

  /** The reminders the caller may see: their company's, and their branch's if branch-scoped. */
  private scope(user: AuthUser): Prisma.OutboundMessageWhereInput {
    if (!user.companyId)
      throw new ForbiddenException('User does not belong to a company');
    return {
      companyId: user.companyId,
      paymentScheduleId: { not: null },
      ...(user.isBranchScoped
        ? { paymentSchedule: { deal: { branchId: user.branchId } } }
        : {}),
    };
  }

  /**
   * dealId: every reminder of one deal, newest first. Otherwise the ones
   * waiting for someone to send them, on installments still unpaid, oldest
   * first; a branch-scoped manager sees only their own deals'.
   */
  async list(user: AuthUser, query: { dealId?: string }) {
    const scope = this.scope(user);

    if (query.dealId) {
      return this.prisma.outboundMessage.findMany({
        where: { AND: [scope, { paymentSchedule: { dealId: query.dealId } }] },
        select: REMINDER_SELECT,
        orderBy: { createdAt: 'desc' },
        take: 100,
      });
    }

    const ownOnly =
      user.isBranchScoped && !user.permissions?.includes('deals.reassign');
    return this.prisma.outboundMessage.findMany({
      where: {
        AND: [
          scope,
          {
            status: OutboundMessageStatus.AWAITING_MANAGER,
            paymentSchedule: {
              status: { in: UNPAID },
              deletedAt: null,
              deal: {
                deletedAt: null,
                ...(ownOnly ? { managerId: user.id } : {}),
              },
            },
          },
        ],
      },
      select: REMINDER_SELECT,
      orderBy: { createdAt: 'asc' },
      take: 200,
    });
  }

  /**
   * The client was reminded by hand: sent from the manager's WhatsApp,
   * called, or the text sent some other way. A reminder that was waiting
   * becomes SENT; one already sent (an email) gets a second row, so each
   * contact stays on record. Returns the row and the task to close.
   */
  async markSent(user: AuthUser, id: string, channel: ManualChannel) {
    const reminder = await this.prisma.outboundMessage.findFirst({
      where: { AND: [this.scope(user), { id }] },
      select: {
        id: true,
        status: true,
        taskId: true,
        companyId: true,
        recipientClientId: true,
        paymentScheduleId: true,
        templateKey: true,
        body: true,
      },
    });
    if (!reminder) throw new NotFoundException('Reminder not found');

    const sent = {
      status: OutboundMessageStatus.SENT,
      channel,
      sentAt: new Date(),
      sentById: user.id,
    };

    const message =
      reminder.status === OutboundMessageStatus.AWAITING_MANAGER ||
      reminder.status === OutboundMessageStatus.SKIPPED ||
      reminder.status === OutboundMessageStatus.FAILED
        ? await this.prisma.outboundMessage.update({
            where: { id },
            data: sent,
            select: REMINDER_SELECT,
          })
        : await this.prisma.outboundMessage.create({
            data: {
              companyId: reminder.companyId,
              recipientClientId: reminder.recipientClientId,
              paymentScheduleId: reminder.paymentScheduleId,
              templateKey: reminder.templateKey,
              body: reminder.body,
              ...sent,
            },
            select: REMINDER_SELECT,
          });

    return { message, taskId: reminder.taskId };
  }
}
