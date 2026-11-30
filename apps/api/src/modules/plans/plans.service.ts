import {BadRequestException, ConflictException, Injectable, NotFoundException} from "@nestjs/common";
import {AuditAction, Prisma, SettingOptionType} from "@/generated/prisma/client";
import {PrismaService} from "@/database/prisma.service";
import {AuditLogService} from "@/modules/audit-log/audit-log.service";
import {SettingOptionsService} from "@/modules/setting-options/setting-options.service";
import {AuthUser} from "@/common/types/auth-user.type";
import {CreatePlanDto, UpdatePlanDto} from "./dto/plan.dto";
import {UpsertSubscriptionDto} from "./dto/subscription.dto";
import {PlanLimitsService} from "./plan-limits.service";

const PLAN_INCLUDE = {_count: {select: {subscriptions: true}}} satisfies Prisma.PlanInclude;

@Injectable()
export class PlansService {
    constructor(
        private readonly prisma: PrismaService,
        private readonly auditLog: AuditLogService,
        private readonly settingOptions: SettingOptionsService,
        private readonly planLimits: PlanLimitsService,
    ) {}

    // ---- Plans ---------------------------------------------------------

    findAll(includeInactive: boolean) {
        return this.prisma.plan.findMany({
            where: includeInactive ? {} : {isActive: true},
            include: PLAN_INCLUDE,
            orderBy: [{sortOrder: "asc"}, {priceMonthly: "asc"}, {name: "asc"}],
        });
    }

    async create(actor: AuthUser, dto: CreatePlanDto) {
        const name = dto.name.trim();
        await this.assertNameIsFree(name);
        const currency = await this.resolveCurrency(dto.currency);

        const plan = await this.prisma.plan.create({
            data: {
                ...this.toData(dto),
                name,
                currency: currency ?? "USD",
                priceMonthly: dto.priceMonthly,
                priceYearly: dto.priceYearly,
            },
            include: PLAN_INCLUDE,
        });

        await this.audit(actor, AuditAction.PLAN_CREATED, plan.id, {name: plan.name});
        return plan;
    }

    async update(actor: AuthUser, id: string, dto: UpdatePlanDto) {
        const existing = await this.findOne(id);

        const name = dto.name?.trim();
        if (name && name !== existing.name) {
            await this.assertNameIsFree(name, id);
        }

        const currency = dto.currency && dto.currency.trim().toUpperCase() !== existing.currency
            ? await this.resolveCurrency(dto.currency)
            : undefined;

        const plan = await this.prisma.plan.update({
            where: {id},
            data: {
                ...this.toData(dto),
                name,
                currency,
                priceMonthly: dto.priceMonthly,
                priceYearly: dto.priceYearly,
            },
            include: PLAN_INCLUDE,
        });

        await this.audit(actor, AuditAction.PLAN_UPDATED, plan.id, {name: plan.name, changes: {...dto}});
        return plan;
    }

    async remove(actor: AuthUser, id: string) {
        const plan = await this.findOne(id);

        const inUse = await this.prisma.subscription.count({where: {planId: id}});
        if (inUse > 0) {
            throw new ConflictException(
                "This plan is in use by at least one company — deactivate it instead of deleting it",
            );
        }

        await this.prisma.plan.delete({where: {id}});
        await this.audit(actor, AuditAction.PLAN_DELETED, plan.id, {name: plan.name});
        return {success: true};
    }

    // ---- Subscriptions -------------------------------------------------

    /** The company's plan, its effective limits and what it currently uses. */
    async getCompanyPlan(companyId: string) {
        const [subscription, entitlements, usage] = await Promise.all([
            this.prisma.subscription.findUnique({where: {companyId}, include: {plan: true}}),
            this.planLimits.getEntitlements(companyId),
            this.planLimits.getUsage(companyId),
        ]);

        return {
            subscription,
            limits: {maxProjects: entitlements.maxProjects, maxUsers: entitlements.maxUsers},
            usage,
        };
    }

    async upsertSubscription(actor: AuthUser, companyId: string, dto: UpsertSubscriptionDto) {
        await this.assertCompanyExists(companyId);

        const plan = await this.prisma.plan.findUnique({where: {id: dto.planId}});
        if (!plan) {
            throw new NotFoundException("Plan not found");
        }

        const current = await this.prisma.subscription.findUnique({where: {companyId}});
        // A retired plan stays on the companies already on it, but nobody new joins it.
        if (!plan.isActive && current?.planId !== plan.id) {
            throw new BadRequestException("This plan is inactive and can't be given to another company");
        }

        const data = {
            planId: plan.id,
            status: dto.status,
            billingCycle: dto.billingCycle,
            extraProjects: dto.extraProjects,
            extraUsers: dto.extraUsers,
            currentPeriodEnd:
                dto.currentPeriodEnd === undefined ? undefined : dto.currentPeriodEnd ? new Date(dto.currentPeriodEnd) : null,
            note: dto.note === undefined ? undefined : dto.note?.trim() || null,
        };

        await this.prisma.subscription.upsert({
            where: {companyId},
            create: {companyId, ...data},
            update: data,
        });

        await this.audit(actor, AuditAction.SUBSCRIPTION_UPDATED, companyId, {
            plan: plan.name,
            previousPlanId: current?.planId ?? null,
            changes: {...dto},
        }, companyId);

        return this.getCompanyPlan(companyId);
    }

    async removeSubscription(actor: AuthUser, companyId: string) {
        const current = await this.prisma.subscription.findUnique({
            where: {companyId},
            include: {plan: {select: {name: true}}},
        });
        if (!current) {
            throw new NotFoundException("This company has no plan");
        }

        await this.prisma.subscription.delete({where: {companyId}});
        await this.audit(actor, AuditAction.SUBSCRIPTION_REMOVED, companyId, {plan: current.plan.name}, companyId);
        return {success: true};
    }

    // ---- Helpers -------------------------------------------------------

    private toData(dto: UpdatePlanDto) {
        return {
            description: dto.description === undefined ? undefined : dto.description?.trim() || null,
            maxProjects: dto.maxProjects,
            maxUsers: dto.maxUsers,
            extraProjectPrice: dto.extraProjectPrice,
            extraUserPrice: dto.extraUserPrice,
            features: dto.features,
            highlights: dto.highlights?.map((line) => line.trim()).filter(Boolean),
            isActive: dto.isActive,
            sortOrder: dto.sortOrder,
        };
    }

    private async findOne(id: string) {
        const plan = await this.prisma.plan.findUnique({where: {id}});
        if (!plan) {
            throw new NotFoundException("Plan not found");
        }
        return plan;
    }

    private async assertNameIsFree(name: string, exceptId?: string) {
        const existing = await this.prisma.plan.findFirst({
            where: {name: {equals: name, mode: "insensitive"}, ...(exceptId ? {id: {not: exceptId}} : {})},
        });
        if (existing) {
            throw new ConflictException("A plan with this name already exists");
        }
    }

    private async resolveCurrency(currency: string | undefined) {
        if (!currency) return undefined;
        const code = currency.trim().toUpperCase();
        await this.settingOptions.assertActiveOption(SettingOptionType.CURRENCY, code);
        return code;
    }

    private async assertCompanyExists(companyId: string) {
        const company = await this.prisma.company.findFirst({where: {id: companyId, deletedAt: null}, select: {id: true}});
        if (!company) {
            throw new NotFoundException("Company not found");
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
            targetType: companyId ? "Subscription" : "Plan",
            targetId,
            companyId,
            metadata: metadata as Prisma.InputJsonValue,
        });
    }
}
