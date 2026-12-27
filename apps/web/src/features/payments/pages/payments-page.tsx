import {useState} from "react";
import {Link} from "react-router-dom";
import {keepPreviousData, useQuery} from "@tanstack/react-query";
import {createListCollection} from "@ark-ui/react";
import {FileXlsIcon, HandCoinsIcon, MagnifyingGlassIcon, ReceiptIcon, WalletIcon} from "@phosphor-icons/react";
import {ArrowUUpLeftIcon, CircleNotchIcon, DownloadSimpleIcon} from "@/components/ui/line-icons.tsx";
import {KpiCard} from "@/features/dashboard/components/kpi-card.tsx";
import {useAuth} from "@/features/auth/hooks/use-auth.ts";
import {companyToday} from "@/lib/company-day.ts";
import {useTranslation} from "react-i18next";
import {RemindersToSendCard} from "@/features/payment-reminders/components/reminders-to-send-card.tsx";
import {blockLabel} from "@/features/units/utils/block-label.ts";
import {Button} from "@/components/ui/button.tsx";
import {InputGroup, InputGroupAddon, InputGroupInput} from "@/components/ui/input-group.tsx";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select.tsx";
import {TableBody, TableCell, TableHead, TableHeader, TableRow} from "@/components/ui/table.tsx";
import {toast} from "@/components/ui/toast.tsx";
import {DataTable} from "@/components/shared/data-table.tsx";
import {DateField} from "@/components/shared/date-field.tsx";
import {BranchFilterSelect} from "@/features/branches/components/branch-filter-select";
import {useIsMobile} from "@/hooks/use-is-mobile";
import {useProjectsFilter} from "@/features/projects/hooks/use-projects-filter.ts";
import {DealsPagination} from "@/features/deals/components/deals-pagination.tsx";
import {PAYMENT_METHOD_LABEL_KEYS, PAYMENT_TYPE_LABEL_KEYS} from "@/features/payments/utils/payment-labels.ts";
import type {PaymentMethod, PaymentType} from "@/features/deals/api/deals.api";
import {useCompanyFormatters} from "@/features/auth/hooks/use-company-formatters.ts";
import {useDebouncedValue} from "@/hooks/use-debounced-value.ts";
import {ReceiptButton} from "@/features/payments/components/receipt-button.tsx";
import {paths} from "@/routes/paths";
import {
    downloadPaymentsExport,
    downloadReceivablesExport,
    getPaymentRegister,
    type PaymentRegisterFilters,
    type PaymentRegisterItem,
} from "@/features/payments/api/payments.api.ts";
import {FilterPopover} from "@/components/shared/filter-popover.tsx";
import {formatDay} from "@/utils/date-formatter.ts";
import {rateLabel} from "@/features/payments/utils/fx.ts";
import {formatMoneyIn} from "@/lib/i18n/formatters.ts";

type Period = "thisMonth" | "lastMonth" | "last30Days" | "custom";
const PERIODS: Period[] = ["thisMonth", "lastMonth", "last30Days", "custom"];

/** YYYY-MM-DD of a calendar day held as UTC midnight. */
function day(date: Date) {
    return date.toISOString().slice(0, 10);
}

/** The period's days, counted from the company's today (see companyToday). */
function periodRange(period: Exclude<Period, "custom">, timeZone?: string | null): {from: string; to: string} {
    const today = companyToday(timeZone);
    const [y, m, d] = today.split("-").map(Number);
    const utc = (year: number, month: number, date: number) => new Date(Date.UTC(year, month, date));
    if (period === "lastMonth") {
        return {from: day(utc(y, m - 2, 1)), to: day(utc(y, m - 1, 0))};
    }
    if (period === "last30Days") {
        return {from: day(utc(y, m - 1, d - 29)), to: today};
    }
    return {from: day(utc(y, m - 1, 1)), to: today};
}

/**
 * FIN-2: every payment across deals, for reconciling a period against the
 * bank statement or the cash book, with Excel exports of the payments and
 * of what clients still owe.
 */
export function PaymentsPage() {
    const {t} = useTranslation(["payments", "deals"]);
    const {formatCurrency} = useCompanyFormatters();
    const projects = useProjectsFilter();
    const isMobile = useIsMobile();

    const [period, setPeriod] = useState<Period>("thisMonth");
    const {user} = useAuth();
    const timeZone = user?.company?.timezone;
    const ownCurrency = user?.company?.currency ?? "KGS";
    const [custom, setCustom] = useState(() => periodRange("thisMonth", timeZone));
    const [branchId, setBranchId] = useState<string | undefined>();
    const [projectId, setProjectId] = useState<string | undefined>();
    const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | undefined>();
    const [paymentType, setPaymentType] = useState<PaymentType | undefined>();
    const [search, setSearch] = useState("");
    const [page, setPage] = useState(1);
    const [limit, setLimit] = useState(20);
    const [exporting, setExporting] = useState<"payments" | "receivables" | null>(null);

    const debouncedSearch = useDebouncedValue(search);
    const range = period === "custom" ? custom : periodRange(period, timeZone);
    const filters: PaymentRegisterFilters = {
        ...range,
        branchId,
        projectId,
        paymentMethod,
        paymentType,
        search: debouncedSearch || undefined,
    };

    const register = useQuery({
        queryKey: ["payments", "register", filters, page, limit],
        queryFn: () => getPaymentRegister({...filters, page, limit}),
        placeholderData: keepPreviousData,
    });

    // Any filter change starts again from the first page.
    const update = <T,>(setter: (value: T) => void) => (value: T) => {
        setter(value);
        setPage(1);
    };

    // Dropdown filters in the panel that are set; the period is one of them
    // only on a phone, where there is no room for it outside.
    const activeFilterCount = [branchId, projectId, paymentMethod, paymentType, isMobile && period !== "thisMonth"].filter(Boolean).length;
    const resetFilters = () => {
        update(setBranchId)(undefined);
        update(setProjectId)(undefined);
        update(setPaymentMethod)(undefined);
        update(setPaymentType)(undefined);
        if (isMobile) update(setPeriod)("thisMonth");
    };

    const runExport = async (kind: "payments" | "receivables") => {
        setExporting(kind);
        try {
            if (kind === "payments") await downloadPaymentsExport(filters);
            else await downloadReceivablesExport({branchId, projectId});
        } catch {
            toast.error({title: t("page.exportError")});
        } finally {
            setExporting(null);
        }
    };

    const periodCollection = createListCollection({
        items: PERIODS.map((value) => ({label: t(`page.period.${value}`), value})),
    });
    const projectCollection = createListCollection({
        items: [{label: t("toolbar.allProjects", {ns: "deals"}), value: "all"}, ...projects.data.map((p) => ({label: p.name, value: p.id}))],
    });
    const methodCollection = createListCollection({
        items: [{label: t("page.allMethods"), value: "all"}, ...Object.entries(PAYMENT_METHOD_LABEL_KEYS).map(([value, key]) => ({label: t(key), value}))],
    });
    const typeCollection = createListCollection({
        items: [{label: t("page.allTypes"), value: "all"}, ...Object.entries(PAYMENT_TYPE_LABEL_KEYS).map(([value, key]) => ({label: t(key), value}))],
    });

    const items = register.data?.items ?? [];
    const totals = register.data?.totals;
    const date = (iso: string) => formatDay(iso, {utc: true});
    const amountClass = (amount: number) => (amount < 0 ? "text-rose-600" : "");

    const periodFilter = (
        <>
            <Select collection={periodCollection} value={[period]} onValueChange={({value}) => update(setPeriod)((value[0] ?? "thisMonth") as Period)}>
                <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
                <SelectContent>
                    {periodCollection.items.map((item) => <SelectItem key={item.value} item={item}>{item.label}</SelectItem>)}
                </SelectContent>
            </Select>
            {period === "custom" && (
                <div className="flex flex-col items-stretch gap-2.5 sm:flex-row sm:items-center sm:gap-2">
                    <DateField className="w-full sm:w-40" value={custom.from} max={custom.to} onChange={(from) => update(setCustom)({...custom, from})} />
                    <span className="text-muted-foreground max-sm:hidden">–</span>
                    <DateField className="w-full sm:w-40" value={custom.to} min={custom.from} max={companyToday(timeZone)} onChange={(to) => update(setCustom)({...custom, to})} />
                </div>
            )}
        </>
    );

    return (
        <div className="space-y-6">
            {/* Title on the left, the two Excel exports top right. */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-2xl font-bold tracking-tight">{t("page.title")}</h2>
                <div className="flex flex-wrap items-center gap-2">
                    <Button variant="outline" onClick={() => runExport("receivables")} disabled={exporting !== null}>
                        {exporting === "receivables" ? <CircleNotchIcon className="animate-spin" /> : <FileXlsIcon />}
                        {t("page.exportReceivables")}
                    </Button>
                    <Button onClick={() => runExport("payments")} disabled={exporting !== null}>
                        {exporting === "payments" ? <CircleNotchIcon className="animate-spin" /> : <DownloadSimpleIcon />}
                        {t("page.exportPayments")}
                    </Button>
                </div>
            </div>

            {/* Reminders no gateway could send, for whoever sends them by hand. */}
            <RemindersToSendCard />

            {/* Search on the left; period and filters on the right, as on every list. */}
            <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
                <InputGroup className="w-auto min-w-28 flex-1 sm:w-80 sm:flex-none">
                    <InputGroupInput placeholder={t("page.searchPlaceholder")} value={search} onChange={(e) => update(setSearch)(e.target.value)} />
                    <InputGroupAddon><MagnifyingGlassIcon className="size-4" /></InputGroupAddon>
                </InputGroup>
                <div className="flex flex-wrap items-center gap-2">
                {isMobile ? null : periodFilter}
                <FilterPopover activeCount={activeFilterCount} onReset={resetFilters}>
                    {isMobile ? periodFilter : null}
                    <BranchFilterSelect value={branchId ?? "all"} onChange={(value) => update(setBranchId)(value === "all" ? undefined : value)} />
                    <Select collection={projectCollection} value={[projectId ?? "all"]} onValueChange={({value}) => update(setProjectId)(value[0] === "all" ? undefined : value[0])}>
                        <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
                        <SelectContent>
                            {projectCollection.items.map((item) => <SelectItem key={item.value} item={item}>{item.label}</SelectItem>)}
                        </SelectContent>
                    </Select>
                    <Select collection={methodCollection} value={[paymentMethod ?? "all"]} onValueChange={({value}) => update(setPaymentMethod)(value[0] === "all" ? undefined : (value[0] as PaymentMethod))}>
                        <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
                        <SelectContent>
                            {methodCollection.items.map((item) => <SelectItem key={item.value} item={item}>{item.label}</SelectItem>)}
                        </SelectContent>
                    </Select>
                    <Select collection={typeCollection} value={[paymentType ?? "all"]} onValueChange={({value}) => update(setPaymentType)(value[0] === "all" ? undefined : (value[0] as PaymentType))}>
                        <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
                        <SelectContent>
                            {typeCollection.items.map((item) => <SelectItem key={item.value} item={item}>{item.label}</SelectItem>)}
                        </SelectContent>
                    </Select>
                </FilterPopover>
                </div>
            </div>

            {totals && (
                <>
                    {/* The same number cards as Home and Deals: label, big figure, tile. */}
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                        <KpiCard icon={HandCoinsIcon} accent="bg-emerald-500" label={t("page.totals.received")} value={formatCurrency(totals.received)} />
                        <KpiCard icon={ArrowUUpLeftIcon} accent="bg-rose-400" label={t("page.totals.refunded")} value={formatCurrency(totals.refunded)} />
                        <KpiCard icon={WalletIcon} accent="bg-blue-500" label={t("page.totals.net")} value={formatCurrency(totals.net)} />
                        <KpiCard icon={ReceiptIcon} accent="bg-violet-500" label={t("page.totals.count")} value={String(totals.count)} />
                    </div>
                    {Number(totals.offset ?? 0) > 0 && (
                        <p className="text-sm text-muted-foreground">
                            {t("page.totals.offset", {amount: formatCurrency(Number(totals.offset))})}
                        </p>
                    )}
                    {/* FX: what is physically in the till in other currencies. */}
                    {totals.byReceivedCurrency.length > 0 && (
                        <p className="text-sm text-muted-foreground">
                            {t("page.totals.receivedInCurrency")}{" "}
                            {totals.byReceivedCurrency.map((c) => t("page.totals.receivedInCurrencyItem", {
                                received: formatMoneyIn(c.receivedAmount, c.currency),
                                credited: formatCurrency(c.amount),
                            })).join("; ")}
                        </p>
                    )}
                </>
            )}

            <DataTable
                isLoading={register.isLoading}
                isEmpty={items.length === 0}
                emptyIcon={<WalletIcon />}
                emptyTitle={t("page.emptyTitle")}
                emptyDescription={t("page.emptyDescription")}
                cards={items.map((p) => (
                    <div key={p.id} className="rounded-lg border border-secondary p-4">
                        <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                                <Link to={paths.deals.payments(p.deal.id)} className="font-medium hover:underline">{p.deal.dealNumber}</Link>
                                <p className="truncate text-xs text-muted-foreground">{p.client.fullName}</p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                                <div className="text-right">
                                    <p className={`font-medium tabular-nums ${amountClass(p.amount)}`}>{formatCurrency(p.amount)}</p>
                                    <ReceivedLine payment={p} own={ownCurrency} />
                                </div>
                                {p.receiptNumber && <ReceiptButton dealId={p.deal.id} paymentId={p.id} receiptNumber={p.receiptNumber} />}
                            </div>
                        </div>
                        <p className="mt-2 text-xs text-muted-foreground">
                            {date(p.paidAt)} · {t(PAYMENT_TYPE_LABEL_KEYS[p.paymentType])} · {t(PAYMENT_METHOD_LABEL_KEYS[p.paymentMethod])}
                            {p.reference && ` · ${p.reference}`}
                            {p.receiptNumber && ` · ${p.receiptNumber}`}
                        </p>
                    </div>
                ))}
            >
                <TableHeader>
                    <TableRow>
                        <TableHead className="pl-4">{t("page.table.date")}</TableHead>
                        <TableHead>{t("page.table.deal")}</TableHead>
                        <TableHead>{t("page.table.unit")}</TableHead>
                        <TableHead>{t("page.table.type")}</TableHead>
                        <TableHead>{t("page.table.method")}</TableHead>
                        <TableHead>{t("page.table.recordedBy")}</TableHead>
                        <TableHead className="text-right">{t("page.table.amount")}</TableHead>
                        <TableHead className="w-10 pr-4"><span className="sr-only">{t("page.table.receipt")}</span></TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {items.map((p) => (
                        <TableRow key={p.id}>
                            <TableCell className="pl-4 tabular-nums">
                                <p>{date(p.paidAt)}</p>
                                {p.receiptNumber && <p className="text-xs text-muted-foreground">{p.receiptNumber}</p>}
                            </TableCell>
                            <TableCell>
                                <Link to={paths.deals.payments(p.deal.id)} className="font-medium hover:underline">{p.deal.dealNumber}</Link>
                                <p className="text-xs text-muted-foreground">{p.client.fullName}</p>
                            </TableCell>
                            <TableCell>
                                <p>№{p.unitNumber}</p>
                                <p className="text-xs text-muted-foreground">
                                    {[blockLabel(t, p.blockName ? {name: p.blockName} : null), p.projectName, p.branchName].filter(Boolean).join(" · ")}
                                </p>
                            </TableCell>
                            <TableCell>{t(PAYMENT_TYPE_LABEL_KEYS[p.paymentType])}</TableCell>
                            <TableCell>
                                <p>{t(PAYMENT_METHOD_LABEL_KEYS[p.paymentMethod])}</p>
                                {p.reference && <p className="text-xs text-muted-foreground">{p.reference}</p>}
                            </TableCell>
                            <TableCell>{p.recordedBy?.fullName ?? "—"}</TableCell>
                            <TableCell className={`text-right font-medium tabular-nums ${amountClass(p.amount)}`}>
                                {formatCurrency(p.amount)}
                                <ReceivedLine payment={p} own={ownCurrency} />
                            </TableCell>
                            <TableCell className="pr-4">
                                {p.receiptNumber && <ReceiptButton dealId={p.deal.id} paymentId={p.id} receiptNumber={p.receiptNumber} />}
                            </TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </DataTable>

            <DealsPagination
                page={page}
                limit={limit}
                total={register.data?.meta.total ?? 0}
                onPageChange={setPage}
                onLimitChange={update(setLimit)}
            />
        </div>
    );
}

/** FX: what the client actually handed over, under the credited amount. */
function ReceivedLine({payment, own}: {payment: PaymentRegisterItem; own: string}) {
    if (!payment.receivedCurrency || payment.receivedAmount == null) return null;
    return (
        <p className="text-xs font-normal text-muted-foreground">
            {formatMoneyIn(Math.abs(payment.receivedAmount), payment.receivedCurrency)}
            {payment.exchangeRate ? ` · ${rateLabel(payment.exchangeRate, own, payment.receivedCurrency)}` : ""}
        </p>
    );
}
