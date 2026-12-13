import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import {
  ActivityAction,
  ActivityType,
  DealStatus,
  PaymentScheduleStatus,
  Prisma,
} from '@/generated/prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AuthUser } from '@/common/types/auth-user.type';
import { endOfToday } from '@/common/utils/day-bounds.util';
import { activityText } from '@/modules/activities/activity-templates';
import { DealMapper } from '../mappers/deal.mapper';
import { DEAL_DETAILS_INCLUDE, formatMoney } from '../deal.constants';
import { DealNotFoundException } from '../exceptions';
import { RemeasureDealDto } from '../dto/remeasure-deal.dto';
import { HandOverDealDto } from '../dto/hand-over-deal.dto';
import { DealActivityService } from './deal-activity.service';
import { DealsService } from './deals.service';

/** A contract is signed: the unit is the buyer's to measure and hand over. */
const SIGNED: DealStatus[] = [
  DealStatus.CONTRACT_SIGNED,
  DealStatus.ACTIVE,
  DealStatus.COMPLETED,
];

type ScheduleRow = {
  id: string;
  amount: Prisma.Decimal;
  paidAmount: Prisma.Decimal;
  status: PaymentScheduleStatus;
  order: number;
};

/**
 * Takes `cut` off the unpaid part of a schedule, last installment first, so
 * the dates nearest now stay as agreed. Returns the rows to change: a row
 * left with nothing to pay is PAID if something was paid on it, and goes
 * (deleted) if nothing was.
 */
export function shrinkSchedule(
  rows: ScheduleRow[],
  cut: Prisma.Decimal,
): {
  id: string;
  amount: Prisma.Decimal;
  status: PaymentScheduleStatus;
  remove: boolean;
}[] {
  const changes: {
    id: string;
    amount: Prisma.Decimal;
    status: PaymentScheduleStatus;
    remove: boolean;
  }[] = [];
  let left = cut;
  for (const row of [...rows].sort((a, b) => b.order - a.order)) {
    if (left.lessThanOrEqualTo(0)) break;
    const unpaid = row.amount.minus(row.paidAmount);
    if (unpaid.lessThanOrEqualTo(0)) continue;
    const take = Prisma.Decimal.min(unpaid, left);
    left = left.minus(take);
    const amount = row.amount.minus(take);
    const settled = amount.lessThanOrEqualTo(row.paidAmount);
    changes.push({
      id: row.id,
      amount,
      status: settled ? PaymentScheduleStatus.PAID : row.status,
      remove: settled && row.paidAmount.lessThanOrEqualTo(0),
    });
  }
  return changes;
}

/**
 * After the building is finished: the survey's real area settles the price
 * (обмер), and the keys go to the buyer (передача). Both need a signed
 * contract; neither sends documents yet.
 */
@Injectable()
export class DealHandoverService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mapper: DealMapper,
    private readonly activityService: DealActivityService,
    private readonly dealsService: DealsService,
  ) {}

  /**
   * Settles the difference between the area the contract was priced on and
   * the surveyed one, at the contract's price per m². The sale price moves
   * by that amount and the unit takes its real area. A surcharge on a deal
   * with a schedule becomes one more installment; money owed back comes off
   * the unpaid installments, last first, and anything paid beyond the new
   * price is the client's to be refunded.
   */
  async remeasure(user: AuthUser, dealId: string, dto: RemeasureDealDto) {
    if (!user.companyId) {
      throw new ForbiddenException('User does not belong to a company');
    }
    const companyId = user.companyId;
    if (new Date(dto.measuredAt) > endOfToday(user.company?.timezone)) {
      throw new BadRequestException("The survey can't be dated in the future.");
    }

    const result = await this.prisma.$transaction(async (db) => {
      const deal = await db.deal.findFirst({
        where: {
          id: dealId,
          companyId,
          ...(user.isBranchScoped ? { branchId: user.branchId } : {}),
        },
        include: {
          unit: { select: { id: true, area: true } },
          remeasure: { select: { id: true } },
          paymentSchedules: {
            where: { deletedAt: null },
            select: {
              id: true,
              amount: true,
              paidAmount: true,
              status: true,
              order: true,
            },
          },
        },
      });
      if (!deal) throw new DealNotFoundException(dealId);
      if (!SIGNED.includes(deal.status)) {
        throw new ConflictException(
          'A unit is remeasured once its contract is signed.',
        );
      }
      if (deal.remeasure) {
        throw new ConflictException('This deal has already been remeasured.');
      }

      const contractArea = new Prisma.Decimal(deal.unit.area);
      const actualArea = new Prisma.Decimal(dto.actualArea);
      const pricePerSqm =
        dto.pricePerSqm != null
          ? new Prisma.Decimal(dto.pricePerSqm)
          : deal.salePrice.dividedBy(contractArea).toDecimalPlaces(2);
      const amount = actualArea
        .minus(contractArea)
        .times(pricePerSqm)
        .toDecimalPlaces(2);
      const salePrice = deal.salePrice.plus(amount);
      if (salePrice.lessThanOrEqualTo(0)) {
        throw new BadRequestException(
          'The new area would leave the unit with no price.',
        );
      }

      const schedule = deal.paymentSchedules;
      if (amount.greaterThan(0) && schedule.length > 0) {
        if (!dto.surchargeDueDate) {
          throw new BadRequestException(
            'The deal pays by schedule: give the day the surcharge is due.',
          );
        }
        await db.paymentSchedule.create({
          data: {
            dealId,
            dueDate: new Date(dto.surchargeDueDate),
            amount,
            paidAmount: 0,
            status: PaymentScheduleStatus.PENDING,
            order: Math.max(...schedule.map((s) => s.order)) + 1,
          },
        });
      } else if (amount.lessThan(0) && schedule.length > 0) {
        for (const change of shrinkSchedule(schedule, amount.negated())) {
          await db.paymentSchedule.update({
            where: { id: change.id },
            data: {
              amount: change.amount,
              status: change.status,
              ...(change.remove && { deletedAt: new Date() }),
            },
          });
        }
      }

      await db.dealRemeasure.create({
        data: {
          dealId,
          contractArea,
          actualArea,
          pricePerSqm,
          amount,
          measuredAt: new Date(dto.measuredAt),
          note: dto.note,
          recordedById: user.id,
        },
      });
      await db.deal.update({
        where: { id: dealId },
        data: {
          salePrice,
          // A surcharge on a finished sale opens it again until it's paid.
          ...(deal.status === DealStatus.COMPLETED &&
            amount.greaterThan(0) && { status: DealStatus.ACTIVE }),
        },
      });
      await db.unit.update({
        where: { id: deal.unit.id },
        data: { area: actualArea },
      });

      const sign = amount.greaterThan(0) ? '+' : '';
      await this.activityService.create({
        db,
        companyId,
        userId: user.id,
        dealId,
        clientId: deal.clientId,
        action: ActivityAction.UPDATED_DEAL,
        type: ActivityType.DEAL_UPDATED,
        ...activityText('dealRemeasured', {
          area: actualArea.toString(),
          amount: `${sign}${formatMoney(amount, user.company?.currency)}`,
        }),
        metadata: {
          contractArea: contractArea.toNumber(),
          actualArea: actualArea.toNumber(),
          pricePerSqm: pricePerSqm.toNumber(),
          amount: amount.toNumber(),
        },
      });

      // Less to pay can finish a deal in installments.
      if (deal.status === DealStatus.ACTIVE && amount.lessThan(0)) {
        await this.dealsService.tryCompleteWithinTransaction(db, user, dealId);
      }

      return db.deal.findUniqueOrThrow({
        where: { id: dealId },
        include: DEAL_DETAILS_INCLUDE,
      });
    });

    return this.mapper.toDetails(result);
  }

  /** Records the keys handed over to the buyer, once. */
  async handOver(user: AuthUser, dealId: string, dto: HandOverDealDto) {
    if (!user.companyId) {
      throw new ForbiddenException('User does not belong to a company');
    }
    const companyId = user.companyId;
    if (new Date(dto.handedOverAt) > endOfToday(user.company?.timezone)) {
      throw new BadRequestException("Handover can't be dated in the future.");
    }

    const result = await this.prisma.$transaction(async (db) => {
      const deal = await db.deal.findFirst({
        where: {
          id: dealId,
          companyId,
          ...(user.isBranchScoped ? { branchId: user.branchId } : {}),
        },
      });
      if (!deal) throw new DealNotFoundException(dealId);
      if (!SIGNED.includes(deal.status)) {
        throw new ConflictException(
          'Keys are handed over once the contract is signed.',
        );
      }
      if (deal.handedOverAt) {
        throw new ConflictException('The keys have already been handed over.');
      }

      await db.deal.update({
        where: { id: dealId },
        data: {
          handedOverAt: new Date(dto.handedOverAt),
          handoverNote: dto.note,
          handedOverById: user.id,
        },
      });
      await this.activityService.create({
        db,
        companyId,
        userId: user.id,
        dealId,
        clientId: deal.clientId,
        action: ActivityAction.UPDATED_DEAL,
        type: ActivityType.DEAL_UPDATED,
        ...activityText('dealHandedOver'),
        metadata: { handedOverAt: dto.handedOverAt },
      });

      return db.deal.findUniqueOrThrow({
        where: { id: dealId },
        include: DEAL_DETAILS_INCLUDE,
      });
    });

    return this.mapper.toDetails(result);
  }
}
