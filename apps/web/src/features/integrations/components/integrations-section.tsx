import {WhatsappLogoIcon} from "@phosphor-icons/react";
import {useTranslation} from "react-i18next";
import {SettingsSectionHeader} from "@/components/shared/settings-layout.tsx";
import {Badge} from "@/components/ui/badge.tsx";
import {InstagramIntegration} from "@/features/instagram/components/instagram-integration.tsx";

/** The outside services a company can connect. */
export function IntegrationsSection() {
    const {t} = useTranslation("settings");

    return (
        <div className="space-y-5">
            <SettingsSectionHeader title={t("integrations.title")} description={t("integrations.description")} />
            <InstagramIntegration />
            <div className="flex items-start gap-3 rounded-lg border border-dashed p-4 text-muted-foreground [--icon-tone-opacity:0.2] [--icon-tone:currentColor]">
                <WhatsappLogoIcon className="mt-0.5 size-5 shrink-0" />
                <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                        <p className="font-medium">WhatsApp</p>
                        <Badge variant="secondary">{t("integrations.comingSoon")}</Badge>
                    </div>
                    <p className="text-sm">{t("integrations.whatsappDescription")}</p>
                </div>
            </div>
        </div>
    );
}
