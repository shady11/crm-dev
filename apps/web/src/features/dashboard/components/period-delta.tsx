import {ArrowDownRightIcon, ArrowUpRightIcon} from "@/components/ui/line-icons.tsx";
import {Badge} from "@/components/ui/badge.tsx";
import {useTranslation} from "react-i18next";

/**
 * How a number moved against the same stretch of the previous period:
 * a green or red percentage, or "new" when there was nothing to compare with.
 */
export function PeriodDelta({current, previous}: {current: number; previous: number}) {
    const {t} = useTranslation("dashboard");

    if (previous === 0) {
        return current > 0
            ? <Badge variant="info">{t("compare.new")}</Badge>
            : <Badge variant="secondary">{t("compare.noChange")}</Badge>;
    }

    const change = Math.round(((current - previous) / previous) * 100);
    if (change === 0) return <Badge variant="secondary">{t("compare.noChange")}</Badge>;

    const up = change > 0;
    return (
        <Badge variant={up ? "success" : "destructive"}>
            {up ? <ArrowUpRightIcon /> : <ArrowDownRightIcon />}
            {`${up ? "+" : ""}${change}%`}
        </Badge>
    );
}
