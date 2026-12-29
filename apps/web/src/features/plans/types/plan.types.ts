/** Mirrors PLAN_FEATURES in apps/api/src/modules/plans/plan-features.ts. */
export const PLAN_FEATURES = [
    "custom_roles",
    "custom_document_templates",
    "multiple_branches",
    "excel_export",
] as const;

export type PlanFeature = (typeof PLAN_FEATURES)[number];

export type Plan = {
    id: string;
    name: string;
    description: string | null;
    // Decimals arrive as strings. Null for a company looking at a plan
    // priced by agreement.
    priceMonthly: string | null;
    priceYearly: string | null;
    /** Companies see "price by agreement" instead of the prices. */
    priceByAgreement: boolean;
    currency: string;
    /** null = unlimited */
    maxProjects: number | null;
    maxUsers: number | null;
    /** null = no add-on, upgrade only */
    extraProjectPrice: string | null;
    extraUserPrice: string | null;
    features: string[];
    highlights: string[];
    isActive: boolean;
    sortOrder: number;
    /** New companies start on this plan for this many days; null = no trial. */
    trialDays: number | null;
    createdAt: string;
    updatedAt: string;
    _count?: {subscriptions: number};
};

export type SubscriptionStatus = "TRIAL" | "ACTIVE" | "PAST_DUE" | "CANCELED";
export type BillingCycle = "MONTHLY" | "YEARLY";

export const SUBSCRIPTION_STATUSES: SubscriptionStatus[] = ["TRIAL", "ACTIVE", "PAST_DUE", "CANCELED"];
export const BILLING_CYCLES: BillingCycle[] = ["MONTHLY", "YEARLY"];

export type Subscription = {
    id: string;
    companyId: string;
    planId: string;
    plan: Plan;
    status: SubscriptionStatus;
    billingCycle: BillingCycle;
    extraProjects: number;
    extraUsers: number;
    currentPeriodEnd: string | null;
    note: string | null;
};

export type PlanRequestStatus = "PENDING" | "APPROVED" | "DISMISSED" | "CANCELED";

/** A company asking to move to another plan. */
export type PlanRequest = {
    id: string;
    companyId: string;
    planId: string;
    plan: {id: string; name: string};
    requestedBy: {id: string; fullName: string; email: string};
    message: string | null;
    status: PlanRequestStatus;
    createdAt: string;
};

/** The operator's queue: the request plus the company and the plan it's on now. */
export type PlanRequestWithCompany = PlanRequest & {
    company: {id: string; name: string; subscription: {status: SubscriptionStatus; plan: {id: string; name: string}} | null};
};

/** GET /plans/me and /plans/companies/:id. Limits include add-ons; null = unlimited. */
export type CompanyPlan = {
    subscription: Subscription | null;
    limits: {maxProjects: number | null; maxUsers: number | null};
    usage: {projects: number; users: number};
    pendingRequest: PlanRequest | null;
};
