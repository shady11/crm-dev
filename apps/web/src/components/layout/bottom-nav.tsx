import {Link, useLocation} from "react-router-dom";
import {useTranslation} from "react-i18next";
import type {Icon as PhosphorIcon} from "@phosphor-icons/react";
import {ListIcon} from "@/components/ui/line-icons.tsx";
import {useSidebar} from "@/components/ui/sidebar.tsx";
import {canAccess} from "@/features/auth/access.ts";
import {useAuth} from "@/features/auth/hooks/use-auth.ts";
import {isPathActive, NAV_ITEMS} from "@/components/layout/nav-items.ts";
import {cn} from "@/lib/utils";

/**
 * The pages worth a place in the bar, most used first. Everyone gets the
 * first four they can open: a sales manager the dashboard, leads, tasks and
 * deals; finance payments instead of leads.
 */
const PRIORITY = [
    "/dashboard", "/leads", "/tasks", "/deals", "/payments", "/projects", "/clients",
    // The platform operator, who has none of the above.
    "/super-admin-dashboard", "/companies", "/plans", "/audit-log",
];
const PAGES = 4;

/** Phone screens: the main pages within thumb's reach, the rest behind Menu. */
export function BottomNav() {
    const {t} = useTranslation("common");
    const {user} = useAuth();
    const {pathname} = useLocation();
    const {openMobile, setOpenMobile} = useSidebar();

    const items = PRIORITY
        .flatMap((url) => NAV_ITEMS.find((item) => item.url === url) ?? [])
        .filter((item) => canAccess(user, item.feature))
        .slice(0, PAGES);
    const current = items.find((item) => isPathActive(pathname, item.url));

    return (
        <nav
            aria-label={t("nav.quickNavigation")}
            className="flex shrink-0 border-t border-panel-border bg-background pb-[env(safe-area-inset-bottom,0px)] md:hidden print:hidden"
        >
            {items.map((item) => (
                <Link
                    key={item.url}
                    to={item.url}
                    aria-current={item === current ? "page" : undefined}
                    className={itemClass}
                >
                    <ItemContent icon={item.icon} label={t(item.titleKey)} active={item === current} />
                </Link>
            ))}
            {/* Lit on every page that isn't in the bar: it was opened from here. */}
            <button
                type="button"
                aria-haspopup="dialog"
                aria-expanded={openMobile}
                onClick={() => setOpenMobile(true)}
                className={itemClass}
            >
                <ItemContent icon={ListIcon} label={t("nav.menu")} active={!current} />
            </button>
        </nav>
    );
}

const itemClass =
    "group flex h-14 min-w-0 flex-1 touch-manipulation flex-col items-center justify-center gap-0.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

function ItemContent({icon: Icon, label, active}: {icon: PhosphorIcon; label: string; active: boolean}) {
    return (
        <>
            <span className={cn(
                "flex h-6 w-11 items-center justify-center rounded-full transition-colors motion-reduce:transition-none",
                active ? "bg-primary text-primary-foreground" : "text-muted-foreground group-active:bg-accent",
            )}>
                <Icon className="size-5" />
            </span>
            <span className={cn(
                "max-w-full truncate text-[0.65rem] leading-tight tracking-tight",
                active ? "font-semibold text-foreground" : "font-medium text-muted-foreground",
            )}>
                {label}
            </span>
        </>
    );
}
