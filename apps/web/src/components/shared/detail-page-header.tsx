import type {ReactNode} from "react";
import {Link} from "react-router-dom";
import {ArrowLeft} from "lucide-react";
import {useTranslation} from "react-i18next";
import {Button} from "@/components/ui/button.tsx";

interface DetailPageHeaderProps {
    /** Where ← goes: the list this record belongs to. */
    backTo: string;
    title: ReactNode;
    /** Under the title: the status badge, and any one-line details. */
    meta?: ReactNode;
    /** Between ← and the title, e.g. the client's avatar. */
    leading?: ReactNode;
    /** On the right; wraps under the title when there isn't room. */
    actions?: ReactNode;
}

/**
 * The header of every detail page (project, company, branch, deal,
 * client): ← back at the start, the same size as the ⋮ menu button, then
 * the title with its status under it, and the actions on the right.
 */
export function DetailPageHeader({backTo, title, meta, leading, actions}: DetailPageHeaderProps) {
    const {t} = useTranslation("common");

    return (
        <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-1 basis-48 items-center gap-3">
                <Button asChild variant="outline" size="icon-sm" className="shrink-0">
                    <Link to={backTo} aria-label={t("actions.back")}>
                        <ArrowLeft className="size-4" />
                    </Link>
                </Button>
                {leading}
                <div className="min-w-0 space-y-1">
                    <h1 className="text-2xl font-bold tracking-tight break-words">{title}</h1>
                    {meta}
                </div>
            </div>
            {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
    );
}
