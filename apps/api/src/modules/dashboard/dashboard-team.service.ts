import { ForbiddenException, Injectable } from '@nestjs/common';
import { TaskStatus } from '@/generated/prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AuthUser } from '@/common/types/auth-user.type';
import {
  ACTIVE_DEAL_STATUSES,
  dealAttentionWhere,
  OVERDUE_INSTALLMENT_WHERE,
  WON_DEAL_STATUSES,
} from '@/modules/deals/deal.constants';
import {
  OPEN_LEAD_STATUSES,
  overdueFollowUpWhere,
} from '@/modules/leads/lead.constants';
import { RbacService } from '@/modules/rbac/rbac.service';
import { periodBounds } from './dashboard-period';
import type { DashboardPeriod } from './dashboard-period';
import { MONEY_PAYMENTS } from '@/modules/deals/services/payments/offset';

/** How branches, sales heads and managers compare: the views for people who lead a team. */
@Injectable()
export class DashboardTeamService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbacService: RbacService,
  ) {}

  /**
   * BR-E1: per-branch deal count and revenue comparison, for the
   * COMPANY_ADMIN dashboard. Includes branches with zero deals.
   */
  async getBranchComparison(user: AuthUser) {
    if (!user.companyId)
      throw new ForbiddenException('User does not belong to a company');
    const companyId = user.companyId;

    const [branches, dealCounts] = await Promise.all([
      this.prisma.branch.findMany({
        where: { companyId },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      }),
      this.prisma.deal.groupBy({
        by: ['branchId'],
        where: { companyId, status: { in: ACTIVE_DEAL_STATUSES } },
        _count: { _all: true },
      }),
    ]);

    // Payment has no branchId of its own — revenue is summed per branch
    // via its deals, mirroring getKpis's aggregate-per-slice style rather
    // than adding a new column for one report.
    const revenueByBranch = await Promise.all(
      branches.map(async (branch) => {
        const agg = await this.prisma.payment.aggregate({
          where: {
            deal: { companyId, branchId: branch.id },
            deletedAt: null,
            ...MONEY_PAYMENTS,
          },
          _sum: { amount: true },
        });
        return { branchId: branch.id, revenue: agg._sum.amount ?? 0 };
      }),
    );

    return branches.map((branch) => ({
      branchId: branch.id,
      branchName: branch.name,
      dealCount:
        dealCounts.find((d) => d.branchId === branch.id)?._count._all ?? 0,
      revenue:
        revenueByBranch.find((r) => r.branchId === branch.id)?.revenue ?? 0,
    }));
  }

  /**
   * SH-A2: a SALES_HEAD's daily-standup view of their own team — open
   * leads, active deals, tasks due, and a last-activity timestamp per
   * SALES_MANAGER. Deliberately not full reporting, same spirit as
   * getBranchComparison above but one level down: one branch's managers
   * instead of a company-wide comparison. SALES_HEAD is always
   * branch-scoped (BranchGuard), so there's no optional branchId param
   * here the way the company-wide dashboard queries above take one.
   */
  async getTeamSnapshot(user: AuthUser, requestedBranchId?: string) {
    if (!user.companyId)
      throw new ForbiddenException('User does not belong to a company');

    const companyId = user.companyId;
    // A branch-scoped team lead sees their own branch, themselves
    // included (SH-9). A company-wide viewer (the owner) sees every
    // branch's managers, or one branch's when the dashboard is filtered
    // to it, with each row naming its branch.
    const companyWide = !user.isBranchScoped;
    if (!companyWide && !user.branchId)
      throw new ForbiddenException('User is not assigned to a branch');
    const branchId = companyWide ? requestedBranchId : user.branchId;

    const managers = companyWide
      ? (await this.findTeamManagers(companyId, branchId)).map((m) => ({
          ...m,
          isViewer: false,
        }))
      : await this.findTeamPeople(companyId, branchId, user);

    const now = new Date();

    return Promise.all(
      managers.map(async (manager) => {
        const [
          openLeads,
          activeDeals,
          tasksDue,
          followUpsOverdue,
          lastActivity,
        ] = await Promise.all([
          this.prisma.lead.count({
            where: {
              companyId,
              branchId,
              managerId: manager.id,
              deletedAt: null,
              status: { in: OPEN_LEAD_STATUSES },
            },
          }),
          this.prisma.deal.count({
            where: {
              companyId,
              branchId,
              managerId: manager.id,
              deletedAt: null,
              status: { in: ACTIVE_DEAL_STATUSES },
            },
          }),
          this.prisma.task.count({
            where: {
              companyId,
              branchId,
              assignedToId: manager.id,
              deletedAt: null,
              status: { in: [TaskStatus.TODO, TaskStatus.IN_PROGRESS] },
              dueDate: { lte: now },
            },
          }),
          this.prisma.lead.count({
            where: {
              companyId,
              branchId,
              managerId: manager.id,
              deletedAt: null,
              ...overdueFollowUpWhere(now),
            },
          }),
          this.prisma.activity.findFirst({
            where: { companyId, userId: manager.id },
            orderBy: { createdAt: 'desc' },
            select: { createdAt: true },
          }),
        ]);

        return {
          manager: {
            id: manager.id,
            fullName: manager.fullName,
            email: manager.email,
          },
          branch: companyWide ? manager.branch : null,
          isViewer: manager.isViewer,
          openLeads,
          activeDeals,
          tasksDue,
          followUpsOverdue,
          lastActivityAt: lastActivity?.createdAt ?? null,
        };
      }),
    );
  }

  /**
   * The team rows for one viewer: the branch's managers, then the viewer
   * themselves (SH-9). A Sales Head also books deals, holds leads and
   * gets tasks; without their own row, My team's totals stopped short of
   * the branch's (6 overdue tasks on the dashboard, 4 on My team).
   */
  private async findTeamPeople(
    companyId: string,
    branchId: string,
    viewer: AuthUser,
  ) {
    const managers = await this.findTeamManagers(companyId, branchId);
    const people = managers.map((m) => ({
      ...m,
      isViewer: m.id === viewer.id,
    }));
    if (!people.some((p) => p.isViewer)) {
      people.push({
        id: viewer.id,
        fullName: viewer.name,
        email: viewer.email,
        branch: null,
        isViewer: true,
      });
    }
    return people;
  }

  /**
   * The individual contributors on one branch's sales team: roles that can
   * manage deals but not reassign them (i.e. not a team lead themselves),
   * active, not deleted. Shared by the team snapshot and team performance
   * so both list the same people.
   */
  private async findTeamManagers(
    companyId: string,
    branchId: string | undefined,
  ) {
    const targetRoleIds = await this.rbacService.findRoleIdsWithPermission(
      companyId,
      'deals.manage',
      'deals.reassign',
    );

    return this.prisma.user.findMany({
      where: {
        companyId,
        branchId,
        roleId: { in: targetRoleIds },
        isActive: true,
        deletedAt: null,
      },
      select: {
        id: true,
        fullName: true,
        email: true,
        branch: { select: { id: true, name: true } },
      },
      orderBy: { fullName: 'asc' },
    });
  }

  /**
   * A Sales Head's per-manager results over a period, for the "My team"
   * page: the same numbers getMyPerformance gives a manager about
   * themselves (leads assigned, deals created, deals won = contracts
   * signed in the period, conversion), plus cash collected on their deals
   * in the period and what's overdue on them right now. Branch-pinned the
   * same way as getTeamSnapshot.
   */
  async getTeamPerformance(user: AuthUser, days: number) {
    if (!user.companyId)
      throw new ForbiddenException('User does not belong to a company');
    if (!user.branchId)
      throw new ForbiddenException('User is not assigned to a branch');

    const companyId = user.companyId;
    const branchId = user.branchId;

    const since = new Date();
    since.setDate(since.getDate() - days);
    since.setHours(0, 0, 0, 0);

    const managers = await this.findTeamPeople(companyId, branchId, user);
    const managerIds = managers.map((m) => m.id);

    const byManager = {
      companyId,
      branchId,
      managerId: { in: managerIds },
      deletedAt: null,
    };

    const [leadCounts, dealCounts, wonCounts, revenue, overdue] =
      await Promise.all([
        this.prisma.lead.groupBy({
          by: ['managerId'],
          where: { ...byManager, createdAt: { gte: since } },
          _count: { _all: true },
        }),
        this.prisma.deal.groupBy({
          by: ['managerId'],
          where: { ...byManager, createdAt: { gte: since } },
          _count: { _all: true },
        }),
        this.prisma.deal.groupBy({
          by: ['managerId'],
          where: {
            ...byManager,
            status: { in: WON_DEAL_STATUSES },
            contractDate: { gte: since },
          },
          _count: { _all: true },
        }),
        // Payment has no managerId of its own; summed per manager via the
        // deal it belongs to.
        Promise.all(
          managerIds.map((managerId) =>
            this.prisma.payment.aggregate({
              where: {
                deal: { companyId, branchId, managerId },
                paidAt: { gte: since },
                deletedAt: null,
                ...MONEY_PAYMENTS,
              },
              _sum: { amount: true },
            }),
          ),
        ),
        Promise.all(
          managerIds.map((managerId) =>
            this.prisma.paymentSchedule.aggregate({
              where: {
                ...OVERDUE_INSTALLMENT_WHERE,
                deal: {
                  companyId,
                  branchId,
                  managerId,
                  ...dealAttentionWhere('overdue_payments'),
                },
              },
              _sum: { amount: true, paidAmount: true },
              _count: { _all: true },
            }),
          ),
        ),
      ]);

    const countFor = (
      rows: { managerId: string | null; _count: { _all: number } }[],
      id: string,
    ) => rows.find((r) => r.managerId === id)?._count._all ?? 0;

    return {
      periodDays: days,
      managers: managers.map((manager, index) => {
        const leadsAssigned = countFor(leadCounts, manager.id);
        const dealsWon = countFor(wonCounts, manager.id);
        return {
          manager: {
            id: manager.id,
            fullName: manager.fullName,
            email: manager.email,
          },
          isViewer: manager.isViewer,
          leadsAssigned,
          dealsCreated: countFor(dealCounts, manager.id),
          dealsWon,
          conversionRate: leadsAssigned > 0 ? dealsWon / leadsAssigned : 0,
          revenue: Number(revenue[index]._sum.amount ?? 0),
          overduePayments: {
            installments: overdue[index]._count._all,
            amount:
              Number(overdue[index]._sum.amount ?? 0) -
              Number(overdue[index]._sum.paidAmount ?? 0),
          },
        };
      }),
    };
  }

  /**
   * Each manager's results over a dashboard period (to date): contracts
   * signed and their value, cash collected on their deals, new leads and
   * conversion, and what's overdue on their deals now. A team lead sees
   * their own branch, themselves included; a company-wide viewer every
   * branch's managers, or one branch's.
   */
  async getManagerPerformance(
    user: AuthUser,
    period: DashboardPeriod,
    projectId?: string,
    branchId?: string,
  ) {
    if (!user.companyId)
      throw new ForbiddenException('User does not belong to a company');
    const companyId = user.companyId;
    const companyWide = !user.isBranchScoped;
    if (!companyWide && !user.branchId)
      throw new ForbiddenException('User is not assigned to a branch');
    const effectiveBranchId = companyWide ? branchId : user.branchId;
    const { start, now } = periodBounds(period);

    const people = companyWide
      ? (await this.findTeamManagers(companyId, effectiveBranchId)).map(
          (m) => ({ ...m, isViewer: false }),
        )
      : await this.findTeamPeople(companyId, effectiveBranchId, user);
    const ids = people.map((p) => p.id);
    if (ids.length === 0) return { period, managers: [] };

    const dealScope = { companyId, branchId: effectiveBranchId, projectId };

    const [contracts, leads, leadsWithDeal, cash, overdue] = await Promise.all([
      this.prisma.deal.groupBy({
        by: ['managerId'],
        where: {
          ...dealScope,
          managerId: { in: ids },
          deletedAt: null,
          status: { in: WON_DEAL_STATUSES },
          contractDate: { gte: start, lt: now },
        },
        _count: { _all: true },
        _sum: { salePrice: true },
      }),
      this.prisma.lead.groupBy({
        by: ['managerId'],
        where: {
          companyId,
          branchId: effectiveBranchId,
          managerId: { in: ids },
          deletedAt: null,
          createdAt: { gte: start, lt: now },
          ...(projectId ? { preferredProjectId: projectId } : {}),
        },
        _count: { _all: true },
      }),
      this.prisma.lead.groupBy({
        by: ['managerId'],
        where: {
          companyId,
          branchId: effectiveBranchId,
          managerId: { in: ids },
          deletedAt: null,
          createdAt: { gte: start, lt: now },
          ...(projectId ? { preferredProjectId: projectId } : {}),
          client: { deals: { some: { deletedAt: null, projectId } } },
        },
        _count: { _all: true },
      }),
      // Payment has no managerId of its own; summed via its deal.
      Promise.all(
        ids.map((managerId) =>
          this.prisma.payment.aggregate({
            where: {
              deal: { ...dealScope, managerId },
              paidAt: { gte: start, lt: now },
              deletedAt: null,
              ...MONEY_PAYMENTS,
            },
            _sum: { amount: true },
          }),
        ),
      ),
      Promise.all(
        ids.map((managerId) =>
          this.prisma.paymentSchedule.aggregate({
            where: {
              ...OVERDUE_INSTALLMENT_WHERE,
              deal: {
                ...dealScope,
                managerId,
                ...dealAttentionWhere('overdue_payments'),
              },
            },
            _sum: { amount: true, paidAmount: true },
          }),
        ),
      ),
    ]);

    const count = (
      rows: { managerId: string | null; _count: { _all: number } }[],
      id: string,
    ) => rows.find((r) => r.managerId === id)?._count._all ?? 0;

    return {
      period,
      managers: people.map((person, index) => {
        const won = contracts.find((r) => r.managerId === person.id);
        const newLeads = count(leads, person.id);
        const converted = count(leadsWithDeal, person.id);
        return {
          manager: { id: person.id, fullName: person.fullName },
          branch: companyWide ? person.branch : null,
          isViewer: person.isViewer,
          contractsSigned: won?._count._all ?? 0,
          salesVolume: Number(won?._sum.salePrice ?? 0),
          cashCollected: Number(cash[index]._sum.amount ?? 0),
          newLeads,
          conversionRate: newLeads > 0 ? converted / newLeads : 0,
          overdueAmount:
            Number(overdue[index]._sum.amount ?? 0) -
            Number(overdue[index]._sum.paidAmount ?? 0),
        };
      }),
    };
  }
}
