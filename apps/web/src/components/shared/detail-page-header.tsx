import type {ReactNode} from "react";
import {Link} from "react-router-dom";
import {ArrowLeft} from "lucide-react";
import {useTranslation} from "react-i18next";
import {Button} from "@/components/ui/button.tsx";

interface DetailPageHeaderProps {
    /** Where Back goes: the list this record belongs to. */
    backTo: string;
    title: ReactNode;
    /** Under the title: the status badge, and any one-line details. */
    meta?: ReactNode;
    /** Before the title, e.g. the client's avatar. */
    leading?: ReactNode;
    /** On the right; wraps under the title when there isn't room. */
    actions?: ReactNode;
}

/**
 * The header of every detail page (project, company, branch, deal,
 * client): the title with its status under it, and the actions on the
 * right, led on desktop by "← Back". Phones have no Back button; the
 * header breadcrumb and the browser's back already do that job.
 */
export function DetailPageHeader({backTo, title, meta, leading, actions}: DetailPageHeaderProps) {
    const {t} = useTranslation("common");

    return (
        <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-1 basis-48 items-center gap-3">
                {leading}
                <div className="min-w-0 space-y-1">
                    <h1 className="text-2xl font-bold tracking-tight break-words">{title}</h1>
                    {meta}
                </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
                <Button asChild variant="ghost" className="hidden md:inline-flex">
                    <Link to={backTo}>
                        <ArrowLeft className="size-3" />
                        {t("actions.back")}
                    </Link>
                </Button>
                {actions}
            </div>
        </div>
    );
}
