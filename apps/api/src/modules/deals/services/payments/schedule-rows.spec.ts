import { Prisma } from '@/generated/prisma/client';
import { buildCustomScheduleRows, buildScheduleRows } from './schedule-rows';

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

  it('keeps a plan from the 31st on the last day of shorter months', () => {
    const rows = buildScheduleRows('d1', {
      remaining: new Prisma.Decimal(300),
      installments: 3,
      firstDate: new Date('2027-01-31T00:00:00.000Z'),
      intervalMonths: 1,
      today: new Date('2026-12-13T00:00:00.000Z'),
    });
    expect(
      rows.map((r) => (r.dueDate as Date).toISOString().slice(0, 10)),
    ).toEqual(['2027-01-31', '2027-02-28', '2027-03-31']);
  });
});

describe('buildCustomScheduleRows', () => {
  it('orders the payments by date and marks past ones overdue', () => {
    const row = (day: string, amount: number) => ({
      dueDate: new Date(`${day}T00:00:00.000Z`),
      amount: new Prisma.Decimal(amount),
    });
    const rows = buildCustomScheduleRows(
      'd1',
      [row('2027-06-01', 500), row('2026-12-01', 100), row('2027-01-10', 250)],
      new Date('2026-12-13T00:00:00.000Z'),
    );
    expect(
      rows.map((r) => [
        r.order,
        (r.dueDate as Date).toISOString().slice(0, 10),
        (r.amount as Prisma.Decimal).toNumber(),
        r.status,
      ]),
    ).toEqual([
      [1, '2026-12-01', 100, 'OVERDUE'],
      [2, '2027-01-10', 250, 'PENDING'],
      [3, '2027-06-01', 500, 'PENDING'],
    ]);
  });
});
