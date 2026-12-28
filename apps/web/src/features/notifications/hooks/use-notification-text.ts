import {useCallback} from "react";
import {useTranslation} from "react-i18next";
import {useCompanyFormatters} from "@/features/auth/hooks/use-company-formatters.ts";
import {notificationText, type NotificationSource} from "@/features/notifications/utils/notification-text.ts";

/** notificationText() in the app's language and the company's currency. */
export function useNotificationText() {
    const {t, i18n} = useTranslation(["notifications", "deals"]);
    const {formatCurrency} = useCompanyFormatters();

    return useCallback(
        (n: NotificationSource) =>
            notificationText(n, {t, exists: i18n.exists, language: i18n.language}, formatCurrency),
        [t, i18n, formatCurrency],
    );
}
