import { exportLabels } from '@/common/i18n/export-labels';
import type { DocumentLanguage } from '@/modules/document-generation/document-language';
import { ForbiddenException, Injectable } from '@nestjs/common';
import { objectsToRows, writeXlsx } from '@/common/utils/spreadsheet.util';
import { DealStatus, LeadStatus } from '@/generated/prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AuthUser } from '@/common/types/auth-user.type';
import { WON_DEAL_STATUSES } from '@/modules/deals/deal.constants';
import { resolveBranchId, isSelfScoped } from './dashboard-scope';

/** The lead-to-deal funnel and its Excel export. */
@Injectable()
export class DashboardFunnelService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Lead → deal → won conversion funnel, the first thing a pilot sponsor
   * asks a CRM for and — until now — the one number this dashboard
   * couldn't produce (getKpis/getMyPerformance only ever counted a single
   * stage in isolation). Lead status counts and deal status counts are
   * necessarily two separate breakdowns (a lead and its resulting deal are
   * different rows), so the funnel below is assembled from both rather
   * than a single groupBy.
   */
  async getFunnel(
    user: AuthUser,
    projectId?: string,
    branchId?: string,
    managerId?: string,
  ) {
    if (!user.companyId)
      throw new ForbiddenException('User does not belong to a company');
    const companyId = user.companyId;
    const effectiveBranchId = resolveBranchId(user, branchId);
    // SM-A1: a self-scoped viewer's funnel counts only leads/deals they
    // manage, not the whole branch's. Anyone else may narrow it to one
    // manager; the branch filter above still applies, so a Sales Head
    // naming another branch's manager just gets an empty funnel.
    const selfScoped = isSelfScoped(user)
      ? { managerId: user.id }
      : managerId
        ? { managerId }
        : {};

    const leadWhere = {
      companyId,
      branchId: effectiveBranchId,
      ...selfScoped,
      deletedAt: null,
    };
    // A lead "reached" a stage when the client it became has a deal at
    // that stage. Counting leads, not deals, keeps both rates at or below
    // 100%: deals booked for walk-in clients have no lead behind them.
    const dealWhere = { deletedAt: null, projectId };

    const [
      leadCounts,
      dealCounts,
      wonDeals,
      totalLeads,
      leadsWithDeal,
      leadsWon,
    ] = await Promise.all([
      this.prisma.lead.groupBy({
        by: ['status'],
        where: {
          companyId,
          branchId: effectiveBranchId,
          ...selfScoped,
          deletedAt: null,
        },
        _count: { _all: true },
      }),
      this.prisma.deal.groupBy({
        by: ['status'],
        where: {
          companyId,
          projectId,
          branchId: effectiveBranchId,
          ...selfScoped,
        },
        _count: { _all: true },
      }),
      this.prisma.deal.count({
        where: {
          companyId,
          projectId,
          branchId: effectiveBranchId,
          ...selfScoped,
          status: { in: WON_DEAL_STATUSES },
        },
      }),
      this.prisma.lead.count({ where: leadWhere }),
      this.prisma.lead.count({
        where: { ...leadWhere, client: { deals: { some: dealWhere } } },
      }),
      this.prisma.lead.count({
        where: {
          ...leadWhere,
          client: {
            deals: {
              some: { ...dealWhere, status: { in: WON_DEAL_STATUSES } },
            },
          },
        },
      }),
    ]);

    const leadsByStatus = Object.values(LeadStatus).map((status) => ({
      status,
      count: leadCounts.find((c) => c.status === status)?._count._all ?? 0,
    }));

    const dealsByStatus = Object.values(DealStatus).map((status) => ({
      status,
      count: dealCounts.find((c) => c.status === status)?._count._all ?? 0,
    }));

    return {
      leadsByStatus,
      dealsByStatus,
      totalLeads,
      totalDeals: dealCounts.reduce((sum, c) => sum + c._count._all, 0),
      dealsWon: wonDeals,
      leadsWithDeal,
      leadsWon,
      leadToDealConversionRate: totalLeads > 0 ? leadsWithDeal / totalLeads : 0,
      leadToWonConversionRate: totalLeads > 0 ? leadsWon / totalLeads : 0,
    };
  }

  /**
   * Excel export of the funnel above — the second thing a pilot sponsor
   * asks for after "what's our conversion rate", right before "can I get
   * this in Excel". Written with the shared spreadsheet helper
   * (common/utils/spreadsheet.util.ts).
   */
  async exportFunnelXlsx(
    user: AuthUser,
    projectId?: string,
    branchId?: string,
    managerId?: string,
    language: DocumentLanguage = 'en',
  ): Promise<Buffer> {
    const funnel = await this.getFunnel(user, projectId, branchId, managerId);
    const labels = exportLabels(language);
    const L = labels.funnel;

    const leads = objectsToRows(
      funnel.leadsByStatus.map((row) => ({
        [L.status]: labels.leadStatus[row.status] ?? row.status,
        [L.leads]: row.count,
      })),
    );
    const deals = objectsToRows(
      funnel.dealsByStatus.map((row) => ({
        [L.status]: labels.dealStatus[row.status] ?? row.status,
        [L.deals]: row.count,
      })),
    );
    const summary = objectsToRows([
      { [L.metric]: L.totalLeads, [L.value]: funnel.totalLeads },
      { [L.metric]: L.totalDeals, [L.value]: funnel.totalDeals },
      { [L.metric]: L.dealsWon, [L.value]: funnel.dealsWon },
      { [L.metric]: L.leadToDeal, [L.value]: funnel.leadToDealConversionRate },
      { [L.metric]: L.leadToWon, [L.value]: funnel.leadToWonConversionRate },
    ]);

    return writeXlsx([
      { name: L.leadsSheet, rows: leads },
      { name: L.dealsSheet, rows: deals },
      { name: L.summarySheet, rows: summary },
    ]);
  }
}
