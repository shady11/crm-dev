/** i18n keys for a payment's type and method, shared by the deal and payments pages. */
export const PAYMENT_TYPE_LABEL_KEYS: Record<string, string> = {
    DEPOSIT: "payments:type.deposit",
    INSTALLMENT: "payments:type.installment",
    FINAL: "payments:type.final_payment",
    REFUND: "payments:type.refund",
};

export const PAYMENT_METHOD_LABEL_KEYS: Record<string, string> = {
    CASH: "payments:method.cash",
    BANK_TRANSFER: "payments:method.bank_transfer",
    MBANK: "payments:method.mbank",
    OPTIMA: "payments:method.optima",
    ELKART: "payments:method.elkart",
    OTHER: "payments:method.other",
    OFFSET: "payments:method.offset",
};
