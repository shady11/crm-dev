import {useEffect} from "react";
import {useTranslation} from "react-i18next";
import {refreshPush} from "@/features/mobile-app/utils/push.ts";

const MIN_INTERVAL_MS = 5 * 60 * 1000;

/**
 * Keeps this device's notifications going to whoever is signed in, in the
 * app's language: on start, after a language switch, and when the app is
 * opened again (an installed app can stay in memory for days).
 */
export function usePushRefresh(userId: string | undefined, enabled: boolean) {
    const {i18n} = useTranslation();
    const language = i18n.language;

    useEffect(() => {
        if (!enabled || !userId) return;
        let last = 0;
        const refresh = () => {
            if (document.visibilityState !== "visible" || Date.now() - last < MIN_INTERVAL_MS) return;
            last = Date.now();
            // Offline or the push service is down: tried again next time.
            refreshPush(language).catch(() => {});
        };
        refresh();
        document.addEventListener("visibilitychange", refresh);
        return () => document.removeEventListener("visibilitychange", refresh);
    }, [enabled, userId, language]);
}
