import {isAxiosError} from "axios";
import i18n from "@/lib/i18n";

type ApiErrorBody = {
    message?: string | string[];
    code?: string;
    /** COMPANY_READ_ONLY */
    reason?: string;
    /** PLAN_LIMIT_REACHED */
    resource?: string;
    limit?: number;
    /** PLAN_FEATURE_UNAVAILABLE */
    feature?: string;
};

/**
 * What the company's plan refused, in the user's language; undefined for any
 * other error. For places that otherwise show their own message.
 */
export function planErrorMessage(error: unknown): string | undefined {
    if (!isAxiosError<ApiErrorBody>(error)) return undefined;
    const data = error.response?.data;
    switch (data?.code) {
        case "COMPANY_READ_ONLY":
            return i18n.t(`plans:locked.${data.reason ?? "TRIAL_ENDED"}.title`);
        case "PLAN_LIMIT_REACHED":
            return i18n.t(`plans:errors.limit.${data.resource}`, {limit: data.limit});
        case "PLAN_FEATURE_UNAVAILABLE":
            return i18n.t("plans:errors.feature", {feature: i18n.t(`plans:features.${data.feature}.label`)});
        default:
            return undefined;
    }
}

/** The message an API error came with (Nest sends a string, or a list from validation). */
export function apiErrorMessage(error: unknown): string | undefined {
    if (!isAxiosError<ApiErrorBody>(error)) return undefined;
    const planError = planErrorMessage(error);
    if (planError) return planError;
    const message = error.response?.data?.message;
    return Array.isArray(message) ? message[0] : message;
}
