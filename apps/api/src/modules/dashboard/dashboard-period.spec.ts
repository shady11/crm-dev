import { parseDashboardPeriod, periodBounds } from './dashboard-period';

describe('dashboard periods', () => {
  describe('periodBounds', () => {
    it('compares a month to date with the same days of the previous month', () => {
      const now = new Date(2026, 10, 27, 12);
      const b = periodBounds('month', now);
      expect(b.start).toEqual(new Date(2026, 10, 1));
      expect(b.end).toEqual(new Date(2026, 11, 1));
      expect(b.previousStart).toEqual(new Date(2026, 9, 1));
      expect(b.previousEnd).toEqual(new Date(2026, 9, 27, 12));
    });

    it('never runs the previous stretch past the start of this period', () => {
      const b = periodBounds('month', new Date(2026, 2, 31, 10));
      expect(b.previousStart).toEqual(new Date(2026, 1, 1));
      expect(b.previousEnd).toEqual(new Date(2026, 2, 1));
    });

    it('uses calendar quarters and years', () => {
      const now = new Date(2026, 10, 27);
      expect(periodBounds('quarter', now).start).toEqual(new Date(2026, 9, 1));
      expect(periodBounds('quarter', now).previousStart).toEqual(
        new Date(2026, 6, 1),
      );
      expect(periodBounds('year', now).start).toEqual(new Date(2026, 0, 1));
      expect(periodBounds('year', now).previousStart).toEqual(
        new Date(2025, 0, 1),
      );
    });

    it('falls back to month for an unknown period', () => {
      expect(parseDashboardPeriod('decade')).toBe('month');
      expect(parseDashboardPeriod(undefined)).toBe('month');
      expect(parseDashboardPeriod('year')).toBe('year');
    });
  });
});
