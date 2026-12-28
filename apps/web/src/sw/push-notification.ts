import i18next from "i18next";
import type {Notification} from "@/features/notifications/api/notifications.api.ts";
import {getNotificationLink} from "@/features/notifications/utils/notification-link.ts";
import {notificationText} from "@/features/notifications/utils/notification-text.ts";
import {templates as templatesRu} from "@/lib/i18n/locales/ru/notifications.json";
import {templates as templatesEn} from "@/lib/i18n/locales/en/notifications.json";
import {templates as templatesKy} from "@/lib/i18n/locales/ky/notifications.json";
import {status as statusRu} from "@/lib/i18n/locales/ru/deals.json";
import {status as statusEn} from "@/lib/i18n/locales/en/deals.json";
import {status as statusKy} from "@/lib/i18n/locales/ky/deals.json";
import {autoTitles as autoTitlesRu} from "@/lib/i18n/locales/ru/tasks.json";
import {autoTitles as autoTitlesEn} from "@/lib/i18n/locales/en/tasks.json";
import {autoTitles as autoTitlesKy} from "@/lib/i18n/locales/ky/tasks.json";

/** What the API sends (pushPayload in apps/api, push.service.ts). */
export type PushPayload = Pick<
    Notification,
    "id" | "title" | "message" | "templateKey" | "params" | "entityType" | "entityId" | "companyId"
> & {language: string; currency: string | null};

const bundle = (templates: object, status: object, autoTitles: object) => ({
    notifications: {templates},
    deals: {status},
    tasks: {autoTitles},
});

const i18n = i18next.createInstance();
// Ready at once: the texts are bundled, nothing is loaded.
void i18n.init({
    resources: {
        ru: bundle(templatesRu, statusRu, autoTitlesRu),
        en: bundle(templatesEn, statusEn, autoTitlesEn),
        ky: bundle(templatesKy, statusKy, autoTitlesKy),
    },
    lng: "ru",
    fallbackLng: "ru",
    ns: ["notifications", "deals", "tasks"],
    interpolation: {escapeValue: false},
    initAsync: false,
});

/** The same words as in the bell, and where a tap leads. */
export function describePush(payload: PushPayload) {
    const amount = new Intl.NumberFormat("en-US", {maximumFractionDigits: 0});
    const {language} = payload;
    const {title, message} = notificationText(
        payload,
        {
            t: i18n.getFixedT(language),
            exists: (key, values) => i18n.exists(key, {...values, lng: language}),
            language,
        },
        // The code, not the som sign: a phone's own font has no glyph for it.
        (value) => `${amount.format(value)} ${payload.currency ?? "KGS"}`,
    );
    return {title, body: message ?? "", url: getNotificationLink(payload) ?? "/"};
}
