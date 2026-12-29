import {api} from "@/lib/api";
import type {PaginatedResponse} from "@/lib/api-types";

/** WAITING: support owes an answer. ANSWERED: support wrote last. */
export type SupportFilter = "WAITING" | "ANSWERED" | "CLOSED";

export type SupportContacts = {
    phone: string | null;
    whatsapp: string | null;
    /** Username without the @. */
    telegram: string | null;
    email: string | null;
    hours: string | null;
};

type SupportRequestBase = {
    id: string;
    subject: string;
    status: "OPEN" | "CLOSED";
    awaitingSupport: boolean;
    lastMessageAt: string;
    createdAt: string;
    company: {id: string; name: string};
    createdBy: {id: string; fullName: string};
};

export type SupportRequestRow = SupportRequestBase & {
    lastMessage: {body: string; fromSupport: boolean} | null;
};

export type SupportRequest = SupportRequestBase & {
    messages: {
        id: string;
        body: string;
        fromSupport: boolean;
        createdAt: string;
        /** Null for support's messages when a company reads them. */
        authorName: string | null;
    }[];
};

export function supportState(request: Pick<SupportRequestBase, "status" | "awaitingSupport">): SupportFilter {
    if (request.status === "CLOSED") return "CLOSED";
    return request.awaitingSupport ? "WAITING" : "ANSWERED";
}

export async function getSupportContacts() {
    return (await api.get<SupportContacts>("/support/contacts")).data;
}

export async function updateSupportContacts(contacts: SupportContacts) {
    return (await api.put<SupportContacts>("/support/contacts", contacts)).data;
}

export async function getSupportRequests(params: {filter?: SupportFilter; page: number; limit: number}) {
    return (await api.get<PaginatedResponse<SupportRequestRow>>("/support/requests", {params})).data;
}

export async function getSupportRequest(id: string) {
    return (await api.get<SupportRequest>(`/support/requests/${id}`)).data;
}

export async function createSupportRequest(payload: {subject: string; message: string}) {
    return (await api.post<SupportRequest>("/support/requests", payload)).data;
}

export async function replyToSupportRequest(id: string, message: string) {
    return (await api.post<SupportRequest>(`/support/requests/${id}/messages`, {message})).data;
}

export async function closeSupportRequest(id: string) {
    return (await api.post<SupportRequest>(`/support/requests/${id}/close`)).data;
}
