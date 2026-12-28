"use client"

import {useState} from "react";
import {Avatar, AvatarFallback, AvatarImage,} from "@/components/ui/avatar.tsx"
import {SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar,} from "@/components/ui/sidebar.tsx"
import {authStorage} from "@/features/auth/utils/auth-storage.ts";
import {useNavigate} from "react-router-dom";
import {useQueryClient} from "@tanstack/react-query";
import {
    Menu,
    MenuContent,
    MenuGroup,
    MenuGroupLabel,
    MenuItem,
    MenuSeparator,
    MenuTrigger
} from "@/components/ui/menu.tsx";
import {BellIcon, MoonStarsIcon, SealCheckIcon, SignOutIcon, SunIcon, TranslateIcon} from "@phosphor-icons/react";
import {CaretDownIcon, CaretUpDownIcon} from "@/components/ui/line-icons.tsx";
import {Collapsible, CollapsibleContent} from "@/components/ui/collapsible.tsx";
import {disconnectNotificationsSocket} from "@/lib/socket.ts";
import {forgetDevice} from "@/features/mobile-app/utils/push.ts";
import {useTranslation} from "react-i18next";
import {LanguageMenuItems} from "@/components/layout/header/language-dropdown.tsx";
import {useTheme} from "@/hooks/use-theme.ts";
import {cn} from "@/lib/utils";
import {paths} from "@/routes/paths.ts";
import {initials} from "@/features/users/utils/format.ts";

// Closed each time the menu opens: the menu unmounts its content.
function LanguageAccordion() {
    const { t } = useTranslation("common");
    const [open, setOpen] = useState(false);

    return (
        <Collapsible open={open}>
            <MenuItem
                value="language"
                closeOnSelect={false}
                aria-expanded={open}
                onClick={() => setOpen((prev) => !prev)}
            >
                <TranslateIcon />
                {t("language.switchLabel")}
                <CaretDownIcon
                    className={cn(
                        "ms-auto transition-transform duration-200 motion-reduce:transition-none",
                        open && "rotate-180",
                    )}
                />
            </MenuItem>
            <CollapsibleContent>
                {/* Indented to start under the row's text. */}
                <LanguageMenuItems itemClassName="ms-5 w-auto py-2 text-xs [&_svg:not([class*='size-'])]:size-2.5" />
            </CollapsibleContent>
        </Collapsible>
    );
}

export function NavUser({
                            user,
                        }: {
    user: {
        name: string
        email: string
        avatar: string
    }
}) {
    const { t } = useTranslation("common");
    const navigate = useNavigate();
    const { isMobile } = useSidebar();
    const { theme, toggleTheme } = useTheme();
    const queryClient = useQueryClient();

    const logout = () => {
        disconnectNotificationsSocket();
        void forgetDevice();
        authStorage.clear();
        queryClient.clear();
        navigate("/login");
    };

    return (
        <SidebarMenu>
            <SidebarMenuItem>
                <Menu>
                    <MenuTrigger asChild>
                        <SidebarMenuButton
                            size="lg"
                            className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
                        >
                            <Avatar className="h-8 w-8 rounded-lg bg-transparent after:border-sidebar-border after:mix-blend-normal">
                                <AvatarImage src={user.avatar} alt={user.name} />
                                <AvatarFallback className="rounded-lg bg-sidebar-accent text-sidebar-accent-foreground">{initials(user.name)}</AvatarFallback>
                            </Avatar>
                            <div className="grid flex-1 text-left text-sm leading-tight group-data-[collapsible=icon]:hidden">
                                <span className="truncate font-medium">{user.name}</span>
                                <span className="truncate text-xs">{user.email}</span>
                            </div>
                            <CaretUpDownIcon className="ml-auto size-4 group-data-[collapsible=icon]:hidden" />
                        </SidebarMenuButton>
                    </MenuTrigger>
                    <MenuContent
                        className="w-(--reference-width) min-w-56 rounded-lg"
                    >
                        <MenuGroup>
                            <MenuGroupLabel className="p-0 font-normal">
                                <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
                                    <Avatar className="h-8 w-8 rounded-lg">
                                        <AvatarImage src={user.avatar} alt={user.name} />
                                        <AvatarFallback className="rounded-lg">{initials(user.name)}</AvatarFallback>
                                    </Avatar>
                                    <div className="grid flex-1 text-left text-sm leading-tight">
                                        <span className="truncate font-medium">{user.name}</span>
                                        <span className="truncate text-xs">{user.email}</span>
                                    </div>
                                </div>
                            </MenuGroupLabel>
                        </MenuGroup>
                        <MenuGroup>
                            <MenuItem value="account" onClick={() => navigate(paths.profile)}>
                                <SealCheckIcon />
                                {t("userMenu.account")}
                            </MenuItem>
                            <MenuItem value="notifications" onClick={() => navigate(paths.profileApp)}>
                                <BellIcon />
                                {t("userMenu.notifications")}
                            </MenuItem>
                        </MenuGroup>
                        {/* In the header on wider screens. */}
                        {isMobile ? (
                            <>
                                <MenuSeparator />
                                <MenuItem value="theme" onClick={toggleTheme}>
                                    {theme === "dark" ? <SunIcon /> : <MoonStarsIcon />}
                                    {theme === "dark" ? t("theme.light") : t("theme.dark")}
                                </MenuItem>
                                <MenuSeparator />
                                <LanguageAccordion />
                            </>
                        ) : null}
                        <MenuSeparator />
                        <MenuItem value="logout" onClick={logout}>
                            <SignOutIcon />
                            {t("userMenu.logOut")}
                        </MenuItem>
                    </MenuContent>
                </Menu>
            </SidebarMenuItem>
        </SidebarMenu>
    )
}
