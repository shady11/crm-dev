import {isAxiosError} from "axios";
import i18n from "@/lib/i18n";

/** The message an API error came with (Nest sends a string, or a list from validation). */
export function apiErrorMessage(error: unknown): string | undefined {
    if (!isAxiosError<{message?: string | string[]; code?: string}>(error)) return undefined;
    // In the user's language: the trial ended and the CRM turned read-only.
    if (error.response?.data?.code === "COMPANY_READ_ONLY") return i18n.t("plans:trial.endedTitle");
    const message = error.response?.data?.message;
    return Array.isArray(message) ? message[0] : message;
}
