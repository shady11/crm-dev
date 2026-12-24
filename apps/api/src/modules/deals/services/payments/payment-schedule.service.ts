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
  PaymentScheduleStatus,
  TaskStatus,
} from '@/generated/prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AuthUser } from '@/common/types/auth-user.type';
import { DealDomainService } from '../deal-domain.service';
import { DealActivityService } from '../deal-activity.service';
import {
  DealNotFoundException,
  PaymentScheduleAlreadyGeneratedException,
  PaymentScheduleNotFoundException,
  PaymentScheduleTotalMismatchException,
} from '../../exceptions';
import { GeneratePaymentScheduleDto } from '../../dto/payments/generate-payment-schedule.dto';
import { UpdatePaymentScheduleDto } from '../../dto/payments/update-payment-schedule.dto';
import { DealMapper } from '@/modules/deals/mappers/deal.mapper';
import { OutboundMessageService } from '@/modules/payment-reminders/outbound-message.service';
import { TasksService } from '@/modules/tasks/tasks.service';
import { DEAL_DETAILS_INCLUDE, formatMoney } from '../../deal.constants';
import { activityText } from '@/modules/activities/activity-templates';
import { ScheduleNeededNotifier } from '../schedule-needed-notifier.service';
import { DocumentGenerationService } from '@/modules/document-generation/document-generation.service';
import { startOfToday } from './overdue-installments';
import { buildCustomScheduleRows, buildScheduleRows } from './schedule-rows';
import { planScheduleEdit } from './schedule-edit';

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
    private readonly outboundMessages: OutboundMessageService,
    private readonly tasks: TasksService,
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
   * Changes the installments still open: other dates and amounts, more or
   * fewer of them. Together they still cover exactly what is left to pay.
   */
  async update(user: AuthUser, dealId: string, dto: UpdatePaymentScheduleDto) {
    if (!user.companyId) {
      throw new ForbiddenException('User does not belong to a company');
    }
    const companyId = user.companyId;

    const { result, staleIds } = await this.prisma.$transaction(async (db) => {
      const deal = await db.deal.findFirst({
        where: {
          id: dealId,
          companyId,
          ...(user.isBranchScoped ? { branchId: user.branchId } : {}),
        },
      });
      if (!deal) throw new DealNotFoundException(dealId);
      this.domain.ensureStatus(deal, DealStatus.ACTIVE);

      // A payment being recorded right now writes to these rows: wait for
      // it, then read what it left.
      await db.$queryRaw`SELECT "id" FROM "PaymentSchedule" WHERE "dealId" = ${dealId} FOR UPDATE`;
      const current = await db.paymentSchedule.findMany({
        where: { dealId, deletedAt: null },
        orderBy: { order: 'asc' },
      });
      if (current.length === 0) throw new PaymentScheduleNotFoundException();

      const paidAgg = await db.payment.aggregate({
        where: { dealId, deletedAt: null },
        _sum: { amount: true },
      });
      const remaining = deal.salePrice.minus(paidAgg._sum.amount ?? 0);

      const plan = planScheduleEdit(
        current,
        dto.rows.map((row) => ({
          id: row.id,
          dueDate: new Date(row.dueDate),
          amount: new Prisma.Decimal(row.amount),
        })),
        startOfToday(),
      );
      if (!plan.unpaid.equals(remaining)) {
        throw new PaymentScheduleTotalMismatchException(plan.unpaid, remaining);
      }

      // Order numbers are unique per deal, removed rows included. Moving all
      // of them below zero frees 1..n; the removed ones stay there.
      const range = await db.paymentSchedule.aggregate({
        where: { dealId },
        _min: { order: true },
        _max: { order: true },
      });
      const shift =
        (range._max.order ?? 0) - Math.min(range._min.order ?? 0, 0) + 1;
      await db.paymentSchedule.updateMany({
        where: { dealId, order: { gt: 0 } },
        data: { order: { decrement: shift } },
      });
      await db.paymentSchedule.updateMany({
        where: { id: { in: plan.removedIds } },
        data: { deletedAt: new Date() },
      });

      // Voiding a payment tells one taken before the schedule existed by
      // comparing it with the oldest installment, so new ones carry the
      // schedule's own date, not today's.
      const createdAt = current.reduce(
        (min, s) => (s.createdAt < min ? s.createdAt : min),
        current[0].createdAt,
      );
      for (const { id, ...data } of plan.installments) {
        if (id) await db.paymentSchedule.update({ where: { id }, data });
        else {
          await db.paymentSchedule.create({
            data: { ...data, dealId, createdAt },
          });
        }
      }

      const terms = (
        rows: { dueDate: Date; amount: Prisma.Decimal; order: number }[],
      ) =>
        rows.map((row) => ({
          order: row.order,
          dueDate: row.dueDate.toISOString().slice(0, 10),
          amount: row.amount.toNumber(),
        }));
      await this.activityService.create({
        db,
        companyId,
        userId: user.id,
        dealId,
        clientId: deal.clientId,
        action: ActivityAction.UPDATED_DEAL,
        type: ActivityType.DEAL_UPDATED,
        ...activityText('paymentScheduleChanged', {
          installments: plan.installments.filter(
            (i) => i.status !== PaymentScheduleStatus.PAID,
          ).length,
          toPay: formatMoney(remaining, user.company?.currency),
        }),
        metadata: { before: terms(current), after: terms(plan.installments) },
      });

      return {
        result: await db.deal.findUniqueOrThrow({
          where: { id: dealId },
          include: DEAL_DETAILS_INCLUDE,
        }),
        staleIds: [...plan.changedIds, ...plan.removedIds],
      };
    });

    await this.dropStaleReminders(dealId, staleIds);
    await this.generateAnnex(user, result);

    return this.mapper.toDetails(result);
  }

  /**
   * A reminder still waiting for the manager names the old date and amount.
   * Best-effort: the schedule is already saved.
   */
  private async dropStaleReminders(dealId: string, scheduleIds: string[]) {
    if (scheduleIds.length === 0) return;
    try {
      const taskIds = await this.outboundMessages.skipStale({
        paymentScheduleId: { in: scheduleIds },
      });
      await this.tasks.closeAutomatedTasks({
        taskIds,
        status: TaskStatus.CANCELLED,
        outcome: 'The payment schedule was changed',
      });
    } catch (error) {
      this.logger.error(
        `Failed to drop old payment reminders for deal ${dealId}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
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
