import {useQuery} from "@tanstack/react-query";
import {useTranslation} from "react-i18next";
import {useCompanyFormatters} from "@/features/auth/hooks/use-company-formatters.ts";
import {getUnitPriceHistory, priceChangePercent} from "@/features/units/api/unit-price-requests.api.ts";

/**
 * G10: the unit's list prices over time, newest first, with who changed
 * them and why. The price on a past date is the newest change before it.
 */
export function UnitPriceHistory({unitId}: {unitId: string}) {
    const {t} = useTranslation("units");
    const {formatCurrency, formatDate} = useCompanyFormatters();
    const history = useQuery({
        queryKey: ["unit-price-history", unitId],
        queryFn: () => getUnitPriceHistory(unitId),
    });
    const entries = history.data ?? [];

    if (history.isLoading || entries.length === 0) return null;

    return (
        <section className="space-y-3">
            <h3 className="text-sm font-semibold">{t("priceHistory.title")}</h3>
            <ol className="space-y-2">
                {entries.map((entry) => {
                    const pct = priceChangePercent(entry.fromPrice, entry.toPrice);
                    const by = entry.requestedBy?.fullName ?? "—";
                    const approver = entry.decidedBy && entry.decidedBy.id !== entry.requestedBy?.id
                        ? entry.decidedBy.fullName
                        : null;
                    return (
                        <li key={entry.id} className="rounded-lg border px-3 py-2 text-sm">
                            <div className="flex items-baseline justify-between gap-3">
                                <span className="tabular-nums">
                                    <span className="text-muted-foreground line-through">{formatCurrency(entry.fromPrice)}</span>
                                    {" → "}
                                    <span className="font-medium">{formatCurrency(entry.toPrice)}</span>
                                    <span className={`ms-1.5 text-xs ${pct < 0 ? "text-destructive" : "text-muted-foreground"}`}>
                                        {pct > 0 ? "+" : ""}{pct}%
                                    </span>
                                </span>
                                <span className="text-muted-foreground shrink-0 text-xs">{formatDate(entry.effectiveAt)}</span>
                            </div>
                            <p className="text-muted-foreground text-xs">
                                {approver ? t("priceHistory.byWithApprover", {name: by, approver}) : t("priceHistory.by", {name: by})}
                                {entry.batchId ? ` · ${t("priceHistory.bulk")}` : ""}
                            </p>
                            {entry.note ? <p className="text-muted-foreground text-xs italic">{entry.note}</p> : null}
                        </li>
                    );
                })}
            </ol>
        </section>
    );
}
