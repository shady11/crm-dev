import { ForbiddenException, Injectable, Optional } from '@nestjs/common';
import { ProjectStatus } from '@/generated/prisma/client';
import { PrismaService } from '@/database/prisma.service';
import type { PlanFeature } from './plan-features';
import { PlatformNotificationsService } from './platform-notifications.service';

/**
 * Projects in these statuses take one of the plan's project slots. DRAFT is
 * free so a company can set a project up before paying for it; sold-out,
 * completed and archived projects are free so a developer still collecting
 * installments on an old building isn't pushed to upgrade for it.
 */
export const SLOT_PROJECT_STATUSES: readonly ProjectStatus[] = [
  ProjectStatus.PLANNING,
  ProjectStatus.ACTIVE,
  ProjectStatus.PAUSED,
];

export function takesProjectSlot(
  status: ProjectStatus | null | undefined,
): boolean {
  return status != null && SLOT_PROJECT_STATUSES.includes(status);
}

export type CompanyEntitlements = {
  /** False when the company has no subscription: no limits, every feature. */
  hasPlan: boolean;
  /** Effective limits, add-ons included. null = unlimited. */
  maxProjects: number | null;
  maxUsers: number | null;
  features: string[] | null;
};

export type CompanyUsage = { projects: number; users: number };

/**
 * Reads a company's plan limits and checks them. Global, so ProjectsService,
 * UsersService and PlanFeatureGuard can all reach it without importing the
 * plans module.
 */
@Injectable()
export class PlanLimitsService {
  constructor(
    private readonly prisma: PrismaService,
    // Optional so the limit checks stand on their own in unit tests.
    @Optional()
    private readonly platformNotifications?: PlatformNotificationsService,
  ) {}

  async getEntitlements(companyId: string): Promise<CompanyEntitlements> {
    const subscription = await this.prisma.subscription.findUnique({
      where: { companyId },
      select: {
        extraProjects: true,
        extraUsers: true,
        plan: { select: { maxProjects: true, maxUsers: true, features: true } },
      },
    });

    if (!subscription) {
      return {
        hasPlan: false,
        maxProjects: null,
        maxUsers: null,
        features: null,
      };
    }

    const { plan } = subscription;

    return {
      hasPlan: true,
      maxProjects:
        plan.maxProjects === null
          ? null
          : plan.maxProjects + subscription.extraProjects,
      maxUsers:
        plan.maxUsers === null ? null : plan.maxUsers + subscription.extraUsers,
      features: plan.features,
    };
  }

  async getUsage(companyId: string): Promise<CompanyUsage> {
    const [projects, users] = await Promise.all([
      this.prisma.project.count({
        where: {
          companyId,
          deletedAt: null,
          status: { in: [...SLOT_PROJECT_STATUSES] },
        },
      }),
      this.prisma.user.count({
        where: { companyId, isActive: true, deletedAt: null },
      }),
    ]);

    return { projects, users };
  }

  async hasFeature(companyId: string, feature: PlanFeature): Promise<boolean> {
    const { features } = await this.getEntitlements(companyId);
    return features === null || features.includes(feature);
  }

  /** Before a project starts taking a slot: created in, or moved into, a slot status. */
  async assertCanAddProject(companyId: string): Promise<void> {
    const { maxProjects } = await this.getEntitlements(companyId);
    if (maxProjects === null) return;

    const { projects } = await this.getUsage(companyId);
    if (projects >= maxProjects) {
      await this.platformNotifications?.planLimitReached(
        companyId,
        'projects',
        maxProjects,
      );
      throw limitReached('projects', maxProjects);
    }
  }

  /**
   * Before a user becomes active: created, or reactivated. `byOperator`: the
   * operator is the one trying, so they aren't also notified about it.
   */
  async assertCanAddUser(
    companyId: string,
    { byOperator = false } = {},
  ): Promise<void> {
    const { maxUsers } = await this.getEntitlements(companyId);
    if (maxUsers === null) return;

    const { users } = await this.getUsage(companyId);
    if (users >= maxUsers) {
      if (!byOperator) {
        await this.platformNotifications?.planLimitReached(
          companyId,
          'users',
          maxUsers,
        );
      }
      throw limitReached('users', maxUsers);
    }
  }
}

function limitReached(resource: 'projects' | 'users', limit: number) {
  const message =
    resource === 'projects'
      ? `Your plan allows ${limit} project(s) in sale at once. Upgrade the plan or move a project to sold out, completed or archived.`
      : `Your plan allows ${limit} active user(s). Upgrade the plan or deactivate a user first.`;

  return new ForbiddenException({
    statusCode: 403,
    error: 'Forbidden',
    code: 'PLAN_LIMIT_REACHED',
    resource,
    limit,
    message,
  });
}

export function featureUnavailable(feature: PlanFeature) {
  return new ForbiddenException({
    statusCode: 403,
    error: 'Forbidden',
    code: 'PLAN_FEATURE_UNAVAILABLE',
    feature,
    message:
      "This feature isn't included in your plan. Upgrade the plan to use it.",
  });
}
