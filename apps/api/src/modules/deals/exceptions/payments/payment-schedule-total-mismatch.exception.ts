import { ConflictException } from '@nestjs/common';
import { Prisma } from '@/generated/prisma/client';

/**
 * The payments entered don't add up to what is left to pay: a payment came
 * in while the schedule was being written, or the sum was never right.
 */
export class PaymentScheduleTotalMismatchException extends ConflictException {
  constructor(total: Prisma.Decimal, remaining: Prisma.Decimal) {
    super({
      message: `The schedule adds up to ${total.toFixed(2)}, but ${remaining.toFixed(2)} is left to pay.`,
      code: 'schedule.totalMismatch',
      total: total.toNumber(),
      remaining: remaining.toNumber(),
    });
  }
}
