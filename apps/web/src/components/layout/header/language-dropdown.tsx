"use client"

import type { ReactNode } from "react"
import {useTranslation} from "react-i18next";
import {Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger} from "@/components/ui/menu.tsx";
import {setUserLanguage, SUPPORTED_LANGUAGES, type SupportedLanguage} from "@/lib/i18n";

type Props = {
    trigger: ReactNode
    defaultOpen?: boolean
}

/** The languages as menu items, for any menu. */
export function LanguageMenuItems({ itemClassName }: { itemClassName?: string }) {
    const { t, i18n } = useTranslation("common");

    const labels: Record<SupportedLanguage, string> = {
        ru: t("language.russian"),
        en: t("language.english"),
        ky: t("language.kyrgyz"),
    };

    return (
        <MenuRadioGroup
            value={i18n.language}
            onValueChange={(details) => setUserLanguage(details.value as SupportedLanguage)}
        >
            {SUPPORTED_LANGUAGES.map((lang) => (
                <MenuRadioItem key={lang} value={lang} className={itemClassName}>
                    {labels[lang]}
                </MenuRadioItem>
            ))}
        </MenuRadioGroup>
    )
}

const LanguageDropdown = ({ defaultOpen, trigger }: Props) => (
    <Menu defaultOpen={defaultOpen}>
        <MenuTrigger asChild>{trigger}</MenuTrigger>
        <MenuContent>
            <LanguageMenuItems />
        </MenuContent>
    </Menu>
)

export default LanguageDropdown
