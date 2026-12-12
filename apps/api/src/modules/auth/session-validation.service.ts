import {Injectable, UnauthorizedException} from '@nestjs/common';
import { isTrialOver, readOnlyPermissions, trialEndsAt } from '@/modules/plans/trial';
import {ConfigService} from '@nestjs/config';
import {PrismaService} from '@/database/prisma.service';
import {AuthUser} from '@/common/types/auth-user.type';
import {missingLegalDetails} from "@/modules/companies/legal-details";
import {RbacService} from '@/modules/rbac/rbac.service';

const DEFAULT_SUPER_ADMIN_SESSION_MAX_AGE_MINUTES = 60;

/**
 * How long a sign-in lasts in total, however often its token is refreshed
 * (POST /auth/refresh). The token itself is short-lived (JWT_EXPIRES_IN,
 * 12h by default); this is the ceiling on refreshing it.
 */
export const DEFAULT_MAX_SESSION_DAYS = 30;

// The JWT itself never carries company settings (currency/locale/timezone) -
// validate() below always re-queries them fresh, so a change to a company's
// settings takes effect on the very next request instead of waiting for
// every outstanding token to expire. Same reasoning for impersonation: the
// signed claim carries only the session id and the acting SUPER_ADMIN's id -
// their current email/name is always re-read from the database below, never
// trusted from an old token.
// `permissions` is also never signed into the token, for the same reason:
// validate() below always recomputes it from the user's current Role, so
// granting/revoking a permission takes effect on the very next request
// instead of waiting for every outstanding token to expire.
export interface JwtPayload extends Omit<AuthUser, 'company' | 'branch' | 'impersonation' | 'permissions'> {
    impersonation?: {
        sessionId: string;
        superAdminId: string;
    };
    /**
     * When the person actually signed in (seconds since epoch). Refreshing
     * a token keeps it, so a refreshed token can't outlive the session it
     * came from. Older tokens don't carry it; their iat stands in.
     */
    authTime?: number;
    iat: number;
    exp: number;
}

@Injectable()
export class SessionValidationService {
    constructor(
        private readonly prisma: PrismaService,
        private readonly configService: ConfigService,
        private readonly rbacService: RbacService,
    ) {}

    async validate(payload: JwtPayload): Promise<AuthUser> {
        const user = await this.prisma.user.findUnique({
            where: { id: payload.id },
            select: {
                id: true,
                email: true,
                fullName: true,
                phone: true,
                isSuperAdmin: true,
                roleId: true,
                role: { select: { name: true, isBranchScoped: true, discountLimit: true } },
                companyId: true,
                branchId: true,
                isActive: true,
                sessionsValidFrom: true,
                mustChangePassword: true,
                company: {
                    select: {
                        id: true,
                        name: true,
                        currency: true,
                        locale: true,
                        timezone: true,
                        legalName: true,
                        taxId: true,
                        address: true,
                        signatoryName: true,
                        suspendedAt: true,
                        deletedAt: true,
                        subscription: { select: { status: true, currentPeriodEnd: true } },
                    },
                },
                branch: {
                    select: {
                        id: true,
                        name: true,
                        city: true,
                    },
                },
            },
        });

        if (!user || !user.isActive) {
            throw new UnauthorizedException('Session is no longer valid.');
        }

        // A suspended or deleted tenant must stop working immediately, for every
        // one of its users. Checking it here — rather than deactivating each
        // user account when a company is suspended — means suspension is one
        // reversible field, and resuming does not have to guess which accounts
        // were already inactive beforehand.
        //
        // SUPER_ADMIN has no company, so `company` is null and this never
        // applies to them.
        if (user.company && (user.company.suspendedAt || user.company.deletedAt)) {
            throw new UnauthorizedException({
                statusCode: 401,
                error: 'Unauthorized',
                // SA-12: the web app says this in the user's language.
                code: 'COMPANY_INACTIVE',
                message: "Your company's access to the CRM is suspended. Contact the CRM provider's support to restore it.",
            });
        }

        const CLOCK_SKEW_TOLERANCE_MS = 2000;
        const tokenIssuedAtMs = payload.iat * 1000;

        if (tokenIssuedAtMs < user.sessionsValidFrom.getTime() - CLOCK_SKEW_TOLERANCE_MS) {
            throw new UnauthorizedException('Session has been revoked. Please log in again.');
        }

        // Session age counts from the sign-in, not from the last refresh.
        const authTime = payload.authTime ?? payload.iat;
        const sessionAgeMs = Date.now() - authTime * 1000;
        const maxSessionDays =
            Number(this.configService.get<string>('MAX_SESSION_DAYS')) || DEFAULT_MAX_SESSION_DAYS;

        if (sessionAgeMs > maxSessionDays * 24 * 60 * 60 * 1000) {
            throw new UnauthorizedException('Session has expired. Please log in again.');
        }

        // SUPER_ADMIN accounts are held to a shorter effective session lifetime
        // than everyone else: compromise of one account compromises
        // every tenant. Enforced here, on top of sessionsValidFrom, rather than
        // by forking JwtModule's expiresIn — no schema change, and it composes
        // with the revocation check above instead of replacing it.
        if (user.isSuperAdmin) {
            const maxAgeMinutes =
                Number(this.configService.get<string>('SUPER_ADMIN_SESSION_MAX_AGE_MINUTES')) ||
                DEFAULT_SUPER_ADMIN_SESSION_MAX_AGE_MINUTES;
            const maxAgeMs = maxAgeMinutes * 60 * 1000;

            if (sessionAgeMs > maxAgeMs) {
                throw new UnauthorizedException('Session has expired. Please log in again.');
            }
        }

        // A token signed for an impersonation only remains valid while its
        // ImpersonationSession is neither ended nor expired - independent of
        // the JWT's own exp, which is set to the same window at signing time
        // but is not the source of truth (the session can be ended early via
        // /auth/end-impersonation).
        let impersonation: AuthUser['impersonation'] = null;

        if (payload.impersonation) {
            const session = await this.prisma.impersonationSession.findUnique({
                where: {id: payload.impersonation.sessionId},
                select: {
                    id: true,
                    superAdminId: true,
                    targetUserId: true,
                    expiresAt: true,
                    endedAt: true,
                    superAdmin: {select: {email: true, fullName: true}},
                },
            });

            if (
                !session ||
                session.targetUserId !== user.id ||
                session.endedAt ||
                session.expiresAt.getTime() < Date.now()
            ) {
                // SA-5: the code tells the web app to switch back to the
                // platform admin's own session instead of signing them out.
                throw new UnauthorizedException({
                    statusCode: 401,
                    error: 'Unauthorized',
                    code: 'IMPERSONATION_ENDED',
                    message: 'Impersonation session has ended. Please log in again.',
                });
            }

            impersonation = {
                sessionId: session.id,
                superAdminId: session.superAdminId,
                superAdminEmail: session.superAdmin.email,
                superAdminName: session.superAdmin.fullName,
                expiresAt: session.expiresAt.toISOString(),
            };
        }

        // SUPER_ADMIN is exempt from permission checks entirely (see
        // PermissionsGuard) rather than needing a Role that lists every
        // permission, which would silently go stale as new permissions are
        // added. Every other user's permissions are their Role's permission
        // set, recomputed on every request so a grant/revoke takes effect
        // immediately.
        const rolePermissions = user.isSuperAdmin
            ? ['*']
            : await this.rbacService.getEffectivePermissions(user.id);

        // A company whose trial has ended keeps only the view permissions:
        // the API refuses every change, and the web app hides every add,
        // edit and delete button, from this one list.
        const readOnly = isTrialOver(user.company?.subscription);
        const permissions = readOnly ? readOnlyPermissions(rolePermissions) : rolePermissions;

        // E2E-24: the company's own discount limit for this role, if it set one.
        const companyLimit = user.companyId
            ? await this.prisma.companyRoleDiscountLimit.findUnique({
                  where: { companyId_roleId: { companyId: user.companyId, roleId: user.roleId } },
                  select: { discountLimit: true },
              })
            : null;

        return {
            id: user.id,
            email: user.email,
            name: user.fullName,
            phone: user.phone,
            roleId: user.roleId,
            roleName: user.role.name,
            isSuperAdmin: user.isSuperAdmin,
            mustChangePassword: user.mustChangePassword,
            isBranchScoped: user.role.isBranchScoped,
            discountLimit: companyLimit
                ? companyLimit.discountLimit.toNumber()
                : user.role.discountLimit === null ? null : user.role.discountLimit.toNumber(),
            permissions,
            companyId: user.companyId,
            company: user.company
                ? {
                      id: user.company.id,
                      name: user.company.name,
                      currency: user.company.currency,
                      locale: user.company.locale,
                      timezone: user.company.timezone,
                      missingLegalDetails: missingLegalDetails(user.company),
                      trialEndsAt: trialEndsAt(user.company.subscription),
                      readOnly,
                      // Asking for a plan is how a read-only company gets
                      // going again, so whoever could change the company's
                      // settings keeps it.
                      canRequestPlan: rolePermissions.includes('company_settings.edit'),
                  }
                : null,
            branchId: user.branchId,
            branch: user.branch
                ? {
                      id: user.branch.id,
                      name: user.branch.name,
                      city: user.branch.city,
                  }
                : null,
            impersonation,
            authTime,
        };
    }
}

