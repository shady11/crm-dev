import { BadRequestException } from '@nestjs/common';
import {
  PaymentSchedule,
  PaymentScheduleStatus,
  Prisma,
} from '@/generated/prisma/client';
import { PaymentScheduleChangedException } from '../../exceptions';
import { planScheduleEdit } from './schedule-edit';

const date = (day: string) => new Date(`${day}T00:00:00.000Z`);
const today = date('2027-03-10');

const saved = (
  id: string,
  day: string,
  amount: number,
  paidAmount: number,
  status: PaymentScheduleStatus,
) =>
  ({
    id,
    dueDate: date(day),
    amount: new Prisma.Decimal(amount),
    paidAmount: new Prisma.Decimal(paidAmount),
    status,
  }) as PaymentSchedule;

const row = (id: string | undefined, day: string, amount: number) => ({
  id,
  dueDate: date(day),
  amount: new Prisma.Decimal(amount),
});

const current = [
  saved('a', '2027-01-01', 100, 100, 'PAID'),
  saved('b', '2027-02-01', 100, 40, 'OVERDUE'),
  saved('c', '2027-04-01', 100, 0, 'PENDING'),
  saved('d', '2027-05-01', 100, 0, 'PENDING'),
];

describe('planScheduleEdit', () => {
  it('keeps paid installments first, orders the rest by date and works out their status', () => {
    const plan = planScheduleEdit(
      current,
      [
        row('b', '2027-06-01', 100),
        row('c', '2027-04-01', 150),
        row(undefined, '2027-03-01', 50),
      ],
      today,
    );
    expect(
      plan.installments.map((i) => [
        i.order,
        i.id,
        i.dueDate.toISOString().slice(0, 10),
        i.amount.toNumber(),
        i.status,
      ]),
    ).toEqual([
      [1, 'a', '2027-01-01', 100, 'PAID'],
      [2, null, '2027-03-01', 50, 'OVERDUE'],
      [3, 'c', '2027-04-01', 150, 'PENDING'],
      [4, 'b', '2027-06-01', 100, 'PARTIAL'],
    ]);
    expect(plan.removedIds).toEqual(['d']);
    expect(plan.changedIds).toEqual(['b', 'c']);
    expect(plan.unpaid.toNumber()).toBe(260);
  });

  it('closes a part-paid installment cut to what was paid on it', () => {
    const plan = planScheduleEdit(
      current,
      [row('b', '2027-02-01', 40), row('c', '2027-04-01', 260)],
      today,
    );
    expect(plan.installments[1]).toMatchObject({ id: 'b', status: 'PAID' });
    expect(plan.unpaid.toNumber()).toBe(260);
  });

  it('refuses less than what was paid on an installment', () => {
    expect(() =>
      planScheduleEdit(current, [row('b', '2027-02-01', 39.99)], today),
    ).toThrow(BadRequestException);
  });

  it.each([
    ['a part-paid installment is left out', [row('c', '2027-04-01', 260)]],
    [
      'an installment was paid meanwhile',
      [row('a', '2027-01-01', 50), row('b', '2027-02-01', 100)],
    ],
    [
      'an installment is sent twice',
      [row('b', '2027-02-01', 100), row('b', '2027-03-01', 100)],
    ],
  ])('refuses an out-of-date edit: %s', (_, rows) => {
    expect(() => planScheduleEdit(current, rows, today)).toThrow(
      PaymentScheduleChangedException,
    );
  });
});
