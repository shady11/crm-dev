/**
 * "This month" on the dashboard: both ends bounded, so a payment dated in a
 * later month (recorded before the API refused future dates) isn't counted
 * as collected now.
 */
export const DASHBOARD_PERIODS = ['month', 'quarter', 'year'] as const;
export type DashboardPeriod = (typeof DASHBOARD_PERIODS)[number];

export function parseDashboardPeriod(value?: string): DashboardPeriod {
  return DASHBOARD_PERIODS.includes(value as DashboardPeriod)
    ? (value as DashboardPeriod)
    : 'month';
}

/**
 * A calendar period (this month / quarter / year) up to now, and the same
 * stretch of the previous one: 1–27 November against 1–27 October, so a
 * period that's barely begun isn't measured against a whole one.
 */
export function periodBounds(period: DashboardPeriod, now: Date = new Date()) {
  const months = period === 'month' ? 1 : period === 'quarter' ? 3 : 12;
  const firstMonth =
    period === 'month'
      ? now.getMonth()
      : period === 'quarter'
        ? Math.floor(now.getMonth() / 3) * 3
        : 0;
  const start = new Date(now.getFullYear(), firstMonth, 1);
  const end = new Date(now.getFullYear(), firstMonth + months, 1);
  const previousStart = new Date(now.getFullYear(), firstMonth - months, 1);
  const elapsed = now.getTime() - start.getTime();
  // Never past the previous period's own end (31 March vs a 28-day February).
  const previousEnd = new Date(
    Math.min(previousStart.getTime() + elapsed, start.getTime()),
  );
  return { start, end, now, previousStart, previousEnd };
}

/** The current calendar month, as [start, start of next month). */
export function currentMonthBounds(now: Date = new Date()) {
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const startOfNextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  return { startOfMonth, startOfNextMonth };
}
