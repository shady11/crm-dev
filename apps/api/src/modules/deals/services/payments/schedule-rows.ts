import { PaymentScheduleStatus, Prisma } from '@/generated/prisma/client';

export type ScheduleTerms = {
  /** What is left to pay, split across the installments. */
  remaining: Prisma.Decimal;
  installments: number;
  firstDate: Date;
  intervalMonths: number;
  /** Start of today: an installment due before it is OVERDUE at once. */
  today: Date;
};

/**
 * The installments of a schedule: equal amounts rounded down to the cent,
 * the last one taking what rounding left over, a due date every
 * `intervalMonths` from the first. Shared by the schedule form and the deals
 * import, so both split money the same way.
 */
export function buildScheduleRows(
  dealId: string,
  terms: ScheduleTerms,
): Prisma.PaymentScheduleCreateManyInput[] {
  const { remaining, installments, firstDate, intervalMonths, today } = terms;
  const baseAmount = new Prisma.Decimal(
    Math.floor((remaining.toNumber() / installments) * 100) / 100,
  );

  const rows: Prisma.PaymentScheduleCreateManyInput[] = [];
  let allocated = new Prisma.Decimal(0);

  for (let i = 0; i < installments; i++) {
    const isLast = i === installments - 1;
    const amount = isLast ? remaining.minus(allocated) : baseAmount;
    allocated = allocated.plus(amount);

    const dueDate = new Date(firstDate);
    dueDate.setMonth(dueDate.getMonth() + i * intervalMonths);

    rows.push({
      dealId,
      dueDate,
      amount,
      paidAmount: 0,
      // A schedule entered with past dates (an existing contract brought
      // into the CRM) is overdue at once, not from the next reminder run.
      status:
        dueDate < today
          ? PaymentScheduleStatus.OVERDUE
          : PaymentScheduleStatus.PENDING,
      order: i + 1,
    });
  }
  return rows;
}
