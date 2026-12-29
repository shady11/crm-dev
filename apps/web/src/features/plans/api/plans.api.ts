import {api} from "@/lib/api";
import type {BillingCycle, CompanyPlan, Plan, PlanRequestWithCompany, SubscriptionStatus} from "../types/plan.types";

export async function getPlans(params: {includeInactive?: boolean} = {}) {
    const response = await api.get<Plan[]>("/plans", {params});
    return response.data;
}

/** Whether the server can email payment reminders (operator only). */
export async function getEmailStatus() {
    const response = await api.get<{configured: boolean}>("/plans/email-status");
    return response.data;
}

export type PlanPayload = {
    name: string;
    description: string | null;
    priceMonthly: number;
    priceYearly: number;
    priceByAgreement: boolean;
    currency: string;
    maxProjects: number | null;
    maxUsers: number | null;
    extraProjectPrice: number | null;
    extraUserPrice: number | null;
    features: string[];
    highlights: string[];
    isActive: boolean;
    sortOrder: number;
    trialDays: number | null;
};

export async function createPlan(payload: PlanPayload) {
    const response = await api.post<Plan>("/plans", payload);
    return response.data;
}

export async function updatePlan(id: string, payload: Partial<PlanPayload>) {
    const response = await api.patch<Plan>(`/plans/${id}`, payload);
    return response.data;
}

export async function deletePlan(id: string) {
    const response = await api.delete<{success: boolean}>(`/plans/${id}`);
    return response.data;
}

/** The signed-in user's own company: plan, limits and usage. */
export async function getOwnPlan() {
    const response = await api.get<CompanyPlan>("/plans/me");
    return response.data;
}

export async function getCompanyPlan(companyId: string) {
    const response = await api.get<CompanyPlan>(`/plans/companies/${companyId}`);
    return response.data;
}

export type SubscriptionPayload = {
    planId: string;
    status: SubscriptionStatus;
    billingCycle: BillingCycle;
    extraProjects: number;
    extraUsers: number;
    currentPeriodEnd: string | null;
    note: string | null;
};

export async function setCompanyPlan(companyId: string, payload: SubscriptionPayload) {
    const response = await api.put<CompanyPlan>(`/plans/companies/${companyId}`, payload);
    return response.data;
}

export async function removeCompanyPlan(companyId: string) {
    const response = await api.delete<{success: boolean}>(`/plans/companies/${companyId}`);
    return response.data;
}

/** The plans on offer, for a company to compare. */
export async function getAvailablePlans() {
    const response = await api.get<Plan[]>("/plans/available");
    return response.data;
}

/** The signed-in user's company asks for another plan; replaces a pending request. */
export async function requestPlan(payload: {planId: string; message?: string}) {
    const response = await api.post<CompanyPlan>("/plans/requests", payload);
    return response.data;
}

export async function cancelPlanRequest() {
    const response = await api.delete<CompanyPlan>("/plans/requests/me");
    return response.data;
}

/** The operator's pending requests. */
export async function getPlanRequests() {
    const response = await api.get<PlanRequestWithCompany[]>("/plans/requests");
    return response.data;
}

export async function dismissPlanRequest(id: string) {
    const response = await api.post(`/plans/requests/${id}/dismiss`);
    return response.data;
}
