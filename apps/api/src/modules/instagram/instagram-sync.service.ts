import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import {
  InstagramAccount,
  InstagramMessageDirection,
  Lead,
  Prisma,
} from '@/generated/prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { openSecret } from '@/common/utils/secret-box.util';
import { TasksService } from '@/modules/tasks/tasks.service';
import {
  IgConversationRef,
  IgMessage,
  InstagramApiError,
  InstagramApiService,
} from './instagram-api.service';
import { currentLead } from './current-lead';
import { InstagramNotifierService } from './instagram-notifier.service';

/** Instagram gives details of a conversation's 20 latest messages only. */
const READABLE_MESSAGES = 20;
/** Read again a little of what the last sync covered, for clock differences. */
const OVERLAP_MS = 5 * 60 * 1000;
/** How far back the first sync goes, so the inbox doesn't start empty. */
const HISTORY_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Reads new Direct messages every minute. Asking Instagram, rather than
 * having it call us (webhooks), works for a CRM on a company's own network:
 * no public address or certificate is needed.
 */
@Injectable()
export class InstagramSyncService {
  private readonly logger = new Logger(InstagramSyncService.name);
  /** Accounts being read now. A first sync can take many minutes. */
  private readonly running = new Set<string>();
  /** Instagram allows 2 calls a second per account. */
  pauseMs = 550;

  constructor(
    private readonly prisma: PrismaService,
    private readonly api: InstagramApiService,
    private readonly notifier: InstagramNotifierService,
    private readonly tasks: TasksService,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async syncAll() {
    try {
      const accounts = await this.prisma.instagramAccount.findMany({
        where: {
          disconnectedAt: null,
          accessToken: { not: null },
          company: { suspendedAt: null, deletedAt: null },
        },
      });
      await Promise.all(
        accounts
          // Still busy since an earlier minute.
          .filter((account) => !this.running.has(account.id))
          .map((account) => this.syncAccount(account)),
      );
    } catch (error) {
      this.logger.error('Instagram sync failed', error as Error);
    }
  }

  async syncAccount(account: InstagramAccount) {
    const startedAt = new Date();
    this.running.add(account.id);
    try {
      const token = openSecret(account.accessToken);
      const since = new Date(
        account.lastSyncedAt
          ? account.lastSyncedAt.getTime() - OVERLAP_MS
          : account.connectedAt.getTime() - HISTORY_MS,
      );
      const conversations = await this.api.listConversations(token, since);
      for (const ref of conversations) {
        try {
          await this.syncConversation(account, token, ref);
        } catch (error) {
          if (error instanceof InstagramApiError && error.isAboutOneObject) {
            this.logger.warn(
              `Skipped an Instagram conversation of @${account.username}: ${error.message}`,
            );
            continue;
          }
          throw error;
        }
      }
      await this.prisma.instagramAccount.updateMany({
        where: { id: account.id },
        data: { lastSyncedAt: startedAt, lastError: null },
      });
    } catch (error) {
      // lastSyncedAt stays, so the next run covers what this one missed.
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Instagram sync of @${account.username}: ${message}`);
      await this.prisma.instagramAccount.updateMany({
        where: { id: account.id },
        data: {
          lastError:
            error instanceof InstagramApiError
              ? message
              : 'The sync failed. Try connecting the account again.',
        },
      });
    } finally {
      this.running.delete(account.id);
    }
  }

  private async syncConversation(
    account: InstagramAccount,
    token: string,
    ref: IgConversationRef,
  ) {
    await this.pause();
    const listed = (await this.api.listMessages(token, ref.id))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, READABLE_MESSAGES);
    const listedIds = listed.map((m) => m.id);
    const known = await this.prisma.instagramMessage.findMany({
      where: {
        igMessageId: { in: listedIds },
        conversation: { accountId: account.id, igConversationId: ref.id },
      },
      select: { igMessageId: true },
    });
    const knownIds = new Set(known.map((m) => m.igMessageId));

    const fresh: IgMessage[] = [];
    for (const { id } of listed) {
      if (knownIds.has(id)) continue;
      await this.pause();
      try {
        fresh.push(await this.api.getMessage(token, id));
      } catch (error) {
        // Unsent since, or of a kind the API doesn't show.
        if (error instanceof InstagramApiError && error.isAboutOneObject) {
          continue;
        }
        throw error;
      }
    }
    if (fresh.length > 0) {
      await this.store(account, ref.id, fresh.reverse());
    }
  }

  /** `messages` are oldest first. */
  private async store(
    account: InstagramAccount,
    igConversationId: string,
    messages: IgMessage[],
  ) {
    const isOurs = (person?: { id: string; username?: string }) =>
      person?.id === account.igUserId || person?.username === account.username;
    const participant = messages
      .flatMap((m) => [m.from, ...m.to])
      .find((person) => person && !isOurs(person));
    // Notes to self, or an unknown sender.
    if (!participant) return;

    const inbound = messages.filter((m) => m.from && !isOurs(m.from));
    const lastInbound = inbound[inbound.length - 1]?.createdAt;
    const answers = messages.filter((m) => !m.from || isOurs(m.from));
    const lastAnswer = answers[answers.length - 1]?.createdAt;
    // History read on connecting is not news to anyone.
    const hasNews = !!lastInbound && lastInbound >= account.connectedAt;

    const { conversation, lead } = await this.prisma.$transaction(
      async (db) => {
        const where = {
          accountId_igConversationId: {
            accountId: account.id,
            igConversationId,
          },
        };
        const before = await db.instagramConversation.findUnique({ where });
        const seen: Prisma.InstagramConversationUncheckedUpdateInput = {
          username: participant.username ?? before?.username,
          lastMessageAt: latest(
            before?.lastMessageAt,
            messages[messages.length - 1].createdAt,
          ),
          lastInboundAt: latest(before?.lastInboundAt, lastInbound),
        };
        const conversation = await db.instagramConversation.upsert({
          where,
          create: {
            ...(seen as Prisma.InstagramConversationUncheckedCreateInput),
            companyId: account.companyId,
            accountId: account.id,
            igConversationId,
            participantId: participant.id,
          },
          update: seen,
        });

        for (const message of messages) {
          await db.instagramMessage.createMany({
            data: {
              conversationId: conversation.id,
              igMessageId: message.id,
              direction: answers.includes(message)
                ? InstagramMessageDirection.OUT
                : InstagramMessageDirection.IN,
              text: message.text,
              sentAt: message.createdAt,
            },
            skipDuplicates: true,
          });
        }
        const lead = await currentLead(db, conversation.id);
        if (lead && lastAnswer) await this.markAnswered(db, lead, lastAnswer);
        return { conversation, lead };
      },
    );

    if (hasNews) {
      await this.notifier.newMessage(
        { ...conversation, branchId: account.branchId },
        lead,
      );
    }
  }

  /**
   * People answer in Instagram itself, so an answer read from there is what
   * marks the lead as contacted and closes its "reply" task.
   */
  private async markAnswered(
    db: Prisma.TransactionClient,
    lead: Lead,
    answeredAt: Date,
  ) {
    await db.lead.update({
      where: { id: lead.id },
      data: { lastContactAt: latest(lead.lastContactAt, answeredAt) },
    });
    if (!lead.managerId) return;
    await this.tasks.completeAutomatedTasks(db, {
      companyId: lead.companyId,
      templateKey: 'instagramReply',
      leadId: lead.id,
      // Instagram doesn't say who answered; the task was the manager's.
      actorId: lead.managerId,
    });
  }

  private pause() {
    return new Promise((resolve) => setTimeout(resolve, this.pauseMs));
  }
}

function latest(a?: Date | null, b?: Date | null): Date | undefined {
  if (!a || !b) return a ?? b ?? undefined;
  return a > b ? a : b;
}
