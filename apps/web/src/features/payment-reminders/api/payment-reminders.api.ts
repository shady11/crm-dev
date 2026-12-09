import {api} from "@/lib/api";

export type ReminderStatus = "QUEUED" | "SENT" | "DELIVERED" | "FAILED" | "AWAITING_MANAGER" | "SKIPPED";
export type ReminderChannel = "WHATSAPP" | "SMS" | "EMAIL" | "PHONE_CALL" | "OTHER";
/** How a person reminds the client by hand. */
export type ManualChannel = "WHATSAPP" | "PHONE_CALL" | "OTHER";

export type ReminderClient = {
    id: string;
    fullName: string;
    phone: string;
    whatsapp: string | null;
    email: string | null;
};

/** A reminder as a task carries it (Task.paymentReminder). */
export type TaskReminder = {
    id: string;
    status: ReminderStatus;
    channel: ReminderChannel;
    body: string;
    sentAt: string | null;
    sentBy: {id: string; fullName: string} | null;
    recipientClient: ReminderClient;
};

export type PaymentReminder = TaskReminder & {
    templateKey: string;
    failureReason: string | null;
    createdAt: string;
    taskId: string | null;
    paymentSchedule: {
        id: string;
        amount: string | number;
        dueDate: string;
        status: string;
        deal: {
            id: string;
            dealNumber: string;
            managerId: string | null;
            manager: {id: string; fullName: string} | null;
        };
    } | null;
};

export const PAYMENT_REMINDERS_QUERY_KEY = ["payment-reminders"] as const;

/** Waiting to be sent by hand; or, with dealId, every reminder of the deal. */
export async function getPaymentReminders(params?: {dealId?: string}) {
    const response = await api.get<PaymentReminder[]>("/payment-reminders", {params});
    return response.data;
}

export async function markReminderSent(id: string, channel: ManualChannel) {
    const response = await api.post<PaymentReminder>(`/payment-reminders/${id}/sent`, {channel});
    return response.data;
}
