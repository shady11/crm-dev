import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import {
  DealStatus,
  NotificationEntityType,
  NotificationType,
  PaymentScheduleStatus,
  PaymentType,
  Prisma,
} from '@/generated/prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AuthUser } from '@/common/types/auth-user.type';
import { DealDomainService } from '../deal-domain.service';
import { DealActivityService } from '../deal-activity.service';
import { DealsService } from '../deals.service';
import { DealMapper } from '../../mappers/deal.mapper';
import { DEAL_DETAILS_INCLUDE, formatMoney } from '../../deal.constants';
import {
  DealNotFoundException,
  OffsetPaymentInvalidException,
  PaymentDateInFutureException,
} from '../../exceptions';
import { CreatePaymentDto } from '../../dto/payments/create-payment.dto';
import { NotificationsService } from '@/modules/notifications/notifications.service';
import { endOfToday } from '@/common/utils/day-bounds.util';
import { ReceiptNumberService } from './receipt-number.service';
import { isOffset } from './offset';

@Injectable()
export class PaymentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mapper: DealMapper,
    private readonly domain: DealDomainService,
    private readonly activityService: DealActivityService,
    private readonly dealsService: DealsService,
    private readonly notifications: NotificationsService,
    private readonly receiptNumbers: ReceiptNumberService,
  ) {}

  async create(user: AuthUser, dealId: string, dto: CreatePaymentDto) {
    if (!user.companyId) {
      throw new ForbiddenException('User does not belong to a company');
    }

    const companyId = user.companyId;
    const isRefund = dto.paymentType === PaymentType.REFUND;

    // Money not yet received can't be recorded: a payment dated next
    // month would count as collected this month on every dashboard.
    const paidAt = new Date(dto.paidAt);
    if (paidAt > endOfToday(user.company?.timezone)) {
      throw new PaymentDateInFutureException();
    }

    const fx = foreignCurrency(dto, user.company?.currency);
    const offset = isOffset(dto.paymentMethod);
    if (offset && fx) {
      throw new OffsetPaymentInvalidException('noForeignCurrency');
    }
    if (offset && (dto.note?.trim().length ?? 0) < 3) {
      throw new OffsetPaymentInvalidException('noteRequired');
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

      const paidAgg = await db.payment.aggregate({
        where: { dealId, deletedAt: null },
        _sum: { amount: true },
      });
      const totalPaid = paidAgg._sum.amount ?? new Prisma.Decimal(0);

      // dto.amount is always a positive magnitude from the client; refunds are
      // negated here so the stored amount is signed and SUM(payments.amount)
      // is always the correct net figure with no special-casing downstream.
      const magnitude = new Prisma.Decimal(dto.amount);

      // A completed sale takes no more money, but a remeasure that made the
      // unit smaller can leave it paid beyond its price: that excess, and
      // no more, can be refunded.
      const refundsExcess =
        isRefund &&
        deal.status === DealStatus.COMPLETED &&
        totalPaid.minus(magnitude).greaterThanOrEqualTo(deal.salePrice);
      if (!refundsExcess) this.domain.ensureCanRecordPayment(deal, isRefund);
      const signedAmount = isRefund ? magnitude.negated() : magnitude;

      this.domain.ensurePaymentWithinBalance(deal, totalPaid, signedAmount);

      await db.payment.create({
        data: {
          dealId,
          userId: user.id,
          amount: signedAmount,
          ...(fx && {
            receivedCurrency: fx.currency,
            receivedAmount: isRefund ? fx.amount.negated() : fx.amount,
            exchangeRate: fx.amount.dividedBy(magnitude).toDecimalPlaces(8),
          }),
          paymentMethod: dto.paymentMethod,
          paymentType: dto.paymentType,
          paidAt,
          reference: dto.reference,
          note: dto.note,
          // Money in gets a receipt number; a refund isn't a receipt, and
          // a set-off brought no money in to give one for.
          receiptNumber:
            isRefund || offset
              ? null
              : await this.receiptNumbers.next(db, companyId),
        },
      });

      if (deal.managerId) {
        await this.notifications.create({
          companyId,
          userId: deal.managerId,
          type: NotificationType.PAYMENT_RECEIVED,
          title: isRefund
            ? `Refund issued for deal ${deal.dealNumber}`
            : `Payment received for deal ${deal.dealNumber}`,
          message: formatMoney(magnitude, user.company?.currency),
          templateKey: isRefund ? 'refundIssued' : 'paymentReceived',
          params: {
            dealNumber: deal.dealNumber,
            amount: magnitude.toNumber(),
            currency: user.company?.currency ?? null,
          },
          entityType: NotificationEntityType.DEAL,
          entityId: dealId,
        });
      }

      // Apply forward payments against outstanding schedule installments, in
      // order. Refunds are NOT applied here — reopening specific installments
      // against a refund is a product-policy question (see US-D6), not something
      // to infer silently. A refund still affects totalPaid/balance via the
      // signed amount above; it just doesn't rewrite schedule rows.
      if (!isRefund) {
        let remainingToApply = signedAmount;

        const schedules = await db.paymentSchedule.findMany({
          where: {
            dealId,
            deletedAt: null,
            status: {
              in: [
                PaymentScheduleStatus.PENDING,
                PaymentScheduleStatus.PARTIAL,
                PaymentScheduleStatus.OVERDUE,
              ],
            },
          },
          orderBy: { order: 'asc' },
        });

        for (const schedule of schedules) {
          if (remainingToApply.lessThanOrEqualTo(0)) break;

          const due = schedule.amount.minus(schedule.paidAmount);
          const applied = Prisma.Decimal.min(due, remainingToApply);
          const newPaidAmount = schedule.paidAmount.plus(applied);

          // A part-payment on an overdue installment leaves the rest
          // overdue. Every overdue figure (dashboard, attention list,
          // deals filter) keys off status OVERDUE, so PARTIAL here
          // would hide the remainder until the next reminder run.
          await db.paymentSchedule.update({
            where: { id: schedule.id },
            data: {
              paidAmount: newPaidAmount,
              status: newPaidAmount.greaterThanOrEqualTo(schedule.amount)
                ? PaymentScheduleStatus.PAID
                : schedule.status === PaymentScheduleStatus.OVERDUE
                  ? PaymentScheduleStatus.OVERDUE
                  : PaymentScheduleStatus.PARTIAL,
            },
          });

          remainingToApply = remainingToApply.minus(applied);
        }
      }

      if (isRefund) {
        await this.activityService.paymentRefunded({
          db,
          companyId,
          userId: user.id,
          dealId,
          clientId: deal.clientId,
          metadata: {
            amount: magnitude.toNumber(),
            paymentMethod: dto.paymentMethod,
            ...fxMetadata(fx),
          },
        });
      } else {
        await this.activityService.paymentReceived({
          db,
          companyId,
          userId: user.id,
          dealId,
          clientId: deal.clientId,
          metadata: {
            amount: magnitude.toNumber(),
            paymentMethod: dto.paymentMethod,
            paymentType: dto.paymentType,
            ...fxMetadata(fx),
          },
        });

        // Only a forward payment can push a deal to completion — a refund
        // reduces totalPaid, so it can never satisfy ensureCanComplete.
        await this.dealsService.tryCompleteWithinTransaction(db, user, dealId);
      }

      return db.deal.findUniqueOrThrow({
        where: { id: dealId },
        include: DEAL_DETAILS_INCLUDE,
      });
    });

    return this.mapper.toDetails(result);
  }
}

type ForeignAmount = { currency: string; amount: Prisma.Decimal };

/**
 * The foreign-currency side of a payment, or null for a plain one. Both
 * fields or neither, a real ISO code, and not the company's own currency
 * (that is just a normal payment).
 */
export function foreignCurrency(
  dto: Pick<CreatePaymentDto, 'receivedCurrency' | 'receivedAmount'>,
  companyCurrency: string | null | undefined,
): ForeignAmount | null {
  const { receivedCurrency, receivedAmount } = dto;
  if (receivedCurrency == null && receivedAmount == null) return null;
  if (receivedCurrency == null || receivedAmount == null) {
    throw new BadRequestException(
      'Give both the received currency and the received amount, or neither.',
    );
  }
  const own = (companyCurrency ?? 'KGS').toUpperCase();
  if (receivedCurrency === own) {
    throw new BadRequestException(
      `${own} is the company currency: record it as a normal payment.`,
    );
  }
  try {
    new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: receivedCurrency,
    });
  } catch {
    throw new BadRequestException(`Unknown currency ${receivedCurrency}.`);
  }
  return {
    currency: receivedCurrency,
    amount: new Prisma.Decimal(receivedAmount),
  };
}

function fxMetadata(fx: ForeignAmount | null) {
  return fx
    ? { receivedCurrency: fx.currency, receivedAmount: fx.amount.toNumber() }
    : {};
}
