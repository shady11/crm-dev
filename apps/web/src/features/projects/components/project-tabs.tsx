import {useEffect, useRef} from "react";
import {NavLink, useLocation} from "react-router-dom";
import {cn} from "@/lib/utils";
import {useTranslation} from "react-i18next";
import {useAuth} from "@/features/auth/hooks/use-auth.ts";
import {hasPermission} from "@/features/auth/access.ts";
import {ScrollArea} from "@/components/ui/scroll-area";

export function ProjectTabs() {
    const { t } = useTranslation("common");
    const { user } = useAuth();
    const { pathname } = useLocation();
    const navRef = useRef<HTMLElement>(null);

    const tabs = [
        { label: t("nav.overview"), to: "overview" },
        // Editing blocks, floors and units; the chessboard is the read view.
        ...(hasPermission(user, "inventory.manage") ? [{ label: t("nav.builder"), to: "builder" }] : []),
        { label: t("nav.chessboard"), to: "chessboard" },
        // Sales figures need the same permission the dashboard does.
        ...(hasPermission(user, "dashboard.view") ? [{ label: t("nav.analytics"), to: "analytics" }] : []),
        // "sales" is routed but still a "coming soon" placeholder, so it stays out of the tabs until it exists.
    ];

    // On a phone the strip scrolls sideways; keep the open tab in view.
    useEffect(() => {
        navRef.current?.querySelector<HTMLElement>("[aria-current=page]")?.scrollIntoView({block: "nearest", inline: "nearest"});
    }, [pathname]);

    return (
        // Same look as the page-level tabs elsewhere: a track with the
        // active tab on a white pill. Too wide for a phone in some languages,
        // so it scrolls sideways there, in ScrollArea like the chessboard.
        <ScrollArea className="max-w-full">
            <nav ref={navRef} className="seg-surface inline-flex gap-1 rounded-[8px] p-[4px] max-sm:h-8">
                {tabs.map((tab) => (
                    <NavLink
                        key={tab.to}
                        to={tab.to}
                        // The chessboard tab stays lit inside its block and entrance pages.
                        end={tab.to !== "chessboard"}
                        className={({ isActive }) =>
                            cn(
                                "inline-flex h-full shrink-0 items-center rounded-[6px] px-3 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors sm:h-9 sm:px-4",
                                "hover:text-foreground",
                                isActive && "seg-thumb text-foreground"
                            )
                        }
                    >
                        {tab.label}
                    </NavLink>
                ))}
            </nav>
        </ScrollArea>
    );
}
