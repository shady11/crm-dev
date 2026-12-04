import {BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException} from "@nestjs/common";
import {startTrial} from "@/modules/plans/trial";
import * as bcrypt from "bcrypt";
import {generateStrongPassword} from "@/common/constants/password-policy.constants";
import {ModuleRef} from "@nestjs/core";
import {HandoverService} from "@/modules/team/handover.service";
import {DeactivateCompanyUserDto} from "./dto/deactivate-company-user.dto";
import {AuditAction, Prisma} from "@/generated/prisma/client";
import {PrismaService} from "@/database/prisma.service";
import {ACTIVE_DEAL_STATUSES} from "@/modules/deals/deal.constants";
import {AuditLogService} from "@/modules/audit-log/audit-log.service";
import {ImpersonationService} from "@/modules/impersonation/impersonation.service";
import {SettingOptionsService} from "@/modules/setting-options/setting-options.service";
import {RbacService} from "@/modules/rbac/rbac.service";
import {AuthUser} from "@/common/types/auth-user.type";
import {CreateCompanyDto} from "./dto/create-company.dto";
import {UpdateCompanyDto} from "./dto/update-company.dto";
import {UpdateOwnCompanyDto} from "./dto/update-own-company.dto";
import {QueryCompaniesDto} from "./dto/query-companies.dto";
import {missingLegalDetails} from "./legal-details";

/**
 * Defaults for the pilot market. Applied here rather than in the DTO so a
 * tenant created with the fields omitted still gets a real currency — a null
 * one renders as a dollar sign in the UI no matter where the company is.
 */
const DEFAULTS = {
    currency: "KGS",
    locale: "ru-RU",
    timezone: "Asia/Bishkek",
} as const;

const COMPANY_SELECT = {
    id: true,
    name: true,
    phone: true,
    address: true,
    currency: true,
    locale: true,
    timezone: true,
    reservationDefaultDays: true,
    reservationMaxDays: true,
    reservationMaxExtensions: true,
    legalName: true,
    taxId: true,
    signatoryName: true,
    signatoryTitle: true,
    bankName: true,
    bankAccount: true,
    bankBic: true,
    suspendedAt: true,
    deletedAt: true,
    createdAt: true,
    updatedAt: true,
} satisfies Prisma.CompanySelect;

@Injectable()
export class CompaniesService {
    constructor(
        private readonly prisma: PrismaService,
        private readonly auditLog: AuditLogService,
        private readonly impersonation: ImpersonationService,
        private readonly settingOptions: SettingOptionsService,
        private readonly rbacService: RbacService,
        private readonly moduleRef: ModuleRef,
    ) {}

    /**
     * Rejects a currency/locale/timezone that isn't an active SettingOption —
     * the same list the web pickers are built from — so a company can never
     * end up with a value nobody could have actually selected.
     */
    private async assertValidSettings(dto: {
        currency?: string;
        locale?: string;
        timezone?: string;
    }): Promise<void> {
        if (dto.currency) {
            await this.settingOptions.assertActiveOption("CURRENCY", dto.currency.trim());
        }

        if (dto.locale) {
            await this.settingOptions.assertActiveOption("LOCALE", dto.locale.trim());
        }

        if (dto.timezone) {
            await this.settingOptions.assertActiveOption("TIMEZONE", dto.timezone.trim());
        }
    }

    /** Platform-wide counts and active impersonations, for the SUPER_ADMIN landing page. */
    async getDashboardStats() {
        const [totalCompanies, suspendedCompanies, totalUsers, activeImpersonations] = await Promise.all([
            this.prisma.company.count({where: {deletedAt: null}}),
            this.prisma.company.count({where: {deletedAt: null, suspendedAt: {not: null}}}),
            // SUPER_ADMIN accounts have no companyId and aren't tenant users.
            this.prisma.user.count({where: {deletedAt: null, companyId: {not: null}}}),
            this.impersonation.findActive(),
        ]);

        return {
            companies: {
                total: totalCompanies,
                active: totalCompanies - suspendedCompanies,
                suspended: suspendedCompanies,
            },
            totalUsers,
            activeImpersonations,
        };
    }

    async findAll(query: QueryCompaniesDto) {
        const page = query.page ?? 1;
        const limit = query.limit ?? 20;

        // Deleted tenants appear only when asked for (SA-3: to restore one).
        // Suspended ones always do — they are the rows an operator most needs
        // to see.
        const where: Prisma.CompanyWhereInput =
            query.status === "deleted" ? {deletedAt: {not: null}} : {deletedAt: null};

        if (query.search) {
            where.name = {contains: query.search, mode: "insensitive"};
        }

        if (query.status === "suspended") {
            where.suspendedAt = {not: null};
        } else if (query.status === "active") {
            where.suspendedAt = null;
        }

        const [items, total] = await Promise.all([
            this.prisma.company.findMany({
                where,
                skip: (page - 1) * limit,
                take: limit,
                orderBy: {name: "asc"},
                select: {
                    ...COMPANY_SELECT,
                    _count: {
                        select: {
                            users: {where: {deletedAt: null}},
                            projects: {where: {deletedAt: null}},
                        },
                    },
                },
            }),
            this.prisma.company.count({where}),
        ]);

        return {
            items,
            meta: {page, limit, total, pages: Math.ceil(total / limit)},
        };
    }

    async findOne(id: string) {
        const company = await this.prisma.company.findFirst({
            where: {id, deletedAt: null},
            select: {
                ...COMPANY_SELECT,
                phone: true,
                address: true,
                users: {
                    where: {deletedAt: null},
                    select: {
                        id: true,
                        fullName: true,
                        email: true,
                        phone: true,
                        roleId: true,
                        role: {select: {id: true, name: true}},
                        // SA-7: who can take over someone's work (same branch).
                        branch: {select: {id: true, name: true}},
                        isActive: true,
                        createdAt: true,
                    },
                    orderBy: [{role: {name: "asc"}}, {fullName: "asc"}],
                },
            },
        });

        if (!company) {
            throw new NotFoundException("Company not found");
        }

        // Counted separately rather than through _count because units belong to
        // a company only through their project, and deals are wanted split by
        // "currently in play" versus total.
        const [projects, units, clients, leads, deals, activeDeals] = await Promise.all([
            this.prisma.project.count({where: {companyId: id, deletedAt: null}}),
            this.prisma.unit.count({where: {project: {companyId: id}, deletedAt: null}}),
            this.prisma.client.count({where: {companyId: id, deletedAt: null}}),
            this.prisma.lead.count({where: {companyId: id, deletedAt: null}}),
            this.prisma.deal.count({where: {companyId: id, deletedAt: null}}),
            this.prisma.deal.count({
                where: {companyId: id, deletedAt: null, status: {in: ACTIVE_DEAL_STATUSES}},
            }),
        ]);

        const {users, ...rest} = company;

        return {
            ...rest,
            users,
            stats: {
                users: users.length,
                activeUsers: users.filter((user) => user.isActive).length,
                projects,
                units,
                clients,
                leads,
                deals,
                activeDeals,
            },
        };
    }

    /**
     * Creates the tenant and its first administrator together, in one
     * transaction. A company with no administrator cannot be logged into and
     * cannot create one, so splitting these into two calls only creates a state
     * where the second can fail and leave an unusable tenant behind.
     *
     * The generated password is returned exactly once, in this response. It is
     * never stored in plaintext and cannot be read back afterwards.
     */
    async create(actor: AuthUser, dto: CreateCompanyDto) {
        const adminEmail = dto.adminEmail.trim().toLowerCase();

        const existingUser = await this.prisma.user.findUnique({where: {email: adminEmail}});

        if (existingUser) {
            // SA-3: a deleted company's users keep their emails, which is
            // what makes restoring it possible; say so rather than leave the
            // email mysteriously "taken".
            const deletedCompany = existingUser.companyId
                ? await this.prisma.company.findFirst({
                    where: {id: existingUser.companyId, deletedAt: {not: null}},
                    select: {name: true},
                })
                : null;
            if (deletedCompany) {
                throw new ConflictException({
                    statusCode: 409,
                    error: "Conflict",
                    code: "EMAIL_IN_DELETED_COMPANY",
                    companyName: deletedCompany.name,
                    message: `This email belongs to a user of the deleted company "${deletedCompany.name}". Restore that company, or use another email.`,
                });
            }
            throw new ConflictException("A user with this email already exists");
        }

        const existingCompany = await this.prisma.company.findFirst({
            where: {name: dto.name, deletedAt: null},
        });

        if (existingCompany) {
            throw new ConflictException("A company with this name already exists");
        }

        await this.assertValidSettings(dto);

        const password = dto.adminPassword?.trim() || generateStrongPassword();
        const passwordHash = await bcrypt.hash(password, 10);
        const companyAdminRoleId = await this.rbacService.findDefaultCompanyAdminRoleId();

        const company = await this.prisma.$transaction(async (db) => {
            const created = await db.company.create({
                data: {
                    name: dto.name,
                    phone: dto.phone,
                    address: dto.address,
                    currency: dto.currency?.trim() || DEFAULTS.currency,
                    locale: dto.locale?.trim() || DEFAULTS.locale,
                    timezone: dto.timezone?.trim() || DEFAULTS.timezone,
                },
                select: COMPANY_SELECT,
            });

            // SA-8: a first branch, so the admin can add their sales team
            // straight away instead of meeting "This role requires a branch".
            // Named after the company; they can rename it.
            await db.branch.create({data: {companyId: created.id, name: dto.name}});

            await db.user.create({
                data: {
                    fullName: dto.adminFullName,
                    email: adminEmail,
                    passwordHash,
                    // SA-6: whoever created the company knows this password.
                    mustChangePassword: true,
                    roleId: companyAdminRoleId,
                    companyId: created.id,
                },
            });

            // On the trial plan, if there is one; read-only once it ends.
            const trial = await startTrial(db, created.id);

            return {...created, trial};
        });

        await this.auditLog.record({
            actorId: actor.id,
            actorEmail: actor.email,
            action: AuditAction.TENANT_CREATED,
            targetType: "Company",
            targetId: company.id,
            companyId: company.id,
            metadata: {
                name: company.name,
                adminEmail,
                trial: company.trial ? {plan: company.trial.plan, endsAt: company.trial.endsAt.toISOString()} : null,
            },
        });

        return {
            company,
            admin: {
                email: adminEmail,
                // Returned once so it can be handed over; absent on every later read.
                generatedPassword: dto.adminPassword ? undefined : password,
            },
        };
    }

    /**
     * The COMPANY_ADMIN self-service counterpart to findOne()/update() below —
     * scoped to the actor's own companyId, which comes from the JWT-derived
     * AuthUser and never from a client-supplied id. That's what keeps a
     * COMPANY_ADMIN from ever reading or editing a tenant other than their own
     * through this path.
     */
    async findOwn(actor: AuthUser) {
        if (!actor.companyId) {
            throw new ForbiddenException("User does not belong to a company");
        }

        const company = await this.prisma.company.findFirst({
            where: {id: actor.companyId, deletedAt: null},
            select: COMPANY_SELECT,
        });

        if (!company) {
            throw new NotFoundException("Company not found");
        }

        return company;
    }

    /**
     * SA-8: what a new company still has to set up, for the "Getting
     * started" card on its admin's dashboard. Each step is done once the
     * company has it; the card goes away when all are.
     */
    async setupProgress(actor: AuthUser) {
        const company = await this.findOwn(actor);
        const companyId = company.id;

        const [branches, projects, activeUsers] = await Promise.all([
            this.prisma.branch.count({where: {companyId, deactivatedAt: null}}),
            this.prisma.project.count({where: {companyId, deletedAt: null}}),
            this.prisma.user.count({where: {companyId, isActive: true}}),
        ]);

        return {
            branch: branches > 0,
            legalDetails: missingLegalDetails(company).length === 0,
            project: projects > 0,
            // Someone besides the admin who set the company up.
            team: activeUsers > 1,
        };
    }

    /**
     * Same scoping as findOwn(), plus the narrower UpdateOwnCompanyDto so a
     * COMPANY_ADMIN can fix their own name, currency, locale, timezone,
     * reservation policy and the legal details their contracts print (CA-4)
     * without a support ticket to the platform operator.
     */
    async updateOwn(actor: AuthUser, dto: UpdateOwnCompanyDto) {
        if (!actor.companyId) {
            throw new ForbiddenException("User does not belong to a company");
        }

        await this.assertValidReservationPolicy(actor.companyId, dto);

        // A cleared field is stored as null, so contracts fall back (legal
        // name to the display name) instead of printing an empty string.
        for (const field of ["legalName", "taxId", "signatoryName", "signatoryTitle", "address", "phone", "bankName", "bankAccount", "bankBic"] as const) {
            if (typeof dto[field] === "string") dto[field] = dto[field].trim() || null;
        }

        const updated = await this.update(actor.companyId, dto);

        // Company-scoped rather than platform-wide the way TENANT_* actions
        // are: this is a tenant admin editing their own tenant, not a
        // platform operator acting on one — but still worth surfacing to the
        // super admin's audit view for support/oversight (e.g. "why did this
        // tenant's currency change").
        await this.auditLog.record({
            actorId: actor.id,
            actorEmail: actor.email,
            action: AuditAction.COMPANY_SETTINGS_UPDATED,
            targetType: "Company",
            targetId: actor.companyId,
            companyId: actor.companyId,
            metadata: {changes: {...dto}},
        });

        return updated;
    }

    /**
     * The default reservation term can't exceed the maximum one — otherwise a
     * booking made without a date would get an expiry no manager could have
     * picked. Either side may be omitted from the update, so the stored value
     * stands in for it.
     */
    private async assertValidReservationPolicy(
        id: string,
        dto: {reservationDefaultDays?: number; reservationMaxDays?: number},
    ): Promise<void> {
        if (dto.reservationDefaultDays === undefined && dto.reservationMaxDays === undefined) {
            return;
        }

        const current = await this.prisma.company.findUniqueOrThrow({
            where: {id},
            select: {reservationDefaultDays: true, reservationMaxDays: true},
        });
        const defaultDays = dto.reservationDefaultDays ?? current.reservationDefaultDays;
        const maxDays = dto.reservationMaxDays ?? current.reservationMaxDays;

        if (defaultDays > maxDays) {
            throw new BadRequestException(
                `Default reservation term (${defaultDays} days) can't exceed the maximum (${maxDays} days)`,
            );
        }
    }

    /**
     * Every Payment/Deal amount is a plain Decimal with no currency column of
     * its own — currency lives once, on Company. Changing it after deals
     * exist doesn't convert anything already recorded, so a KGS deal would
     * silently start reading as USD. Until the model supports a currency per
     * deal, changing it once real deals exist is a data-corrupting operation,
     * not a settings tweak — so it's refused rather than silently allowed.
     */
    private async assertCurrencyIsUnlocked(id: string, dto: {currency?: string}): Promise<void> {
        if (!dto.currency) {
            return;
        }

        const current = await this.prisma.company.findUniqueOrThrow({
            where: {id},
            select: {currency: true},
        });

        if (current.currency && dto.currency.trim() === current.currency) {
            return;
        }

        const dealCount = await this.prisma.deal.count({where: {companyId: id}});

        if (dealCount > 0) {
            throw new BadRequestException(
                "Currency cannot be changed once deals exist — amounts already recorded would be " +
                "silently reinterpreted in the new currency. Contact support if this tenant genuinely " +
                "needs to switch currencies.",
            );
        }
    }

    async update(id: string, dto: UpdateCompanyDto) {
        await this.findOne(id);
        await this.assertValidSettings(dto);
        await this.assertCurrencyIsUnlocked(id, dto);

        if (dto.name) {
            const clash = await this.prisma.company.findFirst({
                where: {name: dto.name, deletedAt: null, id: {not: id}},
            });

            if (clash) {
                throw new ConflictException("A company with this name already exists");
            }
        }

        return this.prisma.company.update({
            where: {id},
            data: dto,
            select: COMPANY_SELECT,
        });
    }

    /**
     * Suspends a tenant. Reversible.
     *
     * Only this one field changes. Nothing touches the tenant's user accounts,
     * because SessionValidationService and login both refuse a user whose
     * company is suspended — so every session stops on its next request, and
     * resuming does not have to reconstruct which accounts were already
     * inactive before the suspension.
     */
    async suspend(actor: AuthUser, id: string, reason?: string) {
        const company = await this.findOne(id);

        if (company.suspendedAt) {
            throw new ConflictException("This company is already suspended");
        }

        const updated = await this.prisma.company.update({
            where: {id},
            data: {suspendedAt: new Date()},
            select: COMPANY_SELECT,
        });

        await this.auditLog.record({
            actorId: actor.id,
            actorEmail: actor.email,
            action: AuditAction.TENANT_SUSPENDED,
            targetType: "Company",
            targetId: id,
            companyId: id,
            ...(reason?.trim() ? {metadata: {reason: reason.trim()}} : {}),
        });

        return updated;
    }

    async resume(actor: AuthUser, id: string) {
        const company = await this.findOne(id);

        if (!company.suspendedAt) {
            throw new ConflictException("This company is not suspended");
        }

        const updated = await this.prisma.company.update({
            where: {id},
            data: {suspendedAt: null},
            select: COMPANY_SELECT,
        });

        await this.auditLog.record({
            actorId: actor.id,
            actorEmail: actor.email,
            action: AuditAction.TENANT_RESUMED,
            targetType: "Company",
            targetId: id,
            companyId: id,
        });

        return updated;
    }

    /**
     * Deletes a tenant. Soft, but treated as permanent: the row stops appearing
     * anywhere and its users can no longer log in, by the same company check
     * that enforces suspension.
     *
     * Deliberately does not cascade to the tenant's data. A developer's deals
     * and payment history are the records they would need if they ever came
     * back or disputed something, and destroying them on one click is not a
     * decision this endpoint should be able to make.
     */
    /**
     * SA-3: only a suspended company can be deleted, so a live tenant can't
     * disappear in one click: suspending first signs everyone out and gives
     * a moment to notice the wrong row. Deletion hides the company and
     * keeps all its data, so restore() can bring it back.
     */
    async remove(actor: AuthUser, id: string) {
        const company = await this.findOne(id);

        if (!company.suspendedAt) {
            throw new ConflictException("Suspend the company before deleting it.");
        }

        await this.prisma.company.update({
            where: {id},
            data: {deletedAt: new Date()},
        });

        await this.auditLog.record({
            actorId: actor.id,
            actorEmail: actor.email,
            action: AuditAction.TENANT_DELETED,
            targetType: "Company",
            targetId: id,
            companyId: id,
            // What was hidden, for whoever reads the log later.
            metadata: {name: company.name, ...company.stats},
        });

        return {success: true};
    }

    /**
     * SA-3: brings a deleted company back, still suspended, so its users can
     * sign in only once someone resumes it on purpose.
     */
    async restore(actor: AuthUser, id: string) {
        const company = await this.prisma.company.findFirst({
            where: {id, deletedAt: {not: null}},
            select: {id: true, name: true},
        });

        if (!company) {
            throw new NotFoundException("Deleted company not found");
        }

        const nameTaken = await this.prisma.company.findFirst({
            where: {name: company.name, deletedAt: null},
            select: {id: true},
        });

        if (nameTaken) {
            throw new ConflictException(
                `Another company is now called "${company.name}". Rename it before restoring this one.`,
            );
        }

        const restored = await this.prisma.company.update({
            where: {id},
            data: {deletedAt: null, suspendedAt: new Date()},
            select: COMPANY_SELECT,
        });

        await this.auditLog.record({
            actorId: actor.id,
            actorEmail: actor.email,
            action: AuditAction.TENANT_RESTORED,
            targetType: "Company",
            targetId: id,
            companyId: id,
            metadata: {name: company.name},
        });

        return restored;
    }

    /**
     * Loads a tenant's user, scoped to that tenant. Used by the three
     * intervention actions below — deliberately requires companyId to match
     * the URL's tenant, which is also what keeps a SUPER_ADMIN target (whose
     * companyId is always null) unreachable through this path.
     */
    private async getTenantUserOrThrow(companyId: string, userId: string) {
        const target = await this.prisma.user.findFirst({
            where: {id: userId, companyId, deletedAt: null},
            include: {role: {select: {name: true, isBranchScoped: true}}},
        });

        if (!target) {
            throw new NotFoundException("User not found");
        }

        return target;
    }

    /**
     * SA-7: what deactivating a company's user would leave behind: their
     * open leads, active deals and open tasks, and whether they are the last
     * active person in the company who can manage users.
     */
    async deactivationPreview(actor: AuthUser, companyId: string, userId: string) {
        const target = await this.getTenantUserOrThrow(companyId, userId);
        const work = await this.handover().preview(this.asCompanyActor(actor, companyId), userId);

        return {
            user: {id: target.id, fullName: target.fullName, branchId: target.branchId},
            leads: work.leads,
            deals: work.deals,
            tasks: work.tasks,
            isLastAdmin: await this.isLastActiveAdmin(companyId, target),
        };
    }

    /**
     * Deactivates a tenant's user. For when the tenant's own COMPANY_ADMIN is
     * unreachable, or is the person locked out. Bumps sessionsValidFrom so any
     * session the user already holds stops on its next request.
     *
     * SA-7: like a company admin deactivating someone (CA-8), the person's
     * open work can be handed to `reassignToId` first; and deactivating the
     * last active user who can manage users needs `confirmLastAdmin`, since
     * nobody inside the company could manage it afterwards.
     */
    async deactivateUser(actor: AuthUser, companyId: string, userId: string, dto: DeactivateCompanyUserDto = {}) {
        const target = await this.getTenantUserOrThrow(companyId, userId);

        if (!target.isActive) {
            throw new ConflictException("This user is already deactivated");
        }

        if (!dto.confirmLastAdmin && (await this.isLastActiveAdmin(companyId, target))) {
            throw new ConflictException({
                statusCode: 409,
                error: "Conflict",
                code: "LAST_ACTIVE_ADMIN",
                message: "This is the company's last active user who can manage users. Confirm to deactivate them anyway.",
            });
        }

        let handedOver: {leads: number; deals: number; tasks: number} | undefined;
        if (dto.reassignToId) {
            if (dto.reassignToId === userId) {
                throw new BadRequestException("Choose someone else to take the work over.");
            }
            const replacement = await this.getTenantUserOrThrow(companyId, dto.reassignToId);
            if (!replacement.isActive) {
                throw new BadRequestException("The person taking over must be active.");
            }
            handedOver = await this.handover().handOver(this.asCompanyActor(actor, companyId), userId, dto.reassignToId);
        }

        await this.prisma.user.update({
            where: {id: userId},
            data: {isActive: false, sessionsValidFrom: new Date()},
        });

        await this.auditLog.record({
            actorId: actor.id,
            actorEmail: actor.email,
            action: AuditAction.TENANT_USER_DEACTIVATED,
            targetType: "User",
            targetId: userId,
            companyId,
            metadata: {
                email: target.email,
                ...(dto.reassignToId ? {reassignToId: dto.reassignToId, handedOver} : {}),
                ...(dto.confirmLastAdmin ? {lastAdmin: true} : {}),
            },
        });

        return {success: true, handedOver};
    }

    /** Whether `target` is the only active user left who can manage users. */
    private async isLastActiveAdmin(companyId: string, target: {id: string; roleId: string; isActive: boolean}) {
        const adminRoleIds = await this.rbacService.findRoleIdsWithPermission(companyId, "users.edit");
        if (!target.isActive || !adminRoleIds.includes(target.roleId)) return false;
        const others = await this.prisma.user.count({
            where: {companyId, id: {not: target.id}, isActive: true, deletedAt: null, roleId: {in: adminRoleIds}},
        });
        return others === 0;
    }

    /**
     * The SH-5 handover runs as someone in the company; the platform admin
     * acts in it as a company-wide member of that company, still under their
     * own id, so the records show it was them.
     */
    private asCompanyActor(actor: AuthUser, companyId: string): AuthUser {
        return {...actor, companyId, isBranchScoped: false, branchId: null};
    }

    /** Looked up at call time, as UsersService does: TeamModule depends on far more than this module should. */
    private handover() {
        return this.moduleRef.get(HandoverService, {strict: false});
    }

    // Reverses deactivateUser, kept as a separate endpoint for the same reason
    // suspend/resume are: a mistyped payload cannot turn one into the other.
    async reactivateUser(actor: AuthUser, companyId: string, userId: string) {
        const target = await this.getTenantUserOrThrow(companyId, userId);

        if (target.isActive) {
            throw new ConflictException("This user is not deactivated");
        }

        await this.prisma.user.update({
            where: {id: userId},
            data: {isActive: true},
        });

        await this.auditLog.record({
            actorId: actor.id,
            actorEmail: actor.email,
            action: AuditAction.TENANT_USER_REACTIVATED,
            targetType: "User",
            targetId: userId,
            companyId,
            metadata: {email: target.email},
        });

        return {success: true};
    }

    /**
     * Resets a tenant user's password to a freshly generated one, returned
     * exactly once — the same shape and never-stored-in-plaintext guarantee as
     * the admin password generated on tenant creation. Never reads the old
     * password; bumps sessionsValidFrom so a leaked old password stops working
     * immediately.
     */
    async resetUserPassword(actor: AuthUser, companyId: string, userId: string) {
        const target = await this.getTenantUserOrThrow(companyId, userId);

        const password = generateStrongPassword();
        const passwordHash = await bcrypt.hash(password, 10);

        await this.prisma.user.update({
            where: {id: userId},
            // SA-6: the platform admin knows it now; the user must replace it.
            data: {passwordHash, sessionsValidFrom: new Date(), mustChangePassword: true},
        });

        await this.auditLog.record({
            actorId: actor.id,
            actorEmail: actor.email,
            action: AuditAction.TENANT_USER_PASSWORD_RESET,
            targetType: "User",
            targetId: userId,
            companyId,
            metadata: {email: target.email},
        });

        return {email: target.email, generatedPassword: password};
    }

    /**
     * Starts a time-limited impersonation session for support: the SUPER_ADMIN
     * gets a token scoped to exactly this user's own permissions, never
     * elevated beyond what they have. Impersonating a SUPER_ADMIN account is
     * never permitted, even by another SUPER_ADMIN — enforced explicitly here
     * even though a SUPER_ADMIN target (companyId: null) could never match the
     * tenant-scoped lookup below in the first place.
     */
    async impersonateUser(actor: AuthUser, companyId: string, userId: string) {
        const company = await this.prisma.company.findFirst({
            where: {id: companyId, deletedAt: null},
            select: {id: true, name: true, currency: true, locale: true, timezone: true, suspendedAt: true},
        });

        if (!company) {
            throw new NotFoundException("Company not found");
        }

        if (company.suspendedAt) {
            throw new ConflictException("This company is suspended");
        }

        const target = await this.getTenantUserOrThrow(companyId, userId);

        if (target.isSuperAdmin) {
            throw new ForbiddenException("SUPER_ADMIN accounts cannot be impersonated");
        }

        if (!target.isActive) {
            throw new ConflictException("This user is deactivated");
        }

        return this.impersonation.start(
            actor,
            {
                id: target.id,
                email: target.email,
                fullName: target.fullName,
                roleId: target.roleId,
                roleName: target.role.name,
                isSuperAdmin: target.isSuperAdmin,
                isBranchScoped: target.role.isBranchScoped,
                companyId,
                branchId: target.branchId,
                phone: target.phone,
            },
            {
                id: company.id,
                name: company.name,
                currency: company.currency,
                locale: company.locale,
                timezone: company.timezone,
            },
        );
    }
}
