import type { ReadOnlyReason } from '@/modules/plans/trial';

export type AuthCompanySummary = {
  id: string;
  name: string;
  currency: string | null;
  locale: string | null;
  timezone: string | null;
  // CA-4: required legal details still blank, which contracts would print
  // as the display name and an empty signature line. See legal-details.ts.
  missingLegalDetails?: string[];
  /** End of a running trial (ISO); null when not on one. */
  trialEndsAt?: string | null;
  /** The trial has ended, or the plan is unpaid or canceled: everything visible, nothing can be changed. */
  readOnly?: boolean;
  /** Why it is read-only; null when it isn't. */
  readOnlyReason?: ReadOnlyReason | null;
  /** May ask the operator for a plan (company_settings.edit, even while read-only). */
  canRequestPlan?: boolean;
};

export type AuthBranchSummary = {
  id: string;
  name: string;
  city: string | null;
};

export type AuthImpersonationSummary = {
  sessionId: string;
  superAdminId: string;
  superAdminEmail: string;
  superAdminName: string;
  /** When the session ends on its own (SA-5: the banner counts down to it). */
  expiresAt: string;
};

export type AuthUser = {
  id: string;
  email: string;
  name: string;
  // Optional rather than always-present: the JWT payload never carries it
  // (SessionValidationService re-reads it fresh on every request, same as
  // company settings below), so it only exists on the value returned from
  // validate() — never on the object signed into a token.
  phone?: string | null;
  // The dynamic Role this user is assigned (User.roleId — every user has
  // exactly one). Replaces the old fixed `role: UserRole` enum.
  roleId: string;
  roleName: string;
  // The platform-operator flag (User.isSuperAdmin), independent of the
  // Role/permission system entirely — see PermissionsGuard's
  // unconditional bypass. Not derived from roleName: a role literally
  // named "Super Admin" grants no special access on its own.
  //
  // Optional like `permissions` below, for the same reason: a missing
  // value reads as `false` everywhere it's checked (plain truthy checks,
  // never `=== true`), so the many service-layer test fixtures that don't
  // care about super-admin/branch-scoping nuance don't need updating.
  isSuperAdmin?: boolean;
  // From the assigned Role's isBranchScoped flag — replaces the old
  // hardcoded isBranchScopedRole(SALES_HEAD | SALES_MANAGER) check.
  isBranchScoped?: boolean;
  // From the assigned Role's own discountLimit — the user's own
  // discretionary discount ceiling, in percent. null means unlimited
  // (never needs approval for their own request); a set number is their
  // own band. See DealDomainService.requiresDiscountApproval/
  // canDecideDiscount. Optional like the other Role-derived flags above,
  // for the same test-fixture-compatibility reason — but unlike those
  // boolean flags, a *missing* value must never read as "unlimited", so
  // callers treat `undefined` as the most restrictive case (0), not as
  // `null`.
  discountLimit?: number | null;
  // Effective fine-grained permissions: this user's Role's permission
  // set. Recomputed fresh on every request by SessionValidationService
  // (never baked into the JWT), so granting or revoking a permission
  // takes effect on the very next request instead of waiting for the
  // token to expire. SUPER_ADMIN gets ["*"] — see PermissionsGuard,
  // which treats it as an unconditional pass.
  //
  // Optional rather than always-present so the many service-layer unit
  // tests that build a partial AuthUser fixture (to exercise business
  // logic keyed off role identity, not access control) don't all need
  // updating — PermissionsGuard is the only reader that matters at
  // runtime, and it treats a missing array as no permissions rather than
  // throwing.
  permissions?: string[];
  companyId: string | null;
  // Carried on every request (not baked into the JWT) so a currency/locale
  // change on the Company takes effect on the very next request instead of
  // waiting for the token to expire. null for SUPER_ADMIN, who has no company.
  company: AuthCompanySummary | null;
  // Required when isBranchScoped is true; null for company-wide roles and
  // SUPER_ADMIN.
  branchId: string | null;
  branch: AuthBranchSummary | null;
  // Present only while this request is running under an impersonated
  // session — set by SessionValidationService after checking the
  // ImpersonationSession row, never trusted from the JWT payload alone.
  impersonation?: AuthImpersonationSummary | null;
  // When this session's sign-in happened (seconds since epoch), carried
  // from the token so POST /auth/refresh can sign a new token without
  // extending the session. Never signed into a token from this field.
  authTime?: number;
  /** SA-6: must choose their own password before doing anything else. */
  mustChangePassword?: boolean;
};
