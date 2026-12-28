import {useEffect, useState, useSyncExternalStore} from "react";
import {useTranslation} from "react-i18next";
import {CheckCircleIcon} from "@phosphor-icons/react";
import {SettingsSectionHeader} from "@/components/shared/settings-layout.tsx";
import {Button} from "@/components/ui/button.tsx";
import {Switch} from "@/components/ui/switch.tsx";
import {toast} from "@/components/ui/toast.tsx";
import {useAuth} from "@/features/auth/hooks/use-auth.ts";
import {installPrompt, isAppleMobile, isInstalledApp} from "@/features/mobile-app/utils/install.ts";
import {getPushState, type PushState, turnPushOff, turnPushOn} from "@/features/mobile-app/utils/push.ts";

/** Profile section: putting the CRM on the home screen, and its notifications. */
export function AppPanel() {
    const {t} = useTranslation("settings");

    return (
        <div className="space-y-6">
            <SettingsSectionHeader title={t("profile.app.title")} description={t("profile.app.description")} />
            <InstallBlock />
            <NotificationsBlock />
        </div>
    );
}

function InstallBlock() {
    const {t} = useTranslation("settings");
    const canPrompt = useSyncExternalStore(installPrompt.subscribe, installPrompt.isReady);

    return (
        <section className="space-y-2">
            <h4 className="text-sm font-semibold">{t("profile.app.install.title")}</h4>
            {isInstalledApp() ? (
                <p className="flex items-center gap-2 text-sm">
                    <CheckCircleIcon className="size-5 shrink-0 text-primary" />
                    {t("profile.app.install.installed")}
                </p>
            ) : canPrompt ? (
                <>
                    <p className="text-sm text-muted-foreground">{t("profile.app.install.ready")}</p>
                    <Button onClick={() => void installPrompt.show()}>{t("profile.app.install.button")}</Button>
                </>
            ) : isAppleMobile() ? (
                <ol className="list-decimal space-y-1.5 ps-5 text-sm text-muted-foreground marker:font-medium marker:text-foreground">
                    <li>{t("profile.app.install.ios.share")}</li>
                    <li>{t("profile.app.install.ios.add")}</li>
                    <li>{t("profile.app.install.ios.open")}</li>
                </ol>
            ) : (
                <p className="text-sm text-muted-foreground">{t("profile.app.install.other")}</p>
            )}
        </section>
    );
}

const PROBLEM_KEYS: Partial<Record<PushState, string>> = {
    blocked: "profile.app.notifications.blocked",
    installFirst: "profile.app.notifications.installFirst",
    unsupported: "profile.app.notifications.unsupported",
};

function NotificationsBlock() {
    const {t, i18n} = useTranslation("settings");
    const {user} = useAuth();
    const [state, setState] = useState<PushState | null>(null);
    const [saving, setSaving] = useState(false);

    // Read again on return: a block is lifted in the phone's own settings.
    useEffect(() => {
        const read = () => {
            if (document.visibilityState === "visible") void getPushState().then(setState);
        };
        read();
        document.addEventListener("visibilitychange", read);
        return () => document.removeEventListener("visibilitychange", read);
    }, []);

    const change = async (on: boolean) => {
        setSaving(true);
        try {
            setState(on ? await turnPushOn(i18n.language) : await turnPushOff());
        } catch {
            toast.error({
                title: t("profile.app.notifications.errorTitle"),
                description: t("profile.app.notifications.errorDescription"),
            });
        } finally {
            setSaving(false);
        }
    };

    const problemKey = user?.impersonation
        ? "profile.app.notifications.impersonating"
        : state && PROBLEM_KEYS[state];

    return (
        <section className="flex items-start justify-between gap-4 border-t pt-5">
            <div className="space-y-1">
                <h4 className="text-sm font-semibold">{t("profile.app.notifications.title")}</h4>
                <p className="text-sm text-muted-foreground">{t("profile.app.notifications.description")}</p>
                {problemKey ? <p className="text-sm text-warning-foreground">{t(problemKey)}</p> : null}
            </div>
            <Switch
                aria-label={t("profile.app.notifications.title")}
                checked={state === "on" && !user?.impersonation}
                disabled={!state || saving || Boolean(problemKey)}
                onCheckedChange={({checked}) => void change(checked)}
            />
        </section>
    );
}
