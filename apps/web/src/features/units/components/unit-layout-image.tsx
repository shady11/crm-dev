import {ImageIcon} from "@phosphor-icons/react";
import {useTranslation} from "react-i18next";
import {Skeleton} from "@/components/ui/skeleton.tsx";
import {useLayoutImageUrl} from "@/features/units/layouts/use-layouts.ts";
import {cn} from "@/lib/utils";

type Props = {
    layout: { id: string; name: string; hasImage?: boolean };
    className?: string;
};

/** A layout's plan, opened full size in a new tab on click. */
export function UnitLayoutImage({layout, className}: Props) {
    const {t} = useTranslation("units");
    const {url, isLoading} = useLayoutImageUrl(layout.hasImage ? layout.id : null);

    if (!layout.hasImage) {
        return (
            <div className={cn("flex items-center gap-2 rounded-lg border border-dashed p-4 text-sm text-muted-foreground", className)}>
                <ImageIcon className="size-4" />
                {t("details.layoutNoImage", {name: layout.name})}
            </div>
        );
    }
    if (isLoading || !url) return <Skeleton className={cn("aspect-[4/3] w-full rounded-lg", className)} />;

    return (
        <a href={url} target="_blank" rel="noopener noreferrer" className={cn("block", className)} title={t("details.openPlan")}>
            <img
                src={url}
                alt={t("details.layoutAlt", {name: layout.name})}
                className="max-h-80 w-full rounded-lg border bg-white object-contain p-2"
            />
        </a>
    );
}
