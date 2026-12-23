import { ForbiddenException, Injectable } from '@nestjs/common';
import {
  Prisma,
  TaskStatus,
  UnitPriceRequestStatus,
  UnitStatus,
} from '@/generated/prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AuthUser } from '@/common/types/auth-user.type';
import { hasPermission } from '@/common/utils/permissions.util';
import {
  ACTIVE_DEAL_STATUSES,
  dealAttentionWhere,
  OVERDUE_INSTALLMENT_WHERE,
  WON_DEAL_STATUSES,
} from '@/modules/deals/deal.constants';
import { overdueFollowUpWhere } from '@/modules/leads/lead.constants';
import { canDecideDiscount } from '@/modules/deals/services/discount-approval';
import {
  resolveBranchId,
  isSelfScoped,
  seesTeamTasks,
} from './dashboard-scope';
import { endOfToday } from '@/common/utils/day-bounds.util';
import { currentMonthBounds } from './dashboard-period';
import { MONEY_PAYMENTS } from '@/modules/deals/services/payments/offset';

/** Headline numbers, the attention list and recent activity: the widgets every dashboard role sees. */
@Injectable()
export class DashboardOverviewService {
  constructor(private readonly prisma: PrismaService) {}

  async getKpis(user: AuthUser, projectId?: string, branchId?: string) {
    if (!user.companyId)
      throw new ForbiddenException('User does not belong to a company');
    const companyId = user.companyId;
    const effectiveBranchId = resolveBranchId(user, branchId);
    // SM-A1: a self-scoped viewer's revenue/deals/tasks KPIs count only
    // their own pipeline, not the whole branch's. availableUnits/
    // totalUnits stay company-wide below regardless — units have no
    // individual owner to scope them to.
    const selfScoped = isSelfScoped(user) ? { managerId: user.id } : {};
    const selfScopedTasks = isSelfScoped(user) ? { assignedToId: user.id } : {};

    const { startOfMonth, startOfNextMonth } = currentMonthBounds();

    const [revenueAgg, activeDealsCount, unitsAgg, overdueTasksCount] =
      await Promise.all([
        this.prisma.payment.aggregate({
          where: {
            deal: {
              companyId,
              projectId,
              branchId: effectiveBranchId,
              ...selfScoped,
            },
            paidAt: { gte: startOfMonth, lt: startOfNextMonth },
            deletedAt: null,
            ...MONEY_PAYMENTS,
          },
          _sum: { amount: true },
        }),
        this.prisma.deal.count({
          where: {
            companyId,
            projectId,
            branchId: effectiveBranchId,
            ...selfScoped,
            status: { in: ACTIVE_DEAL_STATUSES },
          },
        }),
        // Units are deliberately company-wide, not branch-scoped (BR-C1) —
        // no branch filter here even for a branch-scoped viewer.
        this.prisma.unit.groupBy({
          by: ['status'],
          where: { project: { companyId, id: projectId }, deletedAt: null },
          _count: { _all: true },
        }),
        this.prisma.task.count({
          where: {
            companyId,
            branchId: effectiveBranchId,
            ...selfScopedTasks,
            deletedAt: null,
            status: { in: [TaskStatus.TODO, TaskStatus.IN_PROGRESS] },
            dueDate: { lt: new Date() },
            ...(projectId ? { deal: { projectId } } : {}),
          },
        }),
      ]);

    const totalUnits = unitsAgg.reduce((sum, g) => sum + g._count._all, 0);
    const availableUnits =
      unitsAgg.find((g) => g.status === UnitStatus.AVAILABLE)?._count._all ?? 0;

    return {
      revenueThisMonth: revenueAgg._sum.amount ?? 0,
      activeDealsCount,
      availableUnits,
      totalUnits,
      overdueTasksCount,
    };
  }

  async getRevenueTrend(user: AuthUser, projectId?: string, branchId?: string) {
    if (!user.companyId)
      throw new ForbiddenException('User does not belong to a company');
    const effectiveBranchId = resolveBranchId(user, branchId);
    const selfScoped = isSelfScoped(user) ? { managerId: user.id } : {};

    const sixMonthsAgo = new Date();
    sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 5);
    sixMonthsAgo.setDate(1);
    sixMonthsAgo.setHours(0, 0, 0, 0);

    const [payments, contracts] = await Promise.all([
      this.prisma.payment.findMany({
        where: {
          deal: {
            companyId: user.companyId,
            projectId,
            branchId: effectiveBranchId,
            ...selfScoped,
          },
          paidAt: { gte: sixMonthsAgo },
          deletedAt: null,
          ...MONEY_PAYMENTS,
        },
        select: { amount: true, paidAt: true },
      }),
      // Sales volume: contracts signed in the month, at their sale price.
      this.prisma.deal.findMany({
        where: {
          companyId: user.companyId,
          projectId,
          branchId: effectiveBranchId,
          ...selfScoped,
          deletedAt: null,
          status: { in: WON_DEAL_STATUSES },
          contractDate: { gte: sixMonthsAgo },
        },
        select: { salePrice: true, contractDate: true },
      }),
    ]);

    const monthKey = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const buckets = new Map<string, { revenue: number; salesVolume: number }>();
    for (let i = 0; i < 6; i++) {
      const d = new Date(sixMonthsAgo);
      d.setMonth(d.getMonth() + i);
      buckets.set(monthKey(d), { revenue: 0, salesVolume: 0 });
    }

    for (const payment of payments) {
      const bucket = buckets.get(monthKey(payment.paidAt));
      if (bucket) bucket.revenue += Number(payment.amount);
    }
    for (const deal of contracts) {
      const bucket = deal.contractDate
        ? buckets.get(monthKey(deal.contractDate))
        : undefined;
      if (bucket) bucket.salesVolume += Number(deal.salePrice);
    }

    return Array.from(buckets.entries()).map(([month, values]) => ({
      month,
      ...values,
    }));
  }

  async getUnitsSummary(user: AuthUser, projectId?: string) {
    if (!user.companyId)
      throw new ForbiddenException('User does not belong to a company');

    // Units are deliberately company-wide (BR-C1) — visible to every role
    // regardless of branch, no filtering here.
    const counts = await this.prisma.unit.groupBy({
      by: ['status'],
      where: {
        project: { companyId: user.companyId, id: projectId },
        deletedAt: null,
      },
      _count: { _all: true },
    });

    return Object.values(UnitStatus).map((status) => ({
      status,
      count: counts.find((c) => c.status === status)?._count._all ?? 0,
    }));
  }

  async getAttentionItems(
    user: AuthUser,
    projectId?: string,
    branchId?: string,
  ) {
    if (!user.companyId)
      throw new ForbiddenException('User does not belong to a company');
    const companyId = user.companyId;
    const effectiveBranchId = resolveBranchId(user, branchId);
    const selfScoped = isSelfScoped(user);
    const canApprove = hasPermission(user, 'deals.approve_discount');
    const in3Days = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
    const dealScope: Prisma.DealWhereInput = {
      companyId,
      projectId,
      branchId: effectiveBranchId,
      ...(selfScoped ? { managerId: user.id } : {}),
    };
    // Shared with the deals list's attention filter, so "View all" opens
    // exactly the deals counted here.
    const pendingWhere: Prisma.DealWhereInput = {
      ...dealScope,
      ...dealAttentionWhere('discount_pending'),
    };
    const expiringWhere: Prisma.DealWhereInput = {
      ...dealScope,
      ...dealAttentionWhere('expiring_reservations'),
    };
    const taskWhere: Prisma.TaskWhereInput = {
      companyId,
      branchId: effectiveBranchId,
      ...(seesTeamTasks(user) ? {} : { assignedToId: user.id }),
      deletedAt: null,
      status: { in: [TaskStatus.TODO, TaskStatus.IN_PROGRESS] },
      dueDate: { lte: in3Days },
      ...(projectId ? { deal: { projectId } } : {}),
    };
    // A task is overdue from the day after it was due, not during that day.
    const endOfYesterday = new Date(
      endOfToday(user.company?.timezone).getTime() - 24 * 60 * 60 * 1000,
    );
    const overdueWhere: Prisma.PaymentScheduleWhereInput = {
      ...OVERDUE_INSTALLMENT_WHERE,
      deal: { ...dealScope, ...dealAttentionWhere('overdue_payments') },
    };

    const [
      expiringDeals,
      expiringDealsTotal,
      urgentTasks,
      urgentTasksTotal,
      overdueTasksTotal,
      pendingApprovals,
      pendingTotal,
      overdueByDeal,
      overdueTotals,
      overdueDealsTotal,
    ] = await Promise.all([
      this.prisma.deal.findMany({
        where: expiringWhere,
        select: {
          id: true,
          dealNumber: true,
          reservationExpiresAt: true,
          client: { select: { fullName: true } },
        },
        orderBy: { reservationExpiresAt: 'asc' },
        take: 5,
      }),
      this.prisma.deal.count({ where: expiringWhere }),
      this.prisma.task.findMany({
        where: taskWhere,
        select: {
          id: true,
          title: true,
          templateKey: true,
          templateParams: true,
          dueDate: true,
          assignedTo: { select: { id: true, fullName: true } },
        },
        orderBy: { dueDate: 'asc' },
        take: 5,
      }),
      this.prisma.task.count({ where: taskWhere }),
      this.prisma.task.count({
        where: { ...taskWhere, dueDate: { lte: endOfYesterday } },
      }),
      // Oldest request first. For a self-scoped viewer these are their
      // own requests; for an approver, the queue they need to clear.
      this.prisma.deal.findMany({
        where: pendingWhere,
        select: {
          id: true,
          dealNumber: true,
          reservedAt: true,
          requestedDiscountPercent: true,
          requestedDiscountAmount: true,
          client: { select: { fullName: true } },
          manager: { select: { id: true, fullName: true } },
        },
        orderBy: { reservedAt: 'asc' },
        take: 5,
      }),
      this.prisma.deal.count({ where: pendingWhere }),
      // One row per deal rather than per installment: chasing a
      // payment means calling the client, however many installments
      // they're behind on.
      this.prisma.paymentSchedule.groupBy({
        by: ['dealId'],
        where: overdueWhere,
        _sum: { amount: true, paidAmount: true },
        _min: { dueDate: true },
        _count: { _all: true },
        orderBy: { _min: { dueDate: 'asc' } },
        take: 5,
      }),
      this.prisma.paymentSchedule.aggregate({
        where: overdueWhere,
        _sum: { amount: true, paidAmount: true },
        _count: { _all: true },
      }),
      this.prisma.deal.count({
        where: { ...dealScope, ...dealAttentionWhere('overdue_payments') },
      }),
    ]);

    const overdueDeals =
      overdueByDeal.length > 0
        ? await this.prisma.deal.findMany({
            where: { id: { in: overdueByDeal.map((row) => row.dealId) } },
            select: {
              id: true,
              dealNumber: true,
              client: { select: { fullName: true } },
              manager: { select: { id: true, fullName: true } },
            },
          })
        : [];

    // SH-2: list-price changes waiting on this viewer. Units are
    // company-wide, so these aren't narrowed by branch or project.
    const canApprovePrices = hasPermission(user, 'units.approve_price');
    const priceWhere: Prisma.UnitPriceRequestWhereInput = {
      companyId,
      status: UnitPriceRequestStatus.PENDING,
    };
    const [priceRequests, priceTotal] = canApprovePrices
      ? await Promise.all([
          this.prisma.unitPriceRequest.findMany({
            where: priceWhere,
            select: {
              id: true,
              createdAt: true,
              currentPrice: true,
              requestedPrice: true,
              unit: {
                select: {
                  id: true,
                  number: true,
                  project: { select: { id: true, name: true } },
                },
              },
              requestedBy: { select: { id: true, fullName: true } },
            },
            orderBy: { createdAt: 'asc' },
            take: 5,
          }),
          this.prisma.unitPriceRequest.count({ where: priceWhere }),
        ])
      : [[], 0];
    // SH-6: missed follow-ups, oldest first. Same rule as the leads
    // list's "Follow-up overdue" filter, so "View all" opens exactly these.
    // Only for whoever can open leads: Finance can't.
    const followUpWhere: Prisma.LeadWhereInput = {
      companyId,
      branchId: effectiveBranchId,
      deletedAt: null,
      ...(selfScoped ? { managerId: user.id } : {}),
      ...(projectId ? { preferredProjectId: projectId } : {}),
      ...overdueFollowUpWhere(),
    };
    const [followUpLeads, followUpTotal] = hasPermission(user, 'leads.view')
      ? await Promise.all([
          this.prisma.lead.findMany({
            where: followUpWhere,
            select: {
              id: true,
              fullName: true,
              nextContactAt: true,
              manager: { select: { id: true, fullName: true } },
            },
            orderBy: { nextContactAt: 'asc' },
            take: 5,
          }),
          this.prisma.lead.count({ where: followUpWhere }),
        ])
      : [[], 0];

    // E2E-4: activated deals waiting for a payment schedule, oldest
    // first, for whoever can make one.
    const scheduleNeeded = hasPermission(user, 'deals.manage_payments')
      ? await this.findScheduleNeeded(dealScope)
      : { total: 0, deals: [] };

    const remaining = (sum: {
      amount: Prisma.Decimal | null;
      paidAmount: Prisma.Decimal | null;
    }) => Number(sum.amount ?? 0) - Number(sum.paidAmount ?? 0);

    const overduePayments = {
      installments: overdueTotals._count._all,
      dealsTotal: overdueDealsTotal,
      amount: remaining(overdueTotals._sum),
      deals: overdueByDeal.flatMap((row) => {
        const deal = overdueDeals.find((d) => d.id === row.dealId);
        if (!deal) return [];
        return [
          {
            ...deal,
            installments: row._count._all,
            amount: remaining(row._sum),
            oldestDueDate: row._min.dueDate,
          },
        ];
      }),
    };

    return {
      expiringDeals,
      expiringDealsTotal,
      urgentTasks,
      urgentTasksTotal,
      overdueTasksTotal,
      pendingApprovals: {
        total: pendingTotal,
        deals: pendingApprovals.map((deal) => ({
          ...deal,
          requestedDiscountPercent:
            deal.requestedDiscountPercent == null
              ? null
              : Number(deal.requestedDiscountPercent),
          requestedDiscountAmount:
            deal.requestedDiscountAmount == null
              ? null
              : Number(deal.requestedDiscountAmount),
          // SH-1: an approver sees requests above their own band
          // too (they're in the branch's queue), but marked as
          // someone else's to decide.
          aboveYourLimit:
            canApprove &&
            deal.requestedDiscountPercent != null &&
            !canDecideDiscount(deal.requestedDiscountPercent, {
              canApprove,
              discountLimit: user.discountLimit,
            }),
        })),
      },
      overduePayments,
      scheduleNeeded,
      pendingPriceChanges: {
        total: priceTotal,
        requests: priceRequests.map((r) => ({
          ...r,
          currentPrice: Number(r.currentPrice),
          requestedPrice: Number(r.requestedPrice),
        })),
      },
      overdueFollowUps: { total: followUpTotal, leads: followUpLeads },
    };
  }

  private async findScheduleNeeded(dealScope: Prisma.DealWhereInput) {
    const where: Prisma.DealWhereInput = {
      ...dealScope,
      ...dealAttentionWhere('schedule_needed'),
    };
    const [deals, total] = await Promise.all([
      this.prisma.deal.findMany({
        where,
        select: {
          id: true,
          dealNumber: true,
          salePrice: true,
          contractDate: true,
          client: { select: { fullName: true } },
          manager: { select: { id: true, fullName: true } },
        },
        orderBy: [{ contractDate: 'asc' }, { createdAt: 'asc' }],
        take: 5,
      }),
      this.prisma.deal.count({ where }),
    ]);
    const paid =
      deals.length > 0
        ? await this.prisma.payment.groupBy({
            by: ['dealId'],
            where: { dealId: { in: deals.map((d) => d.id) }, deletedAt: null },
            _sum: { amount: true },
          })
        : [];
    return {
      total,
      deals: deals.map(({ salePrice, ...deal }) => ({
        ...deal,
        remaining:
          Number(salePrice) -
          Number(paid.find((p) => p.dealId === deal.id)?._sum.amount ?? 0),
      })),
    };
  }

  async getRecentActivity(
    user: AuthUser,
    projectId?: string,
    branchId?: string,
  ) {
    if (!user.companyId)
      throw new ForbiddenException('User does not belong to a company');
    const effectiveBranchId = resolveBranchId(user, branchId);

    const where: Prisma.ActivityWhereInput = {
      companyId: user.companyId,
      ...(projectId ? { deal: { projectId } } : {}),
    };

    // SM-A1: a self-scoped viewer's feed is just their own actions, not
    // the whole branch's — takes over from the branch OR clause below
    // rather than narrowing it further (their own activity already
    // implies their own branch).
    if (isSelfScoped(user)) {
      where.userId = user.id;
    } else if (effectiveBranchId) {
      // Activity has no branchId of its own — filtered through
      // whichever entity it's attached to. An activity with none of
      // the three set never matches a branch filter, same as an
      // unassigned record would.
      where.OR = [
        { lead: { branchId: effectiveBranchId } },
        { client: { branchId: effectiveBranchId } },
        { deal: { branchId: effectiveBranchId } },
      ];
    }

    return this.prisma.activity.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: {
        id: true,
        title: true,
        templateKey: true,
        templateParams: true,
        description: true,
        type: true,
        createdAt: true,
        user: { select: { id: true, fullName: true } },
        impersonatedBy: { select: { id: true, fullName: true } },
        deal: { select: { id: true, dealNumber: true } },
      },
    });
  }
}
