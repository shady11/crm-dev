import type {ReactNode} from "react";
import type {Icon as PhosphorIcon} from "@phosphor-icons/react";
import {Link} from "react-router-dom";
import {Card, CardContent} from "@/components/ui/card.tsx";

interface KpiCardProps {
    icon: PhosphorIcon;
    label: string;
    value: string;
    accent: string;
    subtext?: ReactNode;
    /** Where the number leads, e.g. the list it counts. */
    to?: string;
}

/**
 * One headline number. Its title, number and note sit on rows shared with the
 * other cards beside it (subgrid), so the numbers stay level when one title
 * wraps onto a second line. Place it directly in a grid.
 */
export function KpiCard({ icon: Icon, label, value, accent, subtext, to }: KpiCardProps) {
    const rows = `grid grid-rows-subgrid gap-y-0 ${subtext ? "row-span-3" : "row-span-2"}`;
    const card = (
        <Card className={`${rows} border max-sm:[--space:--spacing(4)] ${to ? "transition-colors hover:bg-secondary/40" : ""}`}>
            <CardContent className={rows}>
                <div className="flex items-center justify-between gap-3">
                    <p className="min-w-0 text-xs text-muted-foreground sm:text-sm">{label}</p>
                    <div className={`icon-tile flex size-7 shrink-0 items-center justify-center ${accent}`}>
                        <Icon size={16} />
                    </div>
                </div>
                {/* One line and one size always, so a count and a long amount ("1,234,567 KGS") line up. */}
                <p className="mt-1.5 text-2xl font-semibold tracking-tight whitespace-nowrap tabular-nums">{value}</p>
                {subtext ? <div className="mt-1 text-xs text-muted-foreground">{subtext}</div> : null}
            </CardContent>
        </Card>
    );

    return to ? <Link to={to} className={`${rows} rounded-2xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none`}>{card}</Link> : card;
}
