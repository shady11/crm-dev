"use client"

import {Avatar, AvatarFallback, AvatarImage,} from "@/components/ui/avatar.tsx"
import {SidebarMenu, SidebarMenuButton, SidebarMenuItem,} from "@/components/ui/sidebar.tsx"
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
import {BadgeCheck, Bell, ChevronsUpDown, LogOut} from "lucide-react";
import {disconnectNotificationsSocket} from "@/lib/socket.ts";
import {useTranslation} from "react-i18next";
import {paths} from "@/routes/paths.ts";
import {initials} from "@/features/users/utils/format.ts";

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
    const queryClient = useQueryClient();

    const logout = () => {
        disconnectNotificationsSocket();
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
                            // Card look so the account sits apart from the nav
                            // above; dropped when collapsed to an icon, where a
                            // bordered 32px box around the avatar looks off.
                            className="rounded-xl border border-sidebar-border bg-card shadow-sm hover:bg-sidebar-accent data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground group-data-[collapsible=icon]:border-transparent group-data-[collapsible=icon]:bg-transparent group-data-[collapsible=icon]:shadow-none"
                        >
                            <Avatar className="h-8 w-8 rounded-lg bg-transparent after:border-sidebar-border after:mix-blend-normal">
                                <AvatarImage src={user.avatar} alt={user.name} />
                                <AvatarFallback className="rounded-lg bg-sidebar-accent text-sidebar-accent-foreground">{initials(user.name)}</AvatarFallback>
                            </Avatar>
                            <div className="grid flex-1 text-left text-sm leading-tight group-data-[collapsible=icon]:hidden">
                                <span className="truncate font-medium">{user.name}</span>
                                <span className="truncate text-xs">{user.email}</span>
                            </div>
                            <ChevronsUpDown className="ml-auto size-4 group-data-[collapsible=icon]:hidden" />
                        </SidebarMenuButton>
                    </MenuTrigger>
                    <MenuContent
                        className="w-(--radix-dropdown-menu-trigger-width) min-w-56 rounded-lg"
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
                                <BadgeCheck />
                                {t("userMenu.account")}
                            </MenuItem>
                            <MenuItem value="notifications">
                                <Bell />
                                {t("userMenu.notifications")}
                            </MenuItem>
                        </MenuGroup>
                        <MenuSeparator />
                        <MenuItem value="logout" onClick={logout}>
                            <LogOut />
                            {t("userMenu.logOut")}
                        </MenuItem>
                    </MenuContent>
                </Menu>
            </SidebarMenuItem>
        </SidebarMenu>
    )
}
