import { PaymentMethod, Prisma } from '@/generated/prisma/client';

/**
 * Payments that brought money in. A set-off (PaymentMethod.OFFSET) pays
 * the debt down like money does, so every balance counts it, but the cash
 * figures (collected, revenue, cash flow) leave it out.
 */
export const MONEY_PAYMENTS = {
  paymentMethod: { not: PaymentMethod.OFFSET },
} satisfies Prisma.PaymentWhereInput;

export const isOffset = (method: PaymentMethod) =>
  method === PaymentMethod.OFFSET;
