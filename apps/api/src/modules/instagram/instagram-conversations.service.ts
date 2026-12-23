import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InstagramMessageDirection, Prisma } from '@/generated/prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AuthUser } from '@/common/types/auth-user.type';
import { hasPermission } from '@/common/utils/permissions.util';
import { openSecret } from '@/common/utils/secret-box.util';
import { LeadsService } from '@/modules/leads/leads.service';
import { TasksService } from '@/modules/tasks/tasks.service';
import {
  InstagramApiError,
  InstagramApiService,
} from './instagram-api.service';
import { CURRENT_LEAD, currentLead } from './current-lead';
import { LeadAgentService, LeadDetails } from './lead-agent.service';
import {
  CreateInstagramLeadDto,
  InstagramFilter,
  QueryInstagramConversationsDto,
} from './dto/instagram.dto';

const REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_TEXT_BYTES = 1000;
const SHOWN_MESSAGES = 200;
/** What the agent reads, and the projects it can choose from. */
const AGENT_MESSAGES = 50;
const MAX_PROJECTS = 50;
/** Same spelling as the web app's LEAD_SOURCES. */
const LEAD_SOURCE = 'Instagram';

@Injectable()
export class InstagramConversationsService {
  private readonly logger = new Logger(InstagramConversationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly api: InstagramApiService,
    private readonly leads: LeadsService,
    private readonly agent: LeadAgentService,
    private readonly tasks: TasksService,
  ) {}

  async list(user: AuthUser, query: QueryInstagramConversationsDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: Prisma.InstagramConversationWhereInput = {
      AND: [this.visibleTo(user), this.inFilter(query.filter)],
    };
    const [rows, total] = await Promise.all([
      this.prisma.instagramConversation.findMany({
        where,
        orderBy: [{ lastMessageAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
        include: {
          messages: { orderBy: { sentAt: 'desc' }, take: 1 },
          leads: this.leadsOf(user),
          account: { select: { username: true } },
        },
      }),
      this.prisma.instagramConversation.count({ where }),
    ]);
    return {
      items: rows.map(({ messages, leads, account, ...row }) => ({
        id: row.id,
        username: row.username,
        accountUsername: account.username,
        unanswered: isUnanswered(row),
        lastMessageAt: row.lastMessageAt,
        lastMessage: messages[0]
          ? { text: messages[0].text, direction: messages[0].direction }
          : null,
        lead: leads[0] ?? null,
      })),
      meta: { page, limit, total, pages: Math.ceil(total / limit) },
    };
  }

  async findOne(user: AuthUser, id: string) {
    const row = await this.prisma.instagramConversation.findFirst({
      where: { id, ...this.visibleTo(user) },
      include: {
        messages: {
          orderBy: { sentAt: 'desc' },
          take: SHOWN_MESSAGES,
          select: {
            id: true,
            direction: true,
            text: true,
            sentAt: true,
            sentBy: { select: { id: true, fullName: true } },
          },
        },
        leads: this.leadsOf(user),
        account: { select: { username: true, disconnectedAt: true } },
      },
    });
    if (!row) throw new NotFoundException('Conversation not found');
    return {
      id: row.id,
      username: row.username,
      accountUsername: row.account.username,
      connected: !row.account.disconnectedAt,
      // Until when Instagram takes a reply.
      replyUntil: row.lastInboundAt
        ? new Date(row.lastInboundAt.getTime() + REPLY_WINDOW_MS)
        : null,
      lead: row.leads[0] ?? null,
      messages: row.messages.reverse(),
    };
  }

  /** What "Create lead" opens the form with. Saves nothing. */
  async draftLead(user: AuthUser, id: string) {
    await this.findOne(user, id);
    const conversation =
      await this.prisma.instagramConversation.findUniqueOrThrow({
        where: { id },
        include: {
          account: {
            select: { manager: { select: { id: true, isActive: true } } },
          },
          company: { select: { name: true, currency: true, locale: true } },
          messages: { orderBy: { sentAt: 'desc' }, take: AGENT_MESSAGES },
        },
      });
    const { account, company, messages, username } = conversation;
    const projects = await this.prisma.project.findMany({
      where: { companyId: user.companyId, deletedAt: null },
      select: { id: true, name: true },
      orderBy: { createdAt: 'desc' },
      take: MAX_PROJECTS,
    });

    let agent: 'filled' | 'off' | 'failed' = 'off';
    let details: LeadDetails | null = null;
    if (this.agent.isConfigured()) {
      try {
        details = await this.agent.read({
          companyName: company.name,
          currency: company.currency,
          locale: company.locale,
          projects,
          messages: messages.reverse().map((m) => ({
            fromClient: m.direction === InstagramMessageDirection.IN,
            text: m.text,
          })),
        });
        agent = 'filled';
      } catch (error) {
        // The form still opens, to be filled in by hand.
        agent = 'failed';
        this.logger.error(
          `Lead agent failed on conversation ${id}`,
          error as Error,
        );
      }
    }
    return {
      agent,
      fullName: details?.fullName ?? (username ? `@${username}` : ''),
      phone: details?.phone ?? null,
      rooms: details?.rooms ?? null,
      budget: details?.budget ?? null,
      financingType: details?.financingType ?? null,
      preferredProject:
        projects.find((p) => p.id === details?.projectId) ?? null,
      comment: details?.summary ?? null,
      source: LEAD_SOURCE,
      managerId: account.manager?.isActive ? account.manager.id : null,
    };
  }

  async createLead(user: AuthUser, id: string, dto: CreateInstagramLeadDto) {
    const { lead } = await this.findOne(user, id);
    if (lead || (await currentLead(this.prisma, id))) {
      throw new BadRequestException('This conversation already has a lead');
    }
    const [conversation, manager] = await Promise.all([
      this.prisma.instagramConversation.findUniqueOrThrow({
        where: { id },
        include: { account: { select: { branchId: true } } },
      }),
      dto.managerId
        ? this.prisma.user.findFirst({
            where: { id: dto.managerId, companyId: user.companyId },
            select: { branchId: true },
          })
        : null,
    ]);
    const created = await this.leads.create(user, dto, {
      instagramConversationId: id,
      // A manager tied to a branch only sees that branch's leads.
      branchId: manager?.branchId ?? conversation.account.branchId,
      awaitsReply: isUnanswered(conversation),
    });
    return { leadId: created.id };
  }

  async reply(user: AuthUser, id: string, text: string) {
    if (Buffer.byteLength(text, 'utf8') > MAX_TEXT_BYTES) {
      throw new BadRequestException(
        'The message is too long for Instagram (1000 bytes)',
      );
    }
    await this.findOne(user, id);
    const conversation =
      await this.prisma.instagramConversation.findUniqueOrThrow({
        where: { id },
        include: { account: true },
      });
    const { account } = conversation;
    if (account.disconnectedAt || !account.accessToken) {
      throw new BadRequestException('The Instagram account is disconnected');
    }
    const lastInbound = conversation.lastInboundAt?.getTime() ?? 0;
    if (Date.now() - lastInbound > REPLY_WINDOW_MS) {
      throw new BadRequestException(
        'Instagram only allows a reply within 24 hours of the last message',
      );
    }

    let messageId: string;
    try {
      ({ messageId } = await this.api.sendText(
        openSecret(account.accessToken),
        conversation.participantId,
        text,
      ));
    } catch (error) {
      if (error instanceof InstagramApiError) {
        throw new BadGatewayException(error.message);
      }
      throw error;
    }

    const sentAt = new Date();
    // The sync may have read the message back already.
    await this.prisma.instagramMessage.upsert({
      where: {
        conversationId_igMessageId: {
          conversationId: id,
          igMessageId: messageId,
        },
      },
      create: {
        conversationId: id,
        igMessageId: messageId,
        direction: InstagramMessageDirection.OUT,
        text,
        sentAt,
        sentById: user.id,
      },
      update: { sentById: user.id },
    });
    await this.prisma.instagramConversation.update({
      where: { id },
      data: { lastMessageAt: sentAt },
    });

    const lead = await currentLead(this.prisma, id);
    if (lead) {
      await this.prisma.lead.update({
        where: { id: lead.id },
        data: { lastContactAt: sentAt },
      });
      await this.tasks.completeAutomatedTasks(this.prisma, {
        companyId: user.companyId,
        templateKey: 'instagramReply',
        leadId: lead.id,
        actorId: user.id,
      });
    }
    return this.findOne(user, id);
  }

  /**
   * A conversation that is a lead is visible like the lead (BR-B1). The
   * rest, private chats included, only to whoever hands leads out.
   */
  private visibleTo(user: AuthUser): Prisma.InstagramConversationWhereInput {
    const { companyId } = user;
    const handsOut = hasPermission(user, 'leads.assign');
    if (handsOut && !user.isBranchScoped) return { companyId };
    const branch = user.isBranchScoped ? { branchId: user.branchId } : {};
    const viaLead: Prisma.InstagramConversationWhereInput = {
      leads: { some: { deletedAt: null, ...branch } },
    };
    return {
      companyId,
      OR: handsOut ? [{ account: branch }, viaLead] : [viaLead],
    };
  }

  private inFilter(
    filter?: InstagramFilter,
  ): Prisma.InstagramConversationWhereInput {
    switch (filter) {
      case InstagramFilter.UNANSWERED: {
        const { lastMessageAt } = this.prisma.instagramConversation.fields;
        return { lastInboundAt: { gte: lastMessageAt } };
      }
      case InstagramFilter.NO_LEAD:
        return { leads: { none: CURRENT_LEAD } };
      case InstagramFilter.LEAD:
        return { leads: { some: CURRENT_LEAD } };
      default:
        return {};
    }
  }

  /** The current lead (see currentLead), if this user may open it. */
  private leadsOf(user: AuthUser) {
    return {
      where: {
        ...CURRENT_LEAD,
        ...(user.isBranchScoped ? { branchId: user.branchId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 1,
      select: { id: true, fullName: true, status: true },
    } satisfies Prisma.InstagramConversation$leadsArgs;
  }
}

/** The other side wrote last. Mirrored by InstagramFilter.UNANSWERED. */
function isUnanswered(c: {
  lastInboundAt: Date | null;
  lastMessageAt: Date | null;
}): boolean {
  return (
    !!c.lastInboundAt && !!c.lastMessageAt && c.lastInboundAt >= c.lastMessageAt
  );
}
