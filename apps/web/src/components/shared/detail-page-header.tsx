import type {ReactNode} from "react";
import {Link} from "react-router-dom";
import {ArrowLeftIcon} from "@/components/ui/line-icons.tsx";
import {useTranslation} from "react-i18next";
import {Button} from "@/components/ui/button.tsx";

interface DetailPageHeaderProps {
    /** Where Back goes: the list this record belongs to. */
    backTo: string;
    title: ReactNode;
    /** Under the title: the status badge, and any one-line details. */
    meta?: ReactNode;
    /** On the right; wraps under the title when there isn't room. */
    actions?: ReactNode;
}

/**
 * The header of every detail page (project, company, branch, deal,
 * client): the title with its status under it, and the actions on the
 * right, led on desktop by "← Back". Phones have no Back button; the
 * header breadcrumb and the browser's back already do that job.
 */
export function DetailPageHeader({backTo, title, meta, actions}: DetailPageHeaderProps) {
    const {t} = useTranslation("common");

    return (
        <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1 basis-48 space-y-1">
                <h1 className="text-2xl font-bold tracking-tight break-words">{title}</h1>
                {meta}
            </div>
            <div className="flex flex-wrap items-center gap-2">
                <Button asChild variant="ghost" className="hidden md:inline-flex">
                    <Link to={backTo}>
                        <ArrowLeftIcon className="size-3" />
                        {t("actions.back")}
                    </Link>
                </Button>
                {actions}
            </div>
        </div>
    );
}
