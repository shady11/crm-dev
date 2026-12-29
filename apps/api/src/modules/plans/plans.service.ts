import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AuditAction,
  type Plan,
  PlanRequestStatus,
  Prisma,
  SettingOptionType,
  SubscriptionStatus,
} from '@/generated/prisma/client';
import { PrismaService } from '@/database/prisma.service';
import { AuditLogService } from '@/modules/audit-log/audit-log.service';
import { SettingOptionsService } from '@/modules/setting-options/setting-options.service';
import { AuthUser } from '@/common/types/auth-user.type';
import { CreatePlanDto, UpdatePlanDto } from './dto/plan.dto';
import { UpsertSubscriptionDto } from './dto/subscription.dto';
import { PlanLimitsService } from './plan-limits.service';
import { PlatformNotificationsService } from './platform-notifications.service';
import {
  CreatePlanRequestDto,
  QueryPlanRequestsDto,
} from './dto/plan-request.dto';

const PLAN_INCLUDE = {
  _count: { select: { subscriptions: true } },
} satisfies Prisma.PlanInclude;

/** A price by agreement is the operator's reference, not for the company. */
function withoutAgreedPrice<T extends Plan>(plan: T) {
  return plan.priceByAgreement
    ? { ...plan, priceMonthly: null, priceYearly: null }
    : plan;
}

const REQUEST_INCLUDE = {
  plan: { select: { id: true, name: true } },
  requestedBy: { select: { id: true, fullName: true, email: true } },
} satisfies Prisma.PlanRequestInclude;

@Injectable()
export class PlansService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLog: AuditLogService,
    private readonly settingOptions: SettingOptionsService,
    private readonly planLimits: PlanLimitsService,
    private readonly platformNotifications: PlatformNotificationsService,
  ) {}

  // ---- Plans ---------------------------------------------------------

  findAll(includeInactive: boolean) {
    return this.prisma.plan.findMany({
      where: includeInactive ? {} : { isActive: true },
      include: PLAN_INCLUDE,
      orderBy: [{ sortOrder: 'asc' }, { priceMonthly: 'asc' }, { name: 'asc' }],
    });
  }

  async create(actor: AuthUser, dto: CreatePlanDto) {
    const name = dto.name.trim();
    await this.assertNameIsFree(name);
    const currency = await this.resolveCurrency(dto.currency);

    const plan = await this.prisma.$transaction(async (db) => {
      if (dto.trialDays != null)
        await db.plan.updateMany({ data: { trialDays: null } });
      return db.plan.create({
        data: {
          ...this.toData(dto),
          name,
          currency: currency ?? 'USD',
          priceMonthly: dto.priceMonthly,
          priceYearly: dto.priceYearly,
        },
        include: PLAN_INCLUDE,
      });
    });

    await this.audit(actor, AuditAction.PLAN_CREATED, plan.id, {
      name: plan.name,
    });
    return plan;
  }

  async update(actor: AuthUser, id: string, dto: UpdatePlanDto) {
    const existing = await this.findOne(id);

    const name = dto.name?.trim();
    if (name && name !== existing.name) {
      await this.assertNameIsFree(name, id);
    }

    const currency =
      dto.currency && dto.currency.trim().toUpperCase() !== existing.currency
        ? await this.resolveCurrency(dto.currency)
        : undefined;

    const plan = await this.prisma.$transaction(async (db) => {
      // One trial plan at most: the new one takes over.
      if (dto.trialDays != null) {
        await db.plan.updateMany({
          where: { id: { not: id } },
          data: { trialDays: null },
        });
      }
      return db.plan.update({
        where: { id },
        data: {
          ...this.toData(dto),
          name,
          currency,
          priceMonthly: dto.priceMonthly,
          priceYearly: dto.priceYearly,
        },
        include: PLAN_INCLUDE,
      });
    });

    await this.audit(actor, AuditAction.PLAN_UPDATED, plan.id, {
      name: plan.name,
      changes: { ...dto },
    });
    return plan;
  }

  async remove(actor: AuthUser, id: string) {
    const plan = await this.findOne(id);

    const inUse = await this.prisma.subscription.count({
      where: { planId: id },
    });
    if (inUse > 0) {
      throw new ConflictException(
        'This plan is in use by at least one company — deactivate it instead of deleting it',
      );
    }

    await this.prisma.plan.delete({ where: { id } });
    await this.audit(actor, AuditAction.PLAN_DELETED, plan.id, {
      name: plan.name,
    });
    return { success: true };
  }

  // ---- Subscriptions -------------------------------------------------

  /** The company's plan, its effective limits, what it uses, and any plan it has asked for. */
  async getCompanyPlan(companyId: string) {
    const [subscription, entitlements, usage, pendingRequest] =
      await Promise.all([
        this.prisma.subscription.findUnique({
          where: { companyId },
          include: { plan: true },
        }),
        this.planLimits.getEntitlements(companyId),
        this.planLimits.getUsage(companyId),
        this.prisma.planRequest.findFirst({
          where: { companyId, status: PlanRequestStatus.PENDING },
          include: REQUEST_INCLUDE,
          orderBy: { createdAt: 'desc' },
        }),
      ]);

    return {
      subscription,
      limits: {
        maxProjects: entitlements.maxProjects,
        maxUsers: entitlements.maxUsers,
      },
      usage,
      pendingRequest,
    };
  }

  /**
   * What a company can compare and ask for: the plans on offer. Leaves out
   * how many companies are on each, which is the operator's business.
   */
  async listAvailable() {
    const plans = await this.prisma.plan.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { priceMonthly: 'asc' }, { name: 'asc' }],
    });
    return plans.map(withoutAgreedPrice);
  }

  /** getCompanyPlan as the company itself may see it. */
  async getOwnPlan(companyId: string) {
    const data = await this.getCompanyPlan(companyId);
    const { subscription } = data;
    return {
      ...data,
      subscription: subscription && {
        ...subscription,
        plan: withoutAgreedPrice(subscription.plan),
      },
    };
  }

  /**
   * Whether payment reminders can go out by email. Without a mail server a
   * manager gets a task to remind the client instead, whatever the plan
   * says, so the operator is told.
   */
  emailStatus() {
    return { configured: Boolean(process.env.SMTP_HOST) };
  }

  // ---- Plan requests ---------------------------------------------------

  /** A company asks for another plan. A newer request replaces a pending one. */
  async createRequest(
    actor: AuthUser,
    companyId: string,
    dto: CreatePlanRequestDto,
  ) {
    const plan = await this.prisma.plan.findUnique({
      where: { id: dto.planId },
    });
    if (!plan || !plan.isActive) {
      throw new BadRequestException("This plan isn't on offer");
    }

    const current = await this.prisma.subscription.findUnique({
      where: { companyId },
      select: { planId: true, status: true },
    });
    // Asking to keep the plan of a trial, or one that is unpaid or
    // canceled, is how a company starts paying for it.
    if (
      current?.planId === plan.id &&
      current.status === SubscriptionStatus.ACTIVE
    ) {
      throw new BadRequestException('Your company is already on this plan');
    }

    const replaced = await this.pendingRequests({ companyId });

    const [, created] = await this.prisma.$transaction([
      this.prisma.planRequest.updateMany({
        where: { companyId, status: PlanRequestStatus.PENDING },
        data: { status: PlanRequestStatus.CANCELED, resolvedAt: new Date() },
      }),
      this.prisma.planRequest.create({
        data: {
          companyId,
          planId: plan.id,
          requestedById: actor.id,
          message: dto.message?.trim() || null,
        },
      }),
    ]);

    await this.notifyResolved(replaced, 'canceled');
    await this.platformNotifications.planRequested({
      id: created.id,
      companyId,
      planName: plan.name,
      byName: actor.name,
    });

    return this.getOwnPlan(companyId);
  }

  async cancelOwnRequest(companyId: string) {
    const withdrawn = await this.pendingRequests({ companyId });
    const { count } = await this.prisma.planRequest.updateMany({
      where: { companyId, status: PlanRequestStatus.PENDING },
      data: { status: PlanRequestStatus.CANCELED, resolvedAt: new Date() },
    });
    if (count === 0) {
      throw new NotFoundException('There is no pending plan request');
    }
    await this.notifyResolved(withdrawn, 'canceled');
    return this.getOwnPlan(companyId);
  }

  /** The operator's queue, newest first. Pending only unless a status is given. */
  listRequests(query: QueryPlanRequestsDto) {
    return this.prisma.planRequest.findMany({
      where: {
        status: query.status ?? PlanRequestStatus.PENDING,
        company: { deletedAt: null },
      },
      include: {
        ...REQUEST_INCLUDE,
        company: {
          select: {
            id: true,
            name: true,
            subscription: {
              select: {
                status: true,
                plan: { select: { id: true, name: true } },
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async dismissRequest(actor: AuthUser, id: string) {
    const request = await this.prisma.planRequest.findUnique({
      where: { id },
      include: { plan: { select: { name: true } } },
    });
    if (!request) {
      throw new NotFoundException('Plan request not found');
    }
    if (request.status !== PlanRequestStatus.PENDING) {
      throw new ConflictException('This request has already been dealt with');
    }

    const dismissed = await this.prisma.planRequest.update({
      where: { id },
      data: {
        status: PlanRequestStatus.DISMISSED,
        resolvedById: actor.id,
        resolvedAt: new Date(),
      },
    });
    await this.notifyResolved([request], 'dismissed');
    return dismissed;
  }

  private pendingRequests(where: { companyId: string; planId?: string }) {
    return this.prisma.planRequest.findMany({
      where: { ...where, status: PlanRequestStatus.PENDING },
      select: { id: true, companyId: true, plan: { select: { name: true } } },
    });
  }

  /** Brings the operators' "X asked for Pro" notifications up to date. */
  private async notifyResolved(
    requests: { id: string; companyId: string; plan: { name: string } }[],
    outcome: 'approved' | 'dismissed' | 'canceled',
  ) {
    for (const request of requests) {
      await this.platformNotifications.planRequestResolved(
        {
          id: request.id,
          companyId: request.companyId,
          planName: request.plan.name,
        },
        outcome,
      );
    }
  }

  async upsertSubscription(
    actor: AuthUser,
    companyId: string,
    dto: UpsertSubscriptionDto,
  ) {
    await this.assertCompanyExists(companyId);

    const plan = await this.prisma.plan.findUnique({
      where: { id: dto.planId },
    });
    if (!plan) {
      throw new NotFoundException('Plan not found');
    }

    const current = await this.prisma.subscription.findUnique({
      where: { companyId },
    });
    // A retired plan stays on the companies already on it, but nobody new joins it.
    if (!plan.isActive && current?.planId !== plan.id) {
      throw new BadRequestException(
        "This plan is inactive and can't be given to another company",
      );
    }

    const data = {
      planId: plan.id,
      status: dto.status,
      billingCycle: dto.billingCycle,
      extraProjects: dto.extraProjects,
      extraUsers: dto.extraUsers,
      currentPeriodEnd:
        dto.currentPeriodEnd === undefined
          ? undefined
          : dto.currentPeriodEnd
            ? new Date(dto.currentPeriodEnd)
            : null,
      note: dto.note === undefined ? undefined : dto.note?.trim() || null,
    };

    await this.prisma.subscription.upsert({
      where: { companyId },
      create: { companyId, ...data },
      update: data,
    });

    // Giving the company the plan it asked for answers its request, but only
    // once the plan is active: left on a trial, unpaid or canceled, the
    // company hasn't got what it asked for and may still be read-only.
    const status = dto.status ?? current?.status ?? SubscriptionStatus.ACTIVE;
    if (status === SubscriptionStatus.ACTIVE) {
      const answered = await this.pendingRequests({
        companyId,
        planId: plan.id,
      });
      await this.prisma.planRequest.updateMany({
        where: {
          companyId,
          planId: plan.id,
          status: PlanRequestStatus.PENDING,
        },
        data: {
          status: PlanRequestStatus.APPROVED,
          resolvedById: actor.id,
          resolvedAt: new Date(),
        },
      });
      await this.notifyResolved(answered, 'approved');
    }

    await this.audit(
      actor,
      AuditAction.SUBSCRIPTION_UPDATED,
      companyId,
      {
        plan: plan.name,
        previousPlanId: current?.planId ?? null,
        changes: { ...dto },
      },
      companyId,
    );

    return this.getCompanyPlan(companyId);
  }

  async removeSubscription(actor: AuthUser, companyId: string) {
    const current = await this.prisma.subscription.findUnique({
      where: { companyId },
      include: { plan: { select: { name: true } } },
    });
    if (!current) {
      throw new NotFoundException('This company has no plan');
    }

    await this.prisma.subscription.delete({ where: { companyId } });
    await this.audit(
      actor,
      AuditAction.SUBSCRIPTION_REMOVED,
      companyId,
      { plan: current.plan.name },
      companyId,
    );
    return { success: true };
  }

  // ---- Helpers -------------------------------------------------------

  private toData(dto: UpdatePlanDto) {
    return {
      description:
        dto.description === undefined
          ? undefined
          : dto.description?.trim() || null,
      priceByAgreement: dto.priceByAgreement,
      maxProjects: dto.maxProjects,
      maxUsers: dto.maxUsers,
      extraProjectPrice: dto.extraProjectPrice,
      extraUserPrice: dto.extraUserPrice,
      features: dto.features,
      highlights: dto.highlights?.map((line) => line.trim()).filter(Boolean),
      isActive: dto.isActive,
      sortOrder: dto.sortOrder,
      trialDays: dto.trialDays,
    };
  }

  private async findOne(id: string) {
    const plan = await this.prisma.plan.findUnique({ where: { id } });
    if (!plan) {
      throw new NotFoundException('Plan not found');
    }
    return plan;
  }

  private async assertNameIsFree(name: string, exceptId?: string) {
    const existing = await this.prisma.plan.findFirst({
      where: {
        name: { equals: name, mode: 'insensitive' },
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
    });
    if (existing) {
      throw new ConflictException('A plan with this name already exists');
    }
  }

  private async resolveCurrency(currency: string | undefined) {
    if (!currency) return undefined;
    const code = currency.trim().toUpperCase();
    await this.settingOptions.assertActiveOption(
      SettingOptionType.CURRENCY,
      code,
    );
    return code;
  }

  private async assertCompanyExists(companyId: string) {
    const company = await this.prisma.company.findFirst({
      where: { id: companyId, deletedAt: null },
      select: { id: true },
    });
    if (!company) {
      throw new NotFoundException('Company not found');
    }
  }

  private audit(
    actor: AuthUser,
    action: AuditAction,
    targetId: string,
    metadata: Record<string, unknown>,
    companyId?: string,
  ) {
    return this.auditLog.record({
      actorId: actor.id,
      actorEmail: actor.email,
      action,
      targetType: companyId ? 'Subscription' : 'Plan',
      targetId,
      companyId,
      metadata: metadata as Prisma.InputJsonValue,
    });
  }
}
