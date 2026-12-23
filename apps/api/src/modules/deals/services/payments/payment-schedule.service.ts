import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
} from '@nestjs/common';
import {
  ActivityAction,
  ActivityType,
  DealStatus,
  DocumentType,
  Prisma,
} from '@/generated/prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AuthUser } from '@/common/types/auth-user.type';
import { DealDomainService } from '../deal-domain.service';
import { DealActivityService } from '../deal-activity.service';
import {
  DealNotFoundException,
  PaymentScheduleAlreadyGeneratedException,
  PaymentScheduleTotalMismatchException,
} from '../../exceptions';
import { GeneratePaymentScheduleDto } from '../../dto/payments/generate-payment-schedule.dto';
import { DealMapper } from '@/modules/deals/mappers/deal.mapper';
import { DEAL_DETAILS_INCLUDE } from '../../deal.constants';
import { activityText } from '@/modules/activities/activity-templates';
import { ScheduleNeededNotifier } from '../schedule-needed-notifier.service';
import { DocumentGenerationService } from '@/modules/document-generation/document-generation.service';
import { startOfToday } from './overdue-installments';
import { buildCustomScheduleRows, buildScheduleRows } from './schedule-rows';

@Injectable()
export class PaymentScheduleService {
  private readonly logger = new Logger(PaymentScheduleService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mapper: DealMapper,
    private readonly domain: DealDomainService,
    private readonly activityService: DealActivityService,
    private readonly scheduleNeeded: ScheduleNeededNotifier,
    private readonly documentGeneration: DocumentGenerationService,
  ) {}

  async generate(
    user: AuthUser,
    dealId: string,
    dto: GeneratePaymentScheduleDto,
  ) {
    if (!user.companyId) {
      throw new ForbiddenException('User does not belong to a company');
    }

    const companyId = user.companyId;

    const result = await this.prisma.$transaction(async (db) => {
      const deal = await db.deal.findFirst({
        where: {
          id: dealId,
          companyId,
          ...(user.isBranchScoped ? { branchId: user.branchId } : {}),
        },
      });
      if (!deal) throw new DealNotFoundException(dealId);

      this.domain.ensureStatus(deal, DealStatus.ACTIVE);

      const existing = await db.paymentSchedule.findFirst({
        where: { dealId, deletedAt: null },
      });
      if (existing) throw new PaymentScheduleAlreadyGeneratedException();

      const paidAgg = await db.payment.aggregate({
        where: { dealId, deletedAt: null },
        _sum: { amount: true },
      });
      const totalPaid = paidAgg._sum.amount ?? new Prisma.Decimal(0);
      const remaining = deal.salePrice.minus(totalPaid);

      if (remaining.lessThanOrEqualTo(0)) {
        throw new BadRequestException(
          'Deal is already fully paid; no schedule needed.',
        );
      }

      const rows = scheduleRows(dealId, dto, remaining);

      await db.paymentSchedule.createMany({ data: rows });

      await this.activityService.create({
        db,
        companyId,
        userId: user.id,
        dealId,
        action: ActivityAction.UPDATED_DEAL,
        type: ActivityType.DEAL_UPDATED,
        ...activityText('paymentScheduleGeneratedTerms', {
          installments: rows.length,
          firstDate: (rows[0].dueDate as Date).toISOString().slice(0, 10),
        }),
      });

      return db.deal.findUniqueOrThrow({
        where: { id: dealId },
        include: DEAL_DETAILS_INCLUDE,
      });
    });

    await this.scheduleNeeded.resolveScheduled(result, user.name);
    await this.generateAnnex(user, result);

    return this.mapper.toDetails(result);
  }

  /**
   * E2E-5: the schedule is made after the contract is signed, so the client
   * gets it as an annex to the contract. Best-effort, like the contract at
   * signing: the schedule already exists, and the annex can be generated
   * again from the deal.
   */
  private async generateAnnex(
    user: AuthUser,
    deal: { id: string; companyId: string; clientId: string },
  ) {
    try {
      const document = await this.documentGeneration.generateForDeal({
        companyId: deal.companyId,
        dealId: deal.id,
        type: DocumentType.PAYMENT_SCHEDULE,
        userId: user.id,
      });
      await this.activityService.documentGenerated(
        {
          db: this.prisma,
          companyId: deal.companyId,
          userId: user.id,
          dealId: deal.id,
          clientId: deal.clientId,
          metadata: {
            documentId: document.id,
            documentType: DocumentType.PAYMENT_SCHEDULE,
          },
        },
        activityText('paymentScheduleAnnexGenerated'),
      );
    } catch (error) {
      this.logger.error(
        `Failed to generate the payment schedule annex for deal ${deal.id}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}

/** The payments as entered, or equal installments made from the terms. */
function scheduleRows(
  dealId: string,
  dto: GeneratePaymentScheduleDto,
  remaining: Prisma.Decimal,
): Prisma.PaymentScheduleCreateManyInput[] {
  const today = startOfToday();
  if (dto.rows) {
    const rows = dto.rows.map((row) => ({
      dueDate: new Date(row.dueDate),
      amount: new Prisma.Decimal(row.amount),
    }));
    const total = Prisma.Decimal.sum(...rows.map((row) => row.amount));
    // Short of the balance, part of the debt would have no due date and
    // never fall overdue; over it, the last payments could never be made.
    if (!total.equals(remaining)) {
      throw new PaymentScheduleTotalMismatchException(total, remaining);
    }
    return buildCustomScheduleRows(dealId, rows, today);
  }
  if (dto.installments == null || dto.firstPaymentDate == null) {
    throw new BadRequestException(
      'Give the payments, or the number of installments and the first date.',
    );
  }
  return buildScheduleRows(dealId, {
    remaining,
    installments: dto.installments,
    firstDate: new Date(dto.firstPaymentDate),
    intervalMonths: dto.intervalMonths ?? 1,
    today,
  });
}
