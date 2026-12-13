import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { DealStatus, Prisma } from '@/generated/prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AuthUser } from '@/common/types/auth-user.type';
import { DealMapper } from '../mappers/deal.mapper';
import { DEAL_DETAILS_INCLUDE } from '../deal.constants';
import { DealNotFoundException } from '../exceptions';
import { SetCoBuyersDto } from '../dto/set-co-buyers.dto';
import { DealActivityService } from './deal-activity.service';

/**
 * Co-buyers (a spouse, relatives, partners) named on the contract next to
 * the deal's own client. Set while the deal is reserved: once the contract
 * is signed, who owns the unit is fixed by it.
 */
@Injectable()
export class DealBuyersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mapper: DealMapper,
    private readonly activityService: DealActivityService,
  ) {}

  async set(user: AuthUser, dealId: string, dto: SetCoBuyersDto) {
    if (!user.companyId) {
      throw new ForbiddenException('User does not belong to a company');
    }
    const companyId = user.companyId;
    const ids = dto.coBuyers.map((b) => b.clientId);
    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException('A co-buyer is listed twice.');
    }
    const withShare = dto.coBuyers.filter((b) => b.sharePercent != null);
    if (withShare.length > 0 && withShare.length < dto.coBuyers.length) {
      throw new BadRequestException(
        'Give every co-buyer a share, or none: shared ownership needs them all.',
      );
    }
    const shareSum = withShare.reduce(
      (sum, b) => sum.plus(b.sharePercent),
      new Prisma.Decimal(0),
    );
    if (shareSum.greaterThanOrEqualTo(100)) {
      throw new BadRequestException(
        "Co-buyers' shares must leave a share for the main buyer (under 100% in all).",
      );
    }

    const result = await this.prisma.$transaction(async (db) => {
      const deal = await db.deal.findFirst({
        where: {
          id: dealId,
          companyId,
          ...(user.isBranchScoped ? { branchId: user.branchId } : {}),
        },
        include: { coBuyers: { include: { client: true } } },
      });
      if (!deal) throw new DealNotFoundException(dealId);
      if (deal.status !== DealStatus.RESERVED) {
        throw new ConflictException(
          'Buyers can only change while the deal is reserved: a signed contract fixes them.',
        );
      }
      if (ids.includes(deal.clientId)) {
        throw new BadRequestException(
          "The deal's own client is already its main buyer.",
        );
      }

      const clients = await db.client.findMany({
        where: { id: { in: ids }, companyId, deletedAt: null },
        select: { id: true, fullName: true },
      });
      if (clients.length !== ids.length) {
        throw new BadRequestException('A co-buyer was not found.');
      }

      await db.dealBuyer.deleteMany({ where: { dealId } });
      if (dto.coBuyers.length > 0) {
        await db.dealBuyer.createMany({
          data: dto.coBuyers.map((b, index) => ({
            dealId,
            clientId: b.clientId,
            sharePercent: b.sharePercent ?? null,
            order: index + 1,
          })),
        });
      }

      const nameOf = (id: string) =>
        clients.find((c) => c.id === id)?.fullName ?? id;
      await this.activityService.coBuyersChanged({
        db,
        companyId,
        userId: user.id,
        dealId,
        clientId: deal.clientId,
        metadata: {
          before: deal.coBuyers.map((b) => ({
            clientId: b.clientId,
            fullName: b.client.fullName,
            sharePercent:
              b.sharePercent == null ? null : Number(b.sharePercent),
          })),
          after: dto.coBuyers.map((b) => ({
            clientId: b.clientId,
            fullName: nameOf(b.clientId),
            sharePercent: b.sharePercent ?? null,
          })),
        },
      });

      return db.deal.findUniqueOrThrow({
        where: { id: dealId },
        include: DEAL_DETAILS_INCLUDE,
      });
    });

    return this.mapper.toDetails(result);
  }
}
