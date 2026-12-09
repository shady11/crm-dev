import {Body, Controller, Delete, ForbiddenException, Get, Param, Patch, Post, Put, Query, UseGuards} from "@nestjs/common";
import {JwtAuthGuard} from "@/modules/auth/guards/jwt-auth.guard";
import {PermissionsGuard} from "@/common/guards/permissions.guard";
import {RequirePermissions} from "@/common/decorators/permissions.decorator";
import {CurrentUser} from "@/common/decorators/current-user.decorator";
import {AuthUser} from "@/common/types/auth-user.type";
import {PlansService} from "./plans.service";
import {CreatePlanDto, UpdatePlanDto} from "./dto/plan.dto";
import {UpsertSubscriptionDto} from "./dto/subscription.dto";
import {PLAN_FEATURES} from "./plan-features";
import {CreatePlanRequestDto, QueryPlanRequestsDto} from "./dto/plan-request.dto";

/**
 * Plans and which company is on which. Everything here is the platform
 * operator's (plans.manage, granted to no Role), except GET /plans/me: a
 * company's own plan, limits and usage, for its settings page.
 */
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermissions("plans.manage")
@Controller("plans")
export class PlansController {
    constructor(private readonly plansService: PlansService) {}

    @Get()
    findAll(@Query("includeInactive") includeInactive?: string) {
        return this.plansService.findAll(includeInactive === "true");
    }

    @Get("features")
    features() {
        return PLAN_FEATURES;
    }

    @RequirePermissions("company_settings.view")
    @Get("me")
    findOwn(@CurrentUser() actor: AuthUser) {
        return this.plansService.getCompanyPlan(ownCompanyId(actor));
    }

    // The plans a company can compare and ask for.
    @RequirePermissions("company_settings.view")
    @Get("available")
    available() {
        return this.plansService.listAvailable();
    }

    // company_settings.edit, checked by canRequestPlan: a read-only
    // company's users have lost that permission (see trial.ts), and asking
    // for a plan is how they get going again.
    @RequirePermissions("company_settings.view")
    @Post("requests")
    requestPlan(@CurrentUser() actor: AuthUser, @Body() dto: CreatePlanRequestDto) {
        assertCanRequestPlan(actor);
        return this.plansService.createRequest(actor, ownCompanyId(actor), dto);
    }

    @RequirePermissions("company_settings.view")
    @Delete("requests/me")
    cancelOwnRequest(@CurrentUser() actor: AuthUser) {
        assertCanRequestPlan(actor);
        return this.plansService.cancelOwnRequest(ownCompanyId(actor));
    }

    @Get("requests")
    listRequests(@Query() query: QueryPlanRequestsDto) {
        return this.plansService.listRequests(query);
    }

    @Post("requests/:id/dismiss")
    dismissRequest(@CurrentUser() actor: AuthUser, @Param("id") id: string) {
        return this.plansService.dismissRequest(actor, id);
    }

    @Post()
    create(@CurrentUser() actor: AuthUser, @Body() dto: CreatePlanDto) {
        return this.plansService.create(actor, dto);
    }

    @Patch(":id")
    update(@CurrentUser() actor: AuthUser, @Param("id") id: string, @Body() dto: UpdatePlanDto) {
        return this.plansService.update(actor, id, dto);
    }

    @Delete(":id")
    remove(@CurrentUser() actor: AuthUser, @Param("id") id: string) {
        return this.plansService.remove(actor, id);
    }

    @Get("companies/:companyId")
    findForCompany(@Param("companyId") companyId: string) {
        return this.plansService.getCompanyPlan(companyId);
    }

    @Put("companies/:companyId")
    upsertSubscription(
        @CurrentUser() actor: AuthUser,
        @Param("companyId") companyId: string,
        @Body() dto: UpsertSubscriptionDto,
    ) {
        return this.plansService.upsertSubscription(actor, companyId, dto);
    }

    @Delete("companies/:companyId")
    removeSubscription(@CurrentUser() actor: AuthUser, @Param("companyId") companyId: string) {
        return this.plansService.removeSubscription(actor, companyId);
    }
}

/** The caller's own company, never a client-supplied id. */
function ownCompanyId(actor: AuthUser): string {
    if (!actor.companyId) {
        throw new ForbiddenException("User does not belong to a company");
    }
    return actor.companyId;
}

function assertCanRequestPlan(actor: AuthUser) {
    if (!actor.company?.canRequestPlan) {
        throw new ForbiddenException("Only someone who can change the company's settings can ask for a plan");
    }
}
