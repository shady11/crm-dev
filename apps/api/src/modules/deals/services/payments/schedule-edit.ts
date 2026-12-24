import { BadRequestException } from '@nestjs/common';
import {
  PaymentSchedule,
  PaymentScheduleStatus,
  Prisma,
} from '@/generated/prisma/client';
import { PaymentScheduleChangedException } from '../../exceptions';
import { installmentStatus } from './overdue-installments';

export type ScheduleEditRow = {
  id?: string;
  dueDate: Date;
  amount: Prisma.Decimal;
};

export type PlannedInstallment = {
  /** Null for a new installment. */
  id: string | null;
  dueDate: Date;
  amount: Prisma.Decimal;
  paidAmount: Prisma.Decimal;
  status: PaymentScheduleStatus;
  order: number;
};

export type ScheduleEditPlan = {
  installments: PlannedInstallment[];
  removedIds: string[];
  /** Kept, but with another date or amount: reminders for them are out of date. */
  changedIds: string[];
  /** What the edited schedule leaves to pay. */
  unpaid: Prisma.Decimal;
};

const day = (date: Date) => date.toISOString().slice(0, 10);

/**
 * What an edit does to a schedule. Money already received stays where it was
 * applied: paid installments don't change and keep their place at the front,
 * a part-paid one can't go or drop below what was paid on it. The open ones
 * follow in order of date, the order payments are applied in.
 */
export function planScheduleEdit(
  current: PaymentSchedule[],
  rows: ScheduleEditRow[],
  today: Date,
): ScheduleEditPlan {
  const paid = current.filter((s) => s.status === PaymentScheduleStatus.PAID);
  const open = new Map(
    current
      .filter((s) => s.status !== PaymentScheduleStatus.PAID)
      .map((s) => [s.id, s]),
  );

  const changedIds: string[] = [];
  let unpaid = new Prisma.Decimal(0);
  const kept = rows.map((row) => {
    let before: PaymentSchedule | undefined;
    if (row.id) {
      before = open.get(row.id);
      // Paid, removed or never there; also a row sent twice.
      if (!before) throw new PaymentScheduleChangedException();
      open.delete(row.id);
    }
    const paidAmount = before?.paidAmount ?? new Prisma.Decimal(0);
    if (row.amount.lessThan(paidAmount)) {
      throw new BadRequestException(
        `An installment can't be less than the ${paidAmount.toFixed(2)} already paid on it.`,
      );
    }
    const sameDay = before && day(before.dueDate) === day(row.dueDate);
    if (before && !(sameDay && before.amount.equals(row.amount))) {
      changedIds.push(before.id);
    }
    unpaid = unpaid.plus(row.amount.minus(paidAmount));
    const dueDate = sameDay ? before.dueDate : row.dueDate;
    return {
      id: before?.id ?? null,
      dueDate,
      amount: row.amount,
      paidAmount,
      status: installmentStatus(row.amount, paidAmount, dueDate, today),
    };
  });

  const removed = [...open.values()];
  if (removed.some((s) => s.paidAmount.greaterThan(0))) {
    throw new PaymentScheduleChangedException();
  }

  return {
    installments: [
      ...paid,
      ...kept.sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime()),
    ].map(({ id, dueDate, amount, paidAmount, status }, i) => ({
      id,
      dueDate,
      amount,
      paidAmount,
      status,
      order: i + 1,
    })),
    removedIds: removed.map((s) => s.id),
    changedIds,
    unpaid,
  };
}
