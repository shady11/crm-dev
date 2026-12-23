import {useState} from "react";
import {Link} from "react-router-dom";
import {PencilSimpleIcon, PhoneIcon, UserPlusIcon, UsersThreeIcon, WarningCircleIcon} from "@phosphor-icons/react";
import {XIcon} from "@/components/ui/line-icons.tsx";
import {useTranslation} from "react-i18next";
import {Badge} from "@/components/ui/badge.tsx";
import {Button} from "@/components/ui/button.tsx";
import {Card} from "@/components/ui/card.tsx";
import {Checkbox} from "@/components/ui/checkbox.tsx";
import {Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader} from "@/components/ui/dialog.tsx";
import {Input} from "@/components/ui/input.tsx";
import {ClientSearch} from "@/features/clients/components/client-search.tsx";
import type {DealDetails} from "@/features/deals/api/deals.api.ts";
import type {DealActions} from "@/features/deals/hooks/use-deal-actions.ts";
import {
    type CoBuyerDraft,
    coBuyersError,
    coBuyersPayload,
    equalShares,
    mainBuyerShare,
} from "@/features/deals/utils/co-buyers.ts";
import {paths} from "@/routes/paths.ts";

const MAX_CO_BUYERS = 4;

interface DealCoBuyersCardProps {
    deal: DealDetails;
    /** Set while buyers can still change (a reserved deal, deals.manage). */
    onEdit?: () => void;
}

/**
 * Co-buyers named on the contract next to the client: a spouse, relatives,
 * partners. Shown only when there are some, or when they can be added.
 */
export function DealCoBuyersCard({deal, onEdit}: DealCoBuyersCardProps) {
    const {t} = useTranslation("deals");
    const coBuyers = deal.coBuyers ?? [];
    if (coBuyers.length === 0 && !onEdit) return null;
    const shared = coBuyers.some((b) => b.sharePercent != null);
    const mainShare = shared
        ? Math.round((100 - coBuyers.reduce((sum, b) => sum + (b.sharePercent ?? 0), 0)) * 100) / 100
        : null;

    return (
        <Card className="gap-0 py-0">
            <div className="flex min-h-14 items-center justify-between gap-2 border-b px-5 py-3">
                <div className="flex items-center gap-2.5">
                    <span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
                        <UsersThreeIcon className="size-4" />
                    </span>
                    <h3 className="text-sm font-semibold">{t("coBuyers.title")}</h3>
                </div>
                {onEdit && (
                    <Button variant="ghost" size="xs" onClick={onEdit}>
                        {coBuyers.length > 0 ? <PencilSimpleIcon className="size-3" /> : <UserPlusIcon className="size-3" />}
                        {t(coBuyers.length > 0 ? "coBuyers.edit" : "coBuyers.add")}
                    </Button>
                )}
            </div>
            <div className="flex flex-col gap-3 px-5 py-4">
                {coBuyers.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t("coBuyers.empty")}</p>
                ) : (
                    <>
                        <p className="text-xs text-muted-foreground">
                            {shared
                                ? t("coBuyers.sharedSummary", {name: deal.client.fullName, share: mainShare})
                                : t("coBuyers.jointSummary")}
                        </p>
                        <ul className="flex flex-col divide-y">
                            {coBuyers.map((buyer) => {
                                const hasId = !!buyer.client.passport?.trim() && !!buyer.client.pin?.trim();
                                return (
                                    <li key={buyer.id} className="flex items-start justify-between gap-3 py-2.5 text-sm first:pt-0 last:pb-0">
                                        <div className="min-w-0">
                                            <Link to={paths.clients.detail(buyer.client.id)} className="font-medium hover:underline">
                                                {buyer.client.fullName}
                                            </Link>
                                            <a href={`tel:${buyer.client.phone}`} className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
                                                <PhoneIcon size={12} />
                                                {buyer.client.phone}
                                            </a>
                                            {!hasId && deal.status === "RESERVED" && (
                                                <p className="mt-1 flex items-start gap-1 text-xs text-warning-foreground">
                                                    <WarningCircleIcon className="mt-px size-3 shrink-0 text-warning" />
                                                    {t("coBuyers.idMissing")}
                                                </p>
                                            )}
                                        </div>
                                        {buyer.sharePercent != null && (
                                            <Badge variant="secondary" className="shrink-0 tabular-nums">{buyer.sharePercent}%</Badge>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                    </>
                )}
            </div>
        </Card>
    );
}

interface CoBuyersDialogProps {
    deal: DealDetails;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    saveCoBuyers: DealActions["saveCoBuyers"];
}

/** Mount with a fresh key per opening, so the rows start from the deal. */
export function CoBuyersDialog({deal, open, onOpenChange, saveCoBuyers}: CoBuyersDialogProps) {
    const {t} = useTranslation("deals");
    const initial = deal.coBuyers ?? [];
    const [rows, setRows] = useState<CoBuyerDraft[]>(() =>
        initial.map((b) => ({
            clientId: b.client.id,
            fullName: b.client.fullName,
            share: b.sharePercent == null ? "" : String(b.sharePercent),
        })),
    );
    const [shared, setShared] = useState(() => initial.some((b) => b.sharePercent != null));
    const error = coBuyersError(rows, shared);
    const mainShare = shared ? mainBuyerShare(rows) : null;
    const taken = new Set([deal.client.id, ...rows.map((r) => r.clientId)]);

    const setShare = (clientId: string, share: string) =>
        setRows((current) => current.map((r) => (r.clientId === clientId ? {...r, share} : r)));

    return (
        <Dialog open={open} onOpenChange={(details) => onOpenChange(details.open)}>
            <DialogContent size="md">
                <DialogHeader title={t("coBuyers.dialogTitle")} description={t("coBuyers.dialogDescription")} />
                <DialogBody className="flex flex-col gap-4">
                    <div className="flex flex-col divide-y rounded-lg border">
                        <div className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
                            <div className="min-w-0">
                                <p className="font-medium">{deal.client.fullName}</p>
                                <p className="text-xs text-muted-foreground">{t("coBuyers.mainBuyer")}</p>
                            </div>
                            {shared && (
                                <span className={`shrink-0 tabular-nums ${error === "sharesTooHigh" ? "text-destructive" : "text-muted-foreground"}`}>
                                    {mainShare == null ? "—" : `${mainShare}%`}
                                </span>
                            )}
                        </div>
                        {rows.map((row) => (
                            <div key={row.clientId} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                                <p className="min-w-0 truncate font-medium">{row.fullName}</p>
                                <div className="flex shrink-0 items-center gap-2">
                                    {shared && (
                                        <div className="flex items-center gap-1">
                                            <Input
                                                className="h-8 w-20 text-right tabular-nums"
                                                inputMode="decimal"
                                                aria-label={t("coBuyers.share")}
                                                value={row.share}
                                                onChange={(e) => setShare(row.clientId, e.target.value)}
                                            />
                                            <span className="text-muted-foreground">%</span>
                                        </div>
                                    )}
                                    <Button
                                        variant="ghost"
                                        size="icon-sm"
                                        aria-label={t("coBuyers.remove")}
                                        onClick={() => setRows((current) => current.filter((r) => r.clientId !== row.clientId))}
                                    >
                                        <XIcon className="size-4" />
                                    </Button>
                                </div>
                            </div>
                        ))}
                    </div>

                    {rows.length > 0 && (
                        <label className="flex items-start gap-2 text-sm">
                            <Checkbox
                                className="mt-0.5"
                                checked={shared}
                                onCheckedChange={({checked}) => {
                                    const on = checked === true;
                                    setShared(on);
                                    if (on && rows.every((r) => r.share.trim() === "")) setRows(equalShares(rows));
                                }}
                            />
                            <span>
                                <span className="font-medium">{t("coBuyers.sharedLabel")}</span>
                                <span className="block text-xs text-muted-foreground">
                                    {t(shared ? "coBuyers.sharedHint" : "coBuyers.jointHint")}
                                </span>
                            </span>
                        </label>
                    )}
                    {error && <p className="text-sm text-destructive">{t(`coBuyers.errors.${error}`)}</p>}

                    {rows.length < MAX_CO_BUYERS ? (
                        <div className="flex flex-col gap-2">
                            <p className="text-sm font-medium">{t("coBuyers.addTitle")}</p>
                            <ClientSearch
                                onSelect={(client) => {
                                    if (taken.has(client.id)) return;
                                    setRows((current) => [...current, {clientId: client.id, fullName: client.fullName, share: ""}]);
                                }}
                            />
                        </div>
                    ) : (
                        <p className="text-sm text-muted-foreground">{t("coBuyers.limit", {count: MAX_CO_BUYERS})}</p>
                    )}
                </DialogBody>
                <DialogFooter>
                    <Button variant="secondary" onClick={() => onOpenChange(false)}>{t("detailsPage.back")}</Button>
                    <Button
                        disabled={error !== null || saveCoBuyers.isPending}
                        isLoading={saveCoBuyers.isPending}
                        onClick={() => saveCoBuyers.mutate(coBuyersPayload(rows, shared), {onSuccess: () => onOpenChange(false)})}
                    >
                        {t("coBuyers.save")}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
