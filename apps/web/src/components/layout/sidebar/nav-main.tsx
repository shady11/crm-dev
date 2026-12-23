"use client"

import {Collapsible, CollapsibleContent, CollapsibleTrigger,} from "@/components/ui/collapsible.tsx"
import {
    SidebarGroup,
    SidebarGroupLabel,
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
    SidebarMenuSub,
    SidebarMenuSubButton,
    SidebarMenuSubItem,
} from "@/components/ui/sidebar.tsx"
import {type Icon as PhosphorIcon} from "@phosphor-icons/react";
import {CaretRightIcon} from "@/components/ui/line-icons.tsx";
import {Link, useLocation} from "react-router-dom";

// A nav item is active on its own page and on any page nested under it
// (e.g. /projects/:id highlights «Projects»).
function isPathActive(pathname: string, url: string) {
    return pathname === url || pathname.startsWith(`${url}/`);
}

export function NavMain({
                            label,
                            items,
                        }: {
    label?: string
    items: {
        title: string
        url: string
        feature?: string
        icon?: PhosphorIcon
        isActive?: boolean
        items?: {
            title: string
            url: string
        }[]
    }[]
}) {
    const { pathname } = useLocation();

    return (
        <SidebarGroup className="py-0.5">
            {label && (
                <SidebarGroupLabel className="mt-1 h-6 text-[0.68rem] font-semibold uppercase tracking-[0.08em] text-sidebar-foreground/55">
                    {label}
                </SidebarGroupLabel>
            )}
            <SidebarMenu>
                {items.map((item) =>
                    item.items?.length ? (
                        <Collapsible
                            key={item.title}
                            asChild
                            defaultOpen={item.isActive ?? item.items.some((subItem) => isPathActive(pathname, subItem.url))}
                            className="group/collapsible"
                        >
                            <SidebarMenuItem>
                                <CollapsibleTrigger asChild>
                                    <SidebarMenuButton className="h-9.5" tooltip={item.title}>
                                        {item.icon && <item.icon />}
                                        <span className="group-data-[collapsible=icon]:hidden">{item.title}</span>
                                        {item.items?.length && <CaretRightIcon className="ml-auto transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90 group-data-[collapsible=icon]:hidden"/>}
                                    </SidebarMenuButton>
                                </CollapsibleTrigger>
                                <CollapsibleContent>
                                    <SidebarMenuSub>
                                        {item.items?.map((subItem) => (
                                            <SidebarMenuSubItem key={subItem.title}>
                                                <SidebarMenuSubButton asChild isActive={isPathActive(pathname, subItem.url)}>
                                                    <Link to={subItem.url}>
                                                        <span className="font-medium">{subItem.title}</span>
                                                    </Link>
                                                </SidebarMenuSubButton>
                                            </SidebarMenuSubItem>
                                        ))}
                                    </SidebarMenuSub>
                                </CollapsibleContent>
                            </SidebarMenuItem>
                        </Collapsible>
                    ): (
                        <SidebarMenuItem key={item.title}>
                            <SidebarMenuButton className="h-9.5" asChild tooltip={item.title} isActive={isPathActive(pathname, item.url)}>
                                <Link to={item.url}>
                                    {item.icon && <item.icon />}
                                    <span className="font-medium group-data-[collapsible=icon]:hidden">{item.title}</span>
                                </Link>
                            </SidebarMenuButton>
                        </SidebarMenuItem>
                    )
                )}
            </SidebarMenu>
        </SidebarGroup>
    )
}
