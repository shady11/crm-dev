import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import {
  InstagramMessageDirection,
  InstagramVerdict,
} from '@/generated/prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { LeadAgentResult, LeadAgentService } from './lead-agent.service';
import { currentLead, InstagramLeadsService } from './instagram-leads.service';

const EVERY_MS = 10 * 1000;
const BATCH = 10;
/** Longer than one look can take; after it, a look cut short is repeated. */
const LEASE_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 3;
const RETRY_MS = 60 * 1000;
const CONTEXT_MESSAGES = 30;
const MAX_PROJECTS = 50;

/**
 * Has the lead agent look at conversations with new messages, and makes
 * leads of the ones it picks. When the agent can't answer, the conversation
 * becomes a lead anyway: a manager sorting out a wrong one costs less than
 * a buyer nobody saw.
 */
@Injectable()
export class InstagramTriageService {
  private readonly logger = new Logger(InstagramTriageService.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly agent: LeadAgentService,
    private readonly leads: InstagramLeadsService,
  ) {}

  @Interval(EVERY_MS)
  async runDue() {
    if (this.running) return;
    this.running = true;
    try {
      const due = await this.prisma.instagramConversation.findMany({
        where: {
          triageDueAt: { lte: new Date() },
          company: { suspendedAt: null, deletedAt: null },
        },
        orderBy: { triageDueAt: 'asc' },
        take: BATCH,
        select: { id: true, triageDueAt: true, triageAttempts: true },
      });
      await Promise.all(due.map((conversation) => this.look(conversation)));
    } catch (error) {
      this.logger.error('Instagram triage failed', error as Error);
    } finally {
      this.running = false;
    }
  }

  private async look(due: {
    id: string;
    triageDueAt: Date;
    triageAttempts: number;
  }) {
    const lease = new Date(Date.now() + LEASE_MS);
    const claimed = await this.prisma.instagramConversation.updateMany({
      where: { id: due.id, triageDueAt: due.triageDueAt },
      data: { triageDueAt: lease, triageAttempts: { increment: 1 } },
    });
    if (claimed.count === 0) return;
    // Matches only while no newer message has asked for another look.
    const mine = { id: due.id, triageDueAt: lease };

    try {
      await this.decide(due.id);
      await this.prisma.instagramConversation.updateMany({
        where: mine,
        data: { triageDueAt: null },
      });
    } catch (error) {
      this.logger.error(
        `Lead agent failed on conversation ${due.id}`,
        error as Error,
      );
      const lastTry = due.triageAttempts + 1 >= MAX_ATTEMPTS;
      if (lastTry) await this.leads.createFromConversation(due.id, null);
      await this.prisma.instagramConversation.updateMany({
        where: mine,
        data: {
          triageDueAt: lastTry ? null : new Date(Date.now() + RETRY_MS),
        },
      });
    }
  }

  private async decide(conversationId: string) {
    const lead = await currentLead(this.prisma, conversationId);
    // Once there's a lead with a number, a person takes it from there.
    if (lead?.phone) return;
    if (!this.agent.isConfigured()) {
      if (!lead) await this.leads.createFromConversation(conversationId, null);
      return;
    }

    const result = await this.read(conversationId);
    if (lead) {
      await this.leads.enrich(lead.id, result.details);
      return;
    }
    if (result.verdict === 'LEAD') {
      await this.leads.createFromConversation(conversationId, result.details);
    }
    await this.prisma.instagramConversation.update({
      where: { id: conversationId },
      data: {
        verdict: InstagramVerdict[result.verdict],
        verdictReason: result.reason,
      },
    });
  }

  /** What the agent makes of the conversation; stores nothing. */
  async read(conversationId: string): Promise<LeadAgentResult> {
    const conversation =
      await this.prisma.instagramConversation.findUniqueOrThrow({
        where: { id: conversationId },
        include: {
          company: { select: { name: true, currency: true, locale: true } },
          messages: { orderBy: { sentAt: 'desc' }, take: CONTEXT_MESSAGES },
        },
      });
    const projects = await this.prisma.project.findMany({
      where: { companyId: conversation.companyId, deletedAt: null },
      select: { id: true, name: true },
      orderBy: { createdAt: 'desc' },
      take: MAX_PROJECTS,
    });
    return this.agent.read({
      companyName: conversation.company.name,
      currency: conversation.company.currency,
      locale: conversation.company.locale,
      projects,
      messages: conversation.messages.reverse().map((m) => ({
        fromClient: m.direction === InstagramMessageDirection.IN,
        text: m.text,
      })),
    });
  }
}
