import type {DealDetails, PaymentType} from "@/features/deals/api/deals.api";

type MoneyDeal = Pick<DealDetails, "status" | "salePrice" | "payments" | "paymentSchedules">;

/** Statuses that take money in, from the reservation onwards (FIN-9). */
const TAKES_PAYMENTS = ["RESERVED", "CONTRACT_SIGNED", "ACTIVE"];
/** Statuses where money already received may go back. */
const REFUNDABLE = ["RESERVED", "CONTRACT_SIGNED", "CANCELLED", "EXPIRED"];

/**
 * The money figures the deal page shows and pre-fills its payment form from.
 *
 * Payments are stored signed — refunds are negative amounts — so the plain
 * sum is always the correct net figure, with no refund special-casing here
 * or anywhere else. See PaymentService on the API side.
 */
export function dealMoney(deal: MoneyDeal) {
    const totalPaid = deal.payments.reduce((sum, payment) => sum + payment.amount, 0);
    const remaining = Math.max(deal.salePrice - totalPaid, 0);
    // Paid beyond the price: a remeasure that made the unit smaller on a paid-off deal.
    const overpaid = deal.status === "COMPLETED" ? Math.max(totalPaid - deal.salePrice, 0) : 0;
    const nextInstallment = deal.paymentSchedules.find((s) => s.status !== "PAID");
    const nextInstallmentDue = nextInstallment ? Math.max(nextInstallment.amount - nextInstallment.paidAmount, 0) : 0;
    // Once the deal is cancelled or expired only a refund can be recorded.
    // Mirrors DealDomainService.ensureCanRecordPayment.
    const takesPayments = TAKES_PAYMENTS.includes(deal.status);
    return {
        totalPaid,
        remaining,
        overpaid,
        nextInstallment,
        nextInstallmentDue,
        takesPayments,
        refundable: (totalPaid > 0 && REFUNDABLE.includes(deal.status)) || overpaid > 0,
    };
}

export type DealMoney = ReturnType<typeof dealMoney>;

/**
 * What the record-payment form starts with. The cashier's usual case is the
 * next installment, so the form starts there: its unpaid part, capped at
 * what's left on the deal. Before activation there's no schedule to suggest
 * an amount from: the cashier types it. On a reservation it's usually more deposit.
 */
export function suggestedPayment(status: DealDetails["status"], money: DealMoney): { amount: number; type: PaymentType } {
    if (status !== "ACTIVE") {
        return { amount: 0, type: status === "RESERVED" ? "DEPOSIT" : "INSTALLMENT" };
    }
    const amount = Math.min(money.nextInstallmentDue || money.remaining, money.remaining);
    return {
        amount: Math.round(amount * 100) / 100,
        type: amount > 0 && amount >= money.remaining ? "FINAL" : "INSTALLMENT",
    };
}
