import {api} from "@/lib/api";
import type {PaginatedResponse} from "@/lib/api-types";
import type {LeadStatus} from "@/features/leads/types/lead.types";

export type InstagramVerdict = "PENDING" | "LEAD" | "NOT_LEAD" | "UNSURE";
type Direction = "IN" | "OUT";
type ConversationLead = {id: string; fullName: string; status: LeadStatus} | null;

export type InstagramAccount = {
    id: string;
    username: string;
    connectedAt: string;
    lastSyncedAt: string | null;
    lastError: string | null;
    tokenExpiresAt: string | null;
    branch: {id: string; name: string} | null;
    manager: {id: string; fullName: string} | null;
};

/** Where new leads go; null means nobody in particular. */
export type InstagramRouting = {branchId: string | null; managerId: string | null};

export type InstagramConversationRow = {
    id: string;
    username: string | null;
    accountUsername: string;
    verdict: InstagramVerdict;
    verdictReason: string | null;
    lastMessageAt: string | null;
    lastMessage: {text: string | null; direction: Direction} | null;
    lead: ConversationLead;
};

export type InstagramConversation = {
    id: string;
    username: string | null;
    accountUsername: string;
    connected: boolean;
    verdict: InstagramVerdict;
    verdictReason: string | null;
    replyUntil: string | null;
    lead: ConversationLead;
    messages: {
        id: string;
        direction: Direction;
        /** null: a photo, voice message or the like. */
        text: string | null;
        sentAt: string;
        sentBy: {id: string; fullName: string} | null;
    }[];
};

export async function getInstagramAccounts() {
    const response = await api.get<{agentConfigured: boolean; accounts: InstagramAccount[]}>("/instagram/accounts");
    return response.data;
}

export async function connectInstagram(payload: InstagramRouting & {accessToken: string}) {
    const response = await api.post<InstagramAccount>("/instagram/accounts", payload);
    return response.data;
}

export async function updateInstagramAccount(id: string, payload: InstagramRouting) {
    const response = await api.patch<InstagramAccount>(`/instagram/accounts/${id}`, payload);
    return response.data;
}

export async function disconnectInstagram(id: string) {
    await api.delete(`/instagram/accounts/${id}`);
}

export async function getInstagramConversations(params: {page: number; limit: number; verdict?: InstagramVerdict}) {
    const response = await api.get<PaginatedResponse<InstagramConversationRow>>("/instagram/conversations", {params});
    return response.data;
}

export async function getInstagramConversation(id: string) {
    const response = await api.get<InstagramConversation>(`/instagram/conversations/${id}`);
    return response.data;
}

export async function sendInstagramMessage(id: string, text: string) {
    const response = await api.post<InstagramConversation>(`/instagram/conversations/${id}/messages`, {text});
    return response.data;
}

export async function createLeadFromInstagram(id: string) {
    const response = await api.post<{leadId: string}>(`/instagram/conversations/${id}/lead`);
    return response.data;
}
