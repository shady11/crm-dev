import {
    applyDecorators,
    CanActivate,
    ExecutionContext,
    ForbiddenException,
    Injectable,
    SetMetadata,
    UseGuards,
} from "@nestjs/common";
import {Reflector} from "@nestjs/core";
import {AuthUser} from "@/common/types/auth-user.type";
import {PlanLimitsService} from "./plan-limits.service";
import type {PlanFeature} from "./plan-features";

export const PLAN_FEATURE_KEY = "planFeature";

/**
 * Lets a request through only when the caller's company plan includes the
 * feature. A company with no plan, and the platform operator, always pass.
 * Runs after the controller's own guards, so request.user is already set.
 */
@Injectable()
export class PlanFeatureGuard implements CanActivate {
    constructor(
        private readonly reflector: Reflector,
        private readonly planLimits: PlanLimitsService,
    ) {}

    async canActivate(context: ExecutionContext): Promise<boolean> {
        const feature = this.reflector.getAllAndOverride<PlanFeature | undefined>(PLAN_FEATURE_KEY, [
            context.getHandler(),
            context.getClass(),
        ]);
        if (!feature) return true;

        const user = context.switchToHttp().getRequest().user as AuthUser | undefined;
        if (!user || user.isSuperAdmin || !user.companyId) return true;

        if (await this.planLimits.hasFeature(user.companyId, feature)) return true;

        throw new ForbiddenException({
            statusCode: 403,
            error: "Forbidden",
            code: "PLAN_FEATURE_UNAVAILABLE",
            feature,
            message: "This feature isn't included in your plan. Upgrade the plan to use it.",
        });
    }
}

export const RequireFeature = (feature: PlanFeature) =>
    applyDecorators(SetMetadata(PLAN_FEATURE_KEY, feature), UseGuards(PlanFeatureGuard));
