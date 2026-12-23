import {useState} from "react";
import {Link} from "react-router-dom";
import {useMutation, useQueryClient} from "@tanstack/react-query";
import {isAxiosError} from "axios";
import {PercentIcon} from "@/components/ui/line-icons.tsx";
import {useTranslation} from "react-i18next";
import {Badge} from "@/components/ui/badge.tsx";
import {Button} from "@/components/ui/button.tsx";
import {Checkbox} from "@/components/ui/checkbox.tsx";
import {
    Dialog,
    DialogBody,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog.tsx";
import {Field, FieldLabel} from "@/components/ui/field.tsx";
import {Input} from "@/components/ui/input.tsx";
import {NativeSelect, NativeSelectOption} from "@/components/ui/native-select.tsx";
import {ScrollArea} from "@/components/ui/scroll-area.tsx";
import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from "@/components/ui/table.tsx";
import {Textarea} from "@/components/ui/textarea.tsx";
import {toast} from "@/components/ui/toast.tsx";
import {useAuth} from "@/features/auth/hooks/use-auth.ts";
import {hasPermission} from "@/features/auth/access";
import {useCompanyFormatters} from "@/features/auth/hooks/use-company-formatters.ts";
import {
    priceChangePercent,
    REPRICE_MODES,
    REPRICE_ROUNDING_STEPS,
    repriceUnits,
    type RepriceMode,
    type RepricePayload,
    type RepriceResult,
} from "@/features/units/api/unit-price-requests.api.ts";
import {UNIT_TYPE_LABEL_KEYS, UNIT_TYPE_VALUES} from "@/features/units/types/unit.types.ts";
import {EMPTY_REPRICE_FORM, parseRooms, type RepriceForm, toRepricePayload} from "@/features/units/utils/reprice-form.ts";
import {paths} from "@/routes/paths.ts";

type Props = {
    projectId: string;
    blocks: {id: string; name: string}[];
};

function errorMessage(error: unknown): string | null {
    if (!isAxiosError<{message?: string | string[]}>(error)) return null;
    const message = error.response?.data?.message;
    return Array.isArray(message) ? message.join("; ") : message ?? null;
}

/**
 * G10: changes the list price of many units at once, e.g. +5% on floors
 * 10–16 of block A after a construction milestone. The new prices are shown
 * first and applied only on confirm; without units.approve_price they wait
 * for approval as one repricing. Units under a deal keep their price.
 */
export function RepriceUnitsButton({projectId, blocks}: Props) {
    const {t} = useTranslation("units");
    const {user} = useAuth();
    const queryClient = useQueryClient();
    const {formatCurrency, formatArea} = useCompanyFormatters();
    const [open, setOpen] = useState(false);
    const [form, setForm] = useState<RepriceForm>(EMPTY_REPRICE_FORM);
    const [preview, setPreview] = useState<RepriceResult | null>(null);

    const payload = toRepricePayload(form);

    const previewMutation = useMutation({
        mutationFn: (body: RepricePayload) => repriceUnits(projectId, body, true),
        onSuccess: setPreview,
        onError: (error) => toast.error({title: t("reprice.errorTitle"), description: errorMessage(error) ?? t("common:errors.tryAgain")}),
    });

    const applyMutation = useMutation({
        mutationFn: (body: RepricePayload) => repriceUnits(projectId, body, false),
        onSuccess: async (result) => {
            await Promise.all([
                queryClient.invalidateQueries({queryKey: ["project-tree", projectId]}),
                queryClient.invalidateQueries({queryKey: ["project-chessboard", projectId]}),
                queryClient.invalidateQueries({queryKey: ["unit"]}),
                queryClient.invalidateQueries({queryKey: ["unit-price-history"]}),
                queryClient.invalidateQueries({queryKey: ["unit-price-requests"]}),
                queryClient.invalidateQueries({queryKey: ["dashboard"]}),
            ]);
            const {applied, requested} = result.summary;
            toast.success({
                title: requested > 0 ? t("reprice.requestedTitle") : t("reprice.appliedTitle"),
                description: requested > 0
                    ? t("reprice.requestedDescription", {count: requested})
                    : t("reprice.appliedDescription", {count: applied}),
            });
            close();
        },
        onError: (error) => toast.error({title: t("reprice.errorTitle"), description: errorMessage(error) ?? t("common:errors.tryAgain")}),
    });

    if (!hasPermission(user, "units.edit_price")) return null;
    const canApprove = hasPermission(user, "units.approve_price");

    function close() {
        setOpen(false);
        setPreview(null);
        setForm(EMPTY_REPRICE_FORM);
    }

    const update = (patch: Partial<RepriceForm>) => {
        setForm((current) => ({...current, ...patch}));
        // Any change makes the shown prices stale.
        setPreview(null);
    };
    const toggle = <T,>(list: T[], value: T, checked: boolean) =>
        checked ? [...list, value] : list.filter((item) => item !== value);

    const valueSuffix = form.mode === "PERCENT" ? "%" : form.mode === "AMOUNT" ? "" : `/${t("reprice.sqm")}`;

    return (
        <>
            <Button variant="outline" onClick={() => setOpen(true)}>
                <PercentIcon />
                {t("reprice.trigger")}
            </Button>

            <Dialog open={open} onOpenChange={({open: next}) => !next && close()}>
                <DialogContent className="sm:max-w-3xl">
                    <DialogHeader>
                        <DialogTitle>{t("reprice.title")}</DialogTitle>
                        <DialogDescription>
                            {t("reprice.description")} {canApprove ? t("reprice.rule.applied") : t("reprice.rule.needsApproval")}
                        </DialogDescription>
                    </DialogHeader>

                    <DialogBody className="space-y-5">
                        <section className="space-y-3">
                            <h3 className="text-sm font-medium">{t("reprice.whichUnits")}</h3>
                            {blocks.length > 0 && (
                                <div className="space-y-1.5">
                                    <p className="text-muted-foreground text-xs">{t("reprice.blocks")}</p>
                                    <div className="flex flex-wrap gap-x-4 gap-y-2">
                                        {blocks.map((block) => (
                                            <label key={block.id} className="flex items-center gap-2 text-sm">
                                                <Checkbox
                                                    checked={form.blockIds.includes(block.id)}
                                                    onCheckedChange={({checked}) =>
                                                        update({blockIds: toggle(form.blockIds, block.id, checked === true)})}
                                                />
                                                {block.name}
                                            </label>
                                        ))}
                                    </div>
                                </div>
                            )}
                            <div className="space-y-1.5">
                                <p className="text-muted-foreground text-xs">{t("reprice.types")}</p>
                                <div className="flex flex-wrap gap-x-4 gap-y-2">
                                    {UNIT_TYPE_VALUES.map((type) => (
                                        <label key={type} className="flex items-center gap-2 text-sm">
                                            <Checkbox
                                                checked={form.types.includes(type)}
                                                onCheckedChange={({checked}) => update({types: toggle(form.types, type, checked === true)})}
                                            />
                                            {t(UNIT_TYPE_LABEL_KEYS[type])}
                                        </label>
                                    ))}
                                </div>
                            </div>
                            <div className="grid gap-3 sm:grid-cols-3">
                                <Field>
                                    <FieldLabel>{t("reprice.floorFrom")}</FieldLabel>
                                    <Input inputMode="numeric" value={form.floorFrom} onChange={(e) => update({floorFrom: e.target.value.trim()})} />
                                </Field>
                                <Field>
                                    <FieldLabel>{t("reprice.floorTo")}</FieldLabel>
                                    <Input inputMode="numeric" value={form.floorTo} onChange={(e) => update({floorTo: e.target.value.trim()})} />
                                </Field>
                                <Field invalid={parseRooms(form.rooms) === null}>
                                    <FieldLabel>{t("reprice.rooms")}</FieldLabel>
                                    <Input placeholder={t("reprice.roomsPlaceholder")} value={form.rooms} onChange={(e) => update({rooms: e.target.value})} />
                                </Field>
                            </div>
                            <p className="text-muted-foreground text-xs">{t("reprice.filtersHint")}</p>
                        </section>

                        <section className="space-y-3">
                            <h3 className="text-sm font-medium">{t("reprice.howToChange")}</h3>
                            <div className="grid gap-3 sm:grid-cols-3">
                                <Field>
                                    <FieldLabel>{t("reprice.mode")}</FieldLabel>
                                    <NativeSelect value={form.mode} onChange={(e) => update({mode: e.target.value as RepriceMode})}>
                                        {REPRICE_MODES.map((mode) => (
                                            <NativeSelectOption key={mode} value={mode}>{t(`reprice.modes.${mode}`)}</NativeSelectOption>
                                        ))}
                                    </NativeSelect>
                                </Field>
                                <Field>
                                    <FieldLabel>{t("reprice.value")}{valueSuffix ? `, ${valueSuffix}` : ""}</FieldLabel>
                                    <Input
                                        inputMode="decimal"
                                        placeholder={t(`reprice.valuePlaceholders.${form.mode}`)}
                                        value={form.value}
                                        onChange={(e) => update({value: e.target.value})}
                                    />
                                </Field>
                                <Field>
                                    <FieldLabel>{t("reprice.rounding")}</FieldLabel>
                                    <NativeSelect value={form.rounding} onChange={(e) => update({rounding: e.target.value})}>
                                        {REPRICE_ROUNDING_STEPS.map((step) => (
                                            <NativeSelectOption key={step} value={String(step)}>
                                                {step < 1 ? t("reprice.roundingCents") : t("reprice.roundingTo", {step: formatCurrency(step)})}
                                            </NativeSelectOption>
                                        ))}
                                    </NativeSelect>
                                </Field>
                            </div>
                            <p className="text-muted-foreground text-xs">{t(`reprice.modeHints.${form.mode}`)}</p>
                            <Field>
                                <FieldLabel>{t("reprice.note")}</FieldLabel>
                                <Textarea
                                    rows={2}
                                    maxLength={500}
                                    placeholder={t("reprice.notePlaceholder")}
                                    value={form.note}
                                    onChange={(e) => setForm((current) => ({...current, note: e.target.value}))}
                                />
                            </Field>
                        </section>

                        {preview && <RepricePreview result={preview} formatCurrency={formatCurrency} formatArea={formatArea} />}
                    </DialogBody>

                    <DialogFooter className="sm:justify-between">
                        <Button variant="ghost" onClick={close}>{t("reprice.cancel")}</Button>
                        {preview ? (
                            <Button
                                onClick={() => payload && applyMutation.mutate(payload)}
                                disabled={!payload || preview.summary.toChange === 0 || applyMutation.isPending}
                                isLoading={applyMutation.isPending}
                            >
                                {canApprove
                                    ? t("reprice.apply", {count: preview.summary.toChange})
                                    : t("reprice.sendForApproval", {count: preview.summary.toChange})}
                            </Button>
                        ) : (
                            <Button
                                onClick={() => payload && previewMutation.mutate(payload)}
                                disabled={!payload || previewMutation.isPending}
                                isLoading={previewMutation.isPending}
                            >
                                {t("reprice.preview")}
                            </Button>
                        )}
                    </DialogFooter>
                    {preview && !canApprove && preview.summary.toChange > 0 && (
                        <p className="text-muted-foreground px-6 pb-4 text-xs">
                            {t("reprice.approvalHint")}{" "}
                            <Link to={paths.priceChanges} className="text-foreground underline" onClick={close}>
                                {t("reprice.priceChangesLink")}
                            </Link>
                        </p>
                    )}
                </DialogContent>
            </Dialog>
        </>
    );
}

function RepricePreview({
    result,
    formatCurrency,
    formatArea,
}: {
    result: RepriceResult;
    formatCurrency: (value: number) => string;
    formatArea: (value: number) => string;
}) {
    const {t} = useTranslation("units");
    const {summary} = result;
    const delta = summary.totalAfter - summary.totalBefore;
    // Changes first, then what stays as it is and why.
    const rows = [...result.items].sort((a, b) =>
        (a.outcome === "change" ? 0 : 1) - (b.outcome === "change" ? 0 : 1));

    if (summary.matched === 0) {
        return <p className="rounded-md border border-dashed py-6 text-center text-sm text-muted-foreground">{t("reprice.noMatches")}</p>;
    }

    return (
        <section className="space-y-3">
            <h3 className="text-sm font-medium">{t("reprice.previewTitle")}</h3>
            <ul className="grid gap-1 text-sm sm:grid-cols-2">
                <li>{t("reprice.summary.toChange", {count: summary.toChange})}</li>
                {summary.unchanged > 0 && <li className="text-muted-foreground">{t("reprice.summary.unchanged", {count: summary.unchanged})}</li>}
                {summary.skipped > 0 && (
                    <li className="text-amber-700 dark:text-amber-400">{t("reprice.summary.skipped", {count: summary.skipped})}</li>
                )}
                {summary.toChange > 0 && (
                    <li>
                        {t("reprice.summary.total", {
                            before: formatCurrency(summary.totalBefore),
                            after: formatCurrency(summary.totalAfter),
                        })}{" "}
                        <span className={delta < 0 ? "text-destructive" : "text-muted-foreground"}>
                            ({delta > 0 ? "+" : delta < 0 ? "−" : ""}{formatCurrency(Math.abs(delta))})
                        </span>
                    </li>
                )}
            </ul>
            <ScrollArea className="max-h-72 rounded-md border [&>[data-slot=scroll-area-viewport]]:max-h-[inherit]">
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>{t("reprice.table.unit")}</TableHead>
                            <TableHead>{t("reprice.table.floor")}</TableHead>
                            <TableHead>{t("reprice.table.area")}</TableHead>
                            <TableHead className="text-right">{t("reprice.table.now")}</TableHead>
                            <TableHead className="text-right">{t("reprice.table.new")}</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {rows.map((item) => {
                            const pct = priceChangePercent(item.currentPrice, item.newPrice);
                            return (
                                <TableRow key={item.unitId} className={item.outcome === "change" ? undefined : "text-muted-foreground"}>
                                    <TableCell className="whitespace-nowrap">
                                        {t("import.kept.unitLabel", {block: item.block, number: item.number})}
                                        {item.skipReason && (
                                            <Badge variant="outline" className="ms-2 text-[10px]">{t(`reprice.skip.${item.skipReason}`)}</Badge>
                                        )}
                                    </TableCell>
                                    <TableCell>{item.floor}</TableCell>
                                    <TableCell className="whitespace-nowrap">{formatArea(item.area)}</TableCell>
                                    <TableCell className="text-right whitespace-nowrap">{formatCurrency(item.currentPrice)}</TableCell>
                                    <TableCell className="text-right whitespace-nowrap">
                                        {item.outcome === "change" ? (
                                            <>
                                                <span className="font-medium">{formatCurrency(item.newPrice)}</span>
                                                <span className={`ms-1 text-xs ${pct < 0 ? "text-destructive" : "text-muted-foreground"}`}>
                                                    {pct > 0 ? "+" : ""}{pct}%
                                                </span>
                                            </>
                                        ) : "—"}
                                    </TableCell>
                                </TableRow>
                            );
                        })}
                    </TableBody>
                </Table>
            </ScrollArea>
        </section>
    );
}
