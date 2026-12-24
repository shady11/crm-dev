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

    const dueDate = addMonths(firstDate, i * intervalMonths);
    rows.push(scheduleRow(dealId, i + 1, dueDate, amount, today));
  }
  return rows;
}

/**
 * The installments of a schedule written by hand. Payments are applied to
 * installments in order, so the order follows the due dates whatever order
 * the rows came in; rows due the same day keep theirs.
 */
export function buildCustomScheduleRows(
  dealId: string,
  rows: { dueDate: Date; amount: Prisma.Decimal }[],
  today: Date,
): Prisma.PaymentScheduleCreateManyInput[] {
  return [...rows]
    .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime())
    .map((row, i) =>
      scheduleRow(dealId, i + 1, row.dueDate, row.amount, today),
    );
}

function scheduleRow(
  dealId: string,
  order: number,
  dueDate: Date,
  amount: Prisma.Decimal,
  today: Date,
): Prisma.PaymentScheduleCreateManyInput {
  return {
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
    order,
  };
}

/** Whole months later, a 31st falling on the last day of a shorter month. */
function addMonths(date: Date, months: number): Date {
  const result = new Date(date);
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(
    Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0),
  ).getUTCDate();
  result.setUTCDate(Math.min(date.getUTCDate(), lastDay));
  return result;
}
