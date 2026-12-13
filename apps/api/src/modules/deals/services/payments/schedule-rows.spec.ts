import { Prisma } from '@/generated/prisma/client';
import { buildScheduleRows } from './schedule-rows';

describe('buildScheduleRows', () => {
  it('splits to the cent, gives the rest to the last one and marks past dates overdue', () => {
    const rows = buildScheduleRows('d1', {
      remaining: new Prisma.Decimal(100),
      installments: 3,
      firstDate: new Date('2026-11-01T00:00:00.000Z'),
      intervalMonths: 2,
      today: new Date('2026-12-13T00:00:00.000Z'),
    });
    expect(
      rows.map((r) => [
        (r.amount as Prisma.Decimal).toNumber(),
        (r.dueDate as Date).toISOString().slice(0, 10),
        r.status,
        r.order,
      ]),
    ).toEqual([
      [33.33, '2026-11-01', 'OVERDUE', 1],
      [33.33, '2027-01-01', 'PENDING', 2],
      [33.34, '2027-03-01', 'PENDING', 3],
    ]);
  });
});
