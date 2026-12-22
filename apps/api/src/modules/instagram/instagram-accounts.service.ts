import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Prisma } from '@/generated/prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AuthUser } from '@/common/types/auth-user.type';
import { openSecret, sealSecret } from '@/common/utils/secret-box.util';
import {
  IgProfile,
  InstagramApiError,
  InstagramApiService,
} from './instagram-api.service';
import { LeadAgentService } from './lead-agent.service';
import { ConnectInstagramDto, InstagramRoutingDto } from './dto/instagram.dto';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Tokens last 60 days and can be renewed from the second day on. */
const REFRESH_EVERY_DAYS = 7;

// Never the token, not even sealed.
const ACCOUNT_SELECT = {
  id: true,
  username: true,
  connectedAt: true,
  lastSyncedAt: true,
  lastError: true,
  tokenExpiresAt: true,
  branch: { select: { id: true, name: true } },
  manager: { select: { id: true, fullName: true } },
} satisfies Prisma.InstagramAccountSelect;

@Injectable()
export class InstagramAccountsService {
  private readonly logger = new Logger(InstagramAccountsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly api: InstagramApiService,
    private readonly agent: LeadAgentService,
  ) {}

  async list(user: AuthUser) {
    const accounts = await this.prisma.instagramAccount.findMany({
      where: { companyId: user.companyId, disconnectedAt: null },
      select: ACCOUNT_SELECT,
      orderBy: { connectedAt: 'asc' },
    });
    return { agentConfigured: this.agent.isConfigured(), accounts };
  }

  async connect(user: AuthUser, dto: ConnectInstagramDto) {
    const { companyId } = user;
    const routing = await this.checkRouting(companyId, {
      branchId: dto.branchId ?? null,
      managerId: dto.managerId ?? null,
    });
    const profile = await this.readProfile(dto.accessToken);

    const connection = {
      username: profile.username,
      accessToken: sealSecret(dto.accessToken),
      tokenRefreshedAt: null,
      tokenExpiresAt: null,
      connectedById: user.id,
      connectedAt: new Date(),
      disconnectedAt: null,
      lastSyncedAt: null,
      lastError: null,
      ...routing,
    };
    try {
      return await this.prisma.instagramAccount.upsert({
        where: {
          companyId_igUserId: { companyId, igUserId: profile.igUserId },
        },
        create: { companyId, igUserId: profile.igUserId, ...connection },
        update: connection,
        select: ACCOUNT_SELECT,
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'This Instagram account is already connected to another company',
        );
      }
      throw error;
    }
  }

  async update(user: AuthUser, id: string, dto: InstagramRoutingDto) {
    const account = await this.find(user, id);
    const routing = await this.checkRouting(user.companyId, {
      branchId: dto.branchId === undefined ? account.branchId : dto.branchId,
      managerId:
        dto.managerId === undefined ? account.managerId : dto.managerId,
    });
    return this.prisma.instagramAccount.update({
      where: { id },
      data: routing,
      select: ACCOUNT_SELECT,
    });
  }

  async disconnect(user: AuthUser, id: string) {
    await this.find(user, id);
    await this.prisma.$transaction([
      this.prisma.instagramAccount.update({
        where: { id },
        data: {
          disconnectedAt: new Date(),
          accessToken: null,
          tokenExpiresAt: null,
          lastError: null,
        },
      }),
      this.prisma.instagramConversation.updateMany({
        where: { accountId: id },
        data: { triageDueAt: null },
      }),
    ]);
    return { success: true };
  }

  @Cron(CronExpression.EVERY_DAY_AT_4AM)
  async refreshTokens() {
    const now = Date.now();
    const accounts = await this.prisma.instagramAccount.findMany({
      where: {
        disconnectedAt: null,
        accessToken: { not: null },
        OR: [
          {
            tokenRefreshedAt: null,
            connectedAt: { lt: new Date(now - DAY_MS) },
          },
          {
            tokenRefreshedAt: {
              lt: new Date(now - REFRESH_EVERY_DAYS * DAY_MS),
            },
          },
        ],
      },
    });
    for (const account of accounts) {
      try {
        const fresh = await this.api.refreshToken(
          openSecret(account.accessToken),
        );
        // Only over the token it came from: the account may have been
        // disconnected or given another one meanwhile.
        await this.prisma.instagramAccount.updateMany({
          where: { id: account.id, accessToken: account.accessToken },
          data: {
            accessToken: sealSecret(fresh.accessToken),
            tokenRefreshedAt: new Date(),
            tokenExpiresAt: new Date(
              Date.now() + fresh.expiresInSeconds * 1000,
            ),
          },
        });
      } catch (error) {
        // Tried again tomorrow; there are weeks left before it runs out.
        this.logger.error(
          `Could not renew the Instagram token of @${account.username}: ${(error as Error).message}`,
        );
      }
    }
  }

  private async find(user: AuthUser, id: string) {
    const account = await this.prisma.instagramAccount.findFirst({
      where: { id, companyId: user.companyId, disconnectedAt: null },
    });
    if (!account) throw new NotFoundException('Instagram account not found');
    return account;
  }

  private async readProfile(token: string): Promise<IgProfile> {
    try {
      return await this.api.getProfile(token);
    } catch (error) {
      if (!(error instanceof InstagramApiError)) throw error;
      if (error.status === 0 || error.status >= 500) {
        throw new BadGatewayException(error.message);
      }
      throw new BadRequestException(
        `Instagram did not accept this token: ${error.message}`,
      );
    }
  }

  /** A manager tied to a branch only sees that branch's leads. */
  private async checkRouting(
    companyId: string,
    routing: { branchId: string | null; managerId: string | null },
  ) {
    let { branchId } = routing;
    if (routing.managerId) {
      const manager = await this.prisma.user.findFirst({
        where: { id: routing.managerId, companyId, isActive: true },
        select: { branchId: true },
      });
      if (!manager) throw new BadRequestException('Manager not assignable');
      if (manager.branchId && branchId && manager.branchId !== branchId) {
        throw new BadRequestException('The manager works in another branch');
      }
      branchId ??= manager.branchId;
    }
    if (branchId) {
      const branch = await this.prisma.branch.findFirst({
        where: { id: branchId, companyId, deactivatedAt: null },
        select: { id: true },
      });
      if (!branch) {
        throw new BadRequestException(
          'Branch does not belong to your company or is deactivated',
        );
      }
    }
    return { branchId, managerId: routing.managerId };
  }
}
