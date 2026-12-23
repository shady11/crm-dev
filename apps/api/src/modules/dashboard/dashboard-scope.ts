import { AuthUser } from '@/common/types/auth-user.type';
import { hasPermission } from '@/common/utils/permissions.util';

/**
 * Resolves the branchId to filter deal/task/payment queries by: a
 * branch-scoped role is always pinned to their own branch (BR-B1); a
 * company-wide role may optionally narrow to one branch via the query
 * param (BR-B3) — kept as a separate, later-checked branch so it can
 * never be mistaken for the sales-role restriction above it.
 */
export function resolveBranchId(
  user: AuthUser,
  branchId?: string,
): string | undefined {
  if (user.isBranchScoped) {
    return user.branchId ?? undefined;
  }

  return branchId;
}

/**
 * SM-A1: whether the shared/generic dashboard widgets (KPIs, revenue
 * trend, funnel, attention, recent activity) should show this viewer's
 * own pipeline instead of the whole branch's. dashboard.my_performance
 * is only in SALES_MANAGER's default bundle — the individual-
 * contributor role, as opposed to SALES_HEAD (branch-wide view +
 * team_snapshot) or a company-wide role. Keyed off the permission, not
 * roleName, same as every other role-shaped decision in the dashboard —
 * see DEFAULT_ROLES' doc comment on why nothing compares against role
 * names at runtime.
 */
export function isSelfScoped(user: AuthUser): boolean {
  return hasPermission(user, 'dashboard.my_performance');
}

/**
 * Whether the attention list shows everyone's due tasks: only for whoever
 * runs a sales team, a branch's or the whole company's. Anyone else (Finance)
 * gets their own, not a list of calls the managers have to make.
 */
export function seesTeamTasks(user: AuthUser): boolean {
  return (
    hasPermission(user, 'dashboard.team_snapshot') ||
    hasPermission(user, 'dashboard.branch_comparison')
  );
}
