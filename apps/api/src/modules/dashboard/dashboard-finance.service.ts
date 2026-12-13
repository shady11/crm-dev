import { ForbiddenException, Injectable } from '@nestjs/common';
import {
  PaymentMethod,
  PaymentScheduleStatus,
  Prisma,
  UnitStatus,
} from '@/generated/prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AuthUser } from '@/common/types/auth-user.type';
import {
  dealAttentionWhere,
  OVERDUE_INSTALLMENT_WHERE,
  WON_DEAL_STATUSES,
} from '@/modules/deals/deal.constants';
import { resolveBranchId, isSelfScoped } from './dashboard-scope';
import { currentMonthBounds, periodBounds } from './dashboard-period';
import type { DashboardPeriod } from './dashboard-period';
import { MONEY_PAYMENTS } from '@/modules/deals/services/payments/offset';

/** Money and inventory: collections, sales by period, stock by project. */
@Injectable()
export class DashboardFinanceService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * FIN-A1: a FINANCE user's collections overview — cash collected this
   * month, what's overdue and what's coming due in the next 30 days
   * (both from PaymentSchedule, the installment/invoice-like record —
   * see payment.prisma), the outstanding balance across every deal still
   * being paid off, and a cash-flow breakdown by payment method. Kept
   * separate from getKpis/getRevenueTrend above since those are the
   * generic per-viewer overview every role sees; this is the dedicated
   * reconciliation view gated by dashboard.finance_overview (FINANCE's
   * default bundle only).
   */
  async getFinanceOverview(
    user: AuthUser,
    branchId?: string,
    projectId?: string,
  ) {
    if (!user.companyId)
      throw new ForbiddenException('User does not belong to a company');
    const companyId = user.companyId;
    const effectiveBranchId = resolveBranchId(user, branchId);

    const { startOfMonth, startOfNextMonth } = currentMonthBounds();

    const in30Days = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    const dealScope: Prisma.DealWhereInput = {
      companyId,
      branchId: effectiveBranchId,
      projectId,
    };

    // E2E-4: an active deal with no schedule yet still owes its balance.
    const unscheduledWhere: Prisma.DealWhereInput = {
      ...dealScope,
      ...dealAttentionWhere('schedule_needed'),
    };

    const [
      collectedThisMonth,
      overdue,
      upcoming,
      outstanding,
      cashFlowByMethod,
      unscheduledPrice,
      unscheduledPaid,
    ] = await Promise.all([
      this.prisma.payment.aggregate({
        where: {
          deal: dealScope,
          paidAt: { gte: startOfMonth, lt: startOfNextMonth },
          deletedAt: null,
          ...MONEY_PAYMENTS,
        },
        _sum: { amount: true },
      }),
      this.prisma.paymentSchedule.aggregate({
        where: {
          deal: dealScope,
          status: PaymentScheduleStatus.OVERDUE,
          deletedAt: null,
        },
        _sum: { amount: true, paidAmount: true },
        _count: { _all: true },
      }),
      this.prisma.paymentSchedule.aggregate({
        where: {
          deal: dealScope,
          // Part-paid but not yet overdue is still coming due.
          status: {
            in: [PaymentScheduleStatus.PENDING, PaymentScheduleStatus.PARTIAL],
          },
          dueDate: { lte: in30Days },
          deletedAt: null,
        },
        _sum: { amount: true, paidAmount: true },
        _count: { _all: true },
      }),
      this.prisma.paymentSchedule.aggregate({
        where: {
          deal: dealScope,
          status: {
            in: [
              PaymentScheduleStatus.PENDING,
              PaymentScheduleStatus.PARTIAL,
              PaymentScheduleStatus.OVERDUE,
            ],
          },
          deletedAt: null,
        },
        _sum: { amount: true, paidAmount: true },
      }),
      this.prisma.payment.groupBy({
        by: ['paymentMethod'],
        // The same month as "collected", so the money bars add up to it;
        // set-offs come out of the same query as their own figure.
        where: {
          deal: dealScope,
          paidAt: { gte: startOfMonth, lt: startOfNextMonth },
          deletedAt: null,
        },
        _sum: { amount: true },
      }),
      this.prisma.deal.aggregate({
        where: unscheduledWhere,
        _sum: { salePrice: true },
        _count: { _all: true },
      }),
      this.prisma.payment.aggregate({
        where: { deal: unscheduledWhere, deletedAt: null },
        _sum: { amount: true },
      }),
    ]);

    const remaining = (agg: {
      _sum: { amount: unknown; paidAmount: unknown };
    }) => Number(agg._sum.amount ?? 0) - Number(agg._sum.paidAmount ?? 0);

    const unscheduled = {
      amount: Math.max(
        0,
        Number(unscheduledPrice._sum.salePrice ?? 0) -
          Number(unscheduledPaid._sum.amount ?? 0),
      ),
      count: unscheduledPrice._count._all,
    };

    return {
      collectedThisMonth: collectedThisMonth._sum.amount ?? 0,
      outstandingBalance: remaining(outstanding) + unscheduled.amount,
      unscheduled,
      overdue: { amount: remaining(overdue), count: overdue._count._all },
      upcoming: { amount: remaining(upcoming), count: upcoming._count._all },
      cashFlowByMethod: Object.values(PaymentMethod)
        .filter((method) => method !== PaymentMethod.OFFSET)
        .map((method) => ({
          method,
          amount:
            cashFlowByMethod.find((c) => c.paymentMethod === method)?._sum
              .amount ?? 0,
        })),
      // Paid this month in goods, work or property instead of money.
      offsetThisMonth:
        cashFlowByMethod.find((c) => c.paymentMethod === PaymentMethod.OFFSET)
          ?._sum.amount ?? 0,
    };
  }

  /**
   * The dashboard's headline numbers for a period (this month / quarter /
   * year, to date) against the same stretch of the previous period:
   * contracts signed and their sale value, cash collected, new leads and
   * how many of them already have a deal. Plus collections: installments
   * due so far this period against what was paid on them, what's overdue
   * now and the balance still owed. Same scoping as getKpis: branch-pinned
   * for a branch-scoped role, own pipeline only for a self-scoped one.
   */
  async getSalesSummary(
    user: AuthUser,
    period: DashboardPeriod,
    projectId?: string,
    branchId?: string,
  ) {
    if (!user.companyId)
      throw new ForbiddenException('User does not belong to a company');
    const companyId = user.companyId;
    const effectiveBranchId = resolveBranchId(user, branchId);
    const selfScoped = isSelfScoped(user);
    const managerScope = selfScoped ? { managerId: user.id } : {};
    const bounds = periodBounds(period);

    const dealScope: Prisma.DealWhereInput = {
      companyId,
      projectId,
      branchId: effectiveBranchId,
      ...managerScope,
    };
    const leadScope: Prisma.LeadWhereInput = {
      companyId,
      branchId: effectiveBranchId,
      ...managerScope,
      deletedAt: null,
      ...(projectId ? { preferredProjectId: projectId } : {}),
    };

    const metrics = async (from: Date, to: Date) => {
      const [contracts, cash, newLeads, leadsWithDeal] = await Promise.all([
        this.prisma.deal.aggregate({
          where: {
            ...dealScope,
            deletedAt: null,
            status: { in: WON_DEAL_STATUSES },
            contractDate: { gte: from, lt: to },
          },
          _sum: { salePrice: true },
          _count: { _all: true },
        }),
        this.prisma.payment.aggregate({
          where: {
            deal: dealScope,
            paidAt: { gte: from, lt: to },
            deletedAt: null,
            ...MONEY_PAYMENTS,
          },
          _sum: { amount: true },
        }),
        this.prisma.lead.count({
          where: { ...leadScope, createdAt: { gte: from, lt: to } },
        }),
        this.prisma.lead.count({
          where: {
            ...leadScope,
            createdAt: { gte: from, lt: to },
            client: { deals: { some: { deletedAt: null, projectId } } },
          },
        }),
      ]);
      return {
        contractsSigned: contracts._count._all,
        salesVolume: Number(contracts._sum.salePrice ?? 0),
        cashCollected: Number(cash._sum.amount ?? 0),
        newLeads,
        leadsWithDeal,
        conversionRate: newLeads > 0 ? leadsWithDeal / newLeads : 0,
      };
    };

    const scheduleScope: Prisma.PaymentScheduleWhereInput = {
      deletedAt: null,
      deal: { ...dealScope, deletedAt: null },
    };
    const unscheduledWhere: Prisma.DealWhereInput = {
      ...dealScope,
      ...dealAttentionWhere('schedule_needed'),
    };

    const [
      current,
      previous,
      dueToDate,
      duePeriod,
      overdueByDeal,
      outstanding,
      unscheduledPrice,
      unscheduledPaid,
    ] = await Promise.all([
      metrics(bounds.start, bounds.now),
      metrics(bounds.previousStart, bounds.previousEnd),
      this.prisma.paymentSchedule.aggregate({
        where: {
          ...scheduleScope,
          dueDate: { gte: bounds.start, lt: bounds.now },
        },
        _sum: { amount: true, paidAmount: true },
        _count: { _all: true },
      }),
      this.prisma.paymentSchedule.aggregate({
        where: {
          ...scheduleScope,
          dueDate: { gte: bounds.start, lt: bounds.end },
        },
        _sum: { amount: true, paidAmount: true },
        _count: { _all: true },
      }),
      this.prisma.paymentSchedule.groupBy({
        by: ['dealId'],
        where: {
          ...OVERDUE_INSTALLMENT_WHERE,
          deal: { ...dealScope, ...dealAttentionWhere('overdue_payments') },
        },
        _sum: { amount: true, paidAmount: true },
      }),
      this.prisma.paymentSchedule.aggregate({
        where: {
          ...scheduleScope,
          status: {
            in: [
              PaymentScheduleStatus.PENDING,
              PaymentScheduleStatus.PARTIAL,
              PaymentScheduleStatus.OVERDUE,
            ],
          },
        },
        _sum: { amount: true, paidAmount: true },
      }),
      this.prisma.deal.aggregate({
        where: unscheduledWhere,
        _sum: { salePrice: true },
      }),
      this.prisma.payment.aggregate({
        where: { deal: unscheduledWhere, deletedAt: null },
        _sum: { amount: true },
      }),
    ]);

    const sum = (value: Prisma.Decimal | null | undefined) =>
      Number(value ?? 0);
    const unscheduled = Math.max(
      0,
      sum(unscheduledPrice._sum.salePrice) - sum(unscheduledPaid._sum.amount),
    );

    return {
      period,
      start: bounds.start,
      end: bounds.end,
      previousStart: bounds.previousStart,
      previousEnd: bounds.previousEnd,
      current,
      previous,
      collections: {
        dueToDate: {
          amount: sum(dueToDate._sum.amount),
          paid: sum(dueToDate._sum.paidAmount),
          installments: dueToDate._count._all,
        },
        duePeriod: {
          amount: sum(duePeriod._sum.amount),
          paid: sum(duePeriod._sum.paidAmount),
          installments: duePeriod._count._all,
        },
        overdue: {
          amount: overdueByDeal.reduce(
            (total, row) =>
              total + sum(row._sum.amount) - sum(row._sum.paidAmount),
            0,
          ),
          deals: overdueByDeal.length,
        },
        outstanding:
          sum(outstanding._sum.amount) -
          sum(outstanding._sum.paidAmount) +
          unscheduled,
      },
    };
  }

  /**
   * Stock per project: how many units are available, reserved, sold and
   * off the market, and what they're worth at today's list price. Units
   * are company-wide (BR-C1), and so is this; values are list prices,
   * not sale prices, so no branch's takings leak through it.
   */
  async getInventoryByProject(user: AuthUser, projectId?: string) {
    if (!user.companyId)
      throw new ForbiddenException('User does not belong to a company');
    const companyId = user.companyId;

    const [projects, groups] = await Promise.all([
      this.prisma.project.findMany({
        where: { companyId, id: projectId, deletedAt: null },
        select: { id: true, name: true, status: true },
        orderBy: { name: 'asc' },
      }),
      this.prisma.unit.groupBy({
        by: ['projectId', 'status'],
        where: { project: { companyId, id: projectId }, deletedAt: null },
        _count: { _all: true },
        _sum: { price: true },
      }),
    ]);

    return projects
      .map((project) => {
        const slice = (status: UnitStatus) => {
          const row = groups.find(
            (g) => g.projectId === project.id && g.status === status,
          );
          return {
            count: row?._count._all ?? 0,
            value: Number(row?._sum.price ?? 0),
          };
        };
        const available = slice(UnitStatus.AVAILABLE);
        const reserved = slice(UnitStatus.RESERVED);
        const sold = slice(UnitStatus.SOLD);
        const unavailable = slice(UnitStatus.UNAVAILABLE);
        const total =
          available.count + reserved.count + sold.count + unavailable.count;
        return {
          project,
          total,
          available,
          reserved,
          sold,
          unavailable,
          soldShare: total > 0 ? sold.count / total : 0,
        };
      })
      .filter((row) => row.total > 0);
  }
}
