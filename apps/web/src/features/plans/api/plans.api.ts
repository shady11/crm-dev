import {api} from "@/lib/api";
import type {BillingCycle, CompanyPlan, Plan, SubscriptionStatus} from "../types/plan.types";

export async function getPlans(params: {includeInactive?: boolean} = {}) {
    const response = await api.get<Plan[]>("/plans", {params});
    return response.data;
}

export type PlanPayload = {
    name: string;
    description: string | null;
    priceMonthly: number;
    priceYearly: number;
    currency: string;
    maxProjects: number | null;
    maxUsers: number | null;
    extraProjectPrice: number | null;
    extraUserPrice: number | null;
    features: string[];
    highlights: string[];
    isActive: boolean;
    sortOrder: number;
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
