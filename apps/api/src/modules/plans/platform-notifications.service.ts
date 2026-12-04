import {Injectable, Logger} from "@nestjs/common";
import {ModuleRef} from "@nestjs/core";
import {Cron, CronExpression} from "@nestjs/schedule";
import {NotificationEntityType, NotificationType, Prisma, SubscriptionStatus} from "@/generated/prisma/client";
import {PrismaService} from "@/database/prisma.service";
import {NotificationsService} from "@/modules/notifications/notifications.service";
import type {NotificationTemplate} from "@/modules/notifications/notification-templates";

const DAY = 24 * 60 * 60 * 1000;
/** How far ahead of a paid period's end the operator is told. */
export const SUBSCRIPTION_ENDING_DAYS = 7;

type ResolvedOutcome = "approved" | "dismissed" | "canceled";

/**
 * Notifications for the platform operator: every active SUPER_ADMIN gets
 * each one in their bell. Each notification is about one company, stored as
 * its companyId (see the Notification model).
 *
 * Never lets a failure here undo what triggered it: a plan request is still
 * saved, and a limit still enforced, if the bell can't be told.
 */
@Injectable()
export class PlatformNotificationsService {
    private readonly logger = new Logger(PlatformNotificationsService.name);

    constructor(
        private readonly prisma: PrismaService,
        private readonly moduleRef: ModuleRef,
    ) {}

    /**
     * Looked up at call time: NotificationsModule reaches the users module
     * through AuthModule, and UsersService needs PlanLimitsService from here,
     * so importing it would be a module cycle (same as UsersService's
     * HandoverService).
     */
    private get notifications() {
        return this.moduleRef.get(NotificationsService, {strict: false});
    }

    async planRequested(request: {id: string; companyId: string; planName: string; byName: string}) {
        await this.safely(async () => {
            const companyName = await this.companyName(request.companyId);
            await this.toOperators({
                companyId: request.companyId,
                type: NotificationType.PLAN_REQUESTED,
                entityType: NotificationEntityType.PLAN_REQUEST,
                entityId: request.id,
                title: `${companyName} asked for the ${request.planName} plan`,
                message: `Requested by ${request.byName}`,
                templateKey: "planRequested",
                params: {
                    companyName,
                    planName: request.planName,
                    byName: request.byName,
                },
            });
        });
    }

    /** Turns "X asked for Pro" into how it ended, for every operator who was told. */
    async planRequestResolved(request: {id: string; companyId: string; planName: string}, outcome: ResolvedOutcome) {
        await this.safely(async () => {
            const companyName = await this.companyName(request.companyId);
            const template = {
                approved: {
                    templateKey: "planRequestApproved",
                    title: `${companyName} moved to the ${request.planName} plan`,
                },
                dismissed: {
                    templateKey: "planRequestDismissed",
                    title: `${companyName}'s request for ${request.planName} dismissed`,
                },
                canceled: {
                    templateKey: "planRequestCanceled",
                    title: `${companyName} withdrew its request for ${request.planName}`,
                },
            }[outcome];

            await this.notifications.resolveForEntity({
                companyId: request.companyId,
                type: NotificationType.PLAN_REQUESTED,
                entityType: NotificationEntityType.PLAN_REQUEST,
                entityId: request.id,
                resolvedType: NotificationType.PLAN_REQUEST_RESOLVED,
                title: template.title,
                templateKey: template.templateKey,
                params: {companyName, planName: request.planName},
            } as Parameters<NotificationsService["resolveForEntity"]>[0]);
        });
    }

    /**
     * A company ran into its plan's limit — the moment to offer it more.
     * At most once a day per company and resource.
     */
    async planLimitReached(companyId: string, resource: "projects" | "users", limit: number) {
        await this.safely(async () => {
            const companyName = await this.companyName(companyId);
            await this.toOperators(
                {
                    companyId,
                    type: NotificationType.PLAN_LIMIT_REACHED,
                    entityType: NotificationEntityType.COMPANY,
                    entityId: companyId,
                    title: `${companyName} reached its ${resource} limit (${limit})`,
                    templateKey: "planLimitReached",
                    params: {companyName, resource, limit},
                },
                {since: new Date(Date.now() - DAY), params: {resource}},
            );
        });
    }

    /**
     * Daily: paid periods ending within SUBSCRIPTION_ENDING_DAYS, and ones
     * that have ended. Once per company per period-end date, so moving the
     * date on (a renewal) starts the reminders afresh.
     */
    @Cron(CronExpression.EVERY_DAY_AT_9AM)
    async checkSubscriptionPeriods(now = new Date()) {
        const subscriptions = await this.prisma.subscription.findMany({
            where: {
                status: {not: SubscriptionStatus.CANCELED},
                currentPeriodEnd: {
                    not: null,
                    lte: new Date(now.getTime() + SUBSCRIPTION_ENDING_DAYS * DAY),
                },
                company: {deletedAt: null},
            },
            select: {
                companyId: true,
                status: true,
                currentPeriodEnd: true,
                company: {select: {name: true}},
                plan: {select: {name: true}},
            },
        });

        for (const subscription of subscriptions) {
            const end = subscription.currentPeriodEnd!;
            const date = end.toISOString().slice(0, 10);
            const expired = end.getTime() < now.getTime();
            const companyName = subscription.company.name;
            const planName = subscription.plan.name;
            // A trial that ends locks the company (see trial.ts), so it reads differently.
            const trial = subscription.status === SubscriptionStatus.TRIAL;
            const templateKey = trial
                ? expired ? "trialEnded" : "trialEnding"
                : expired ? "subscriptionExpired" : "subscriptionEnding";
            const what = trial ? "trial" : "plan";

            await this.toOperators(
                {
                    companyId: subscription.companyId,
                    type: expired ? NotificationType.SUBSCRIPTION_EXPIRED : NotificationType.SUBSCRIPTION_ENDING,
                    entityType: NotificationEntityType.COMPANY,
                    entityId: subscription.companyId,
                    title: expired
                        ? `${companyName}'s ${planName} ${what} ended on ${date}`
                        : `${companyName}'s ${planName} ${what} ends on ${date}`,
                    templateKey,
                    params: {companyName, planName, date},
                },
                {params: {date}},
            );
        }
    }

    /**
     * Sends one notification to every active operator, skipping any operator
     * who already has the same one: same type and company, created after
     * `since` if given, and with the same values for the `params` given.
     */
    private async toOperators(
        notification: {
            companyId: string;
            type: NotificationType;
            entityType: NotificationEntityType;
            entityId: string;
            title: string;
            message?: string;
        } & NotificationTemplate,
        dedupe?: {since?: Date; params?: Record<string, string>},
    ) {
        await this.safely(async () => {
            const operators = await this.prisma.user.findMany({
                where: {isSuperAdmin: true, isActive: true, deletedAt: null},
                select: {id: true},
            });

            for (const operator of operators) {
                if (dedupe) {
                    const existing = await this.prisma.notification.findFirst({
                        where: {
                            userId: operator.id,
                            type: notification.type,
                            entityId: notification.entityId,
                            ...(dedupe.since ? {createdAt: {gte: dedupe.since}} : {}),
                            AND: Object.entries(dedupe.params ?? {}).map(
                                ([key, value]): Prisma.NotificationWhereInput => ({
                                    params: {path: [key], equals: value},
                                }),
                            ),
                        },
                        select: {id: true},
                    });
                    if (existing) continue;
                }

                // One operator's failure (a dropped socket) mustn't cost the rest theirs.
                await this.safely(() =>
                    this.notifications.create({...notification, userId: operator.id}).then(() => undefined),
                );
            }
        });
    }

    private async companyName(companyId: string) {
        const company = await this.prisma.company.findUnique({
            where: {id: companyId},
            select: {name: true},
        });
        return company?.name ?? "A company";
    }

    private async safely(work: () => Promise<void>) {
        try {
            await work();
        } catch (error) {
            this.logger.error(`Couldn't notify the platform operator: ${(error as Error).message}`);
        }
    }
}
