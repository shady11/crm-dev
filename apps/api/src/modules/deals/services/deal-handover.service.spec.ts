import { PaymentScheduleStatus, Prisma } from '@/generated/prisma/client';
import { shrinkSchedule } from './deal-handover.service';

const D = (n: number) => new Prisma.Decimal(n);
const row = (order: number, amount: number, paid = 0) => ({
  id: `s${order}`,
  order,
  amount: D(amount),
  paidAmount: D(paid),
  status:
    paid >= amount
      ? PaymentScheduleStatus.PAID
      : paid > 0
        ? PaymentScheduleStatus.PARTIAL
        : PaymentScheduleStatus.PENDING,
});

describe('shrinkSchedule', () => {
  it('takes money off the last unpaid installments first, dropping ones left empty', () => {
    const changes = shrinkSchedule(
      [row(1, 100, 100), row(2, 100, 40), row(3, 100), row(4, 100)],
      D(170),
    );
    expect(
      changes.map((c) => [c.id, c.amount.toNumber(), c.status, c.remove]),
    ).toEqual([
      ['s4', 0, 'PAID', true],
      ['s3', 30, 'PENDING', false],
    ]);
  });

  it('settles a part-paid installment at what was paid on it', () => {
    const changes = shrinkSchedule([row(1, 100, 100), row(2, 100, 40)], D(80));
    expect(
      changes.map((c) => [c.id, c.amount.toNumber(), c.status, c.remove]),
    ).toEqual([['s2', 40, 'PAID', false]]);
  });
});
