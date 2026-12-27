import {useState} from "react";
import {useTranslation} from "react-i18next";
import {Link, useParams} from "react-router-dom";
import {EnvelopeIcon, GridFourIcon, PencilSimpleIcon, PhoneIcon} from "@phosphor-icons/react";
import {ArrowsLeftRightIcon, DotsThreeVerticalIcon} from "@/components/ui/line-icons.tsx";
import {useMutation, useQueryClient} from "@tanstack/react-query";
import {toast} from "@/components/ui/toast.tsx";
import {Badge} from "@/components/ui/badge.tsx";
import {Button} from "@/components/ui/button.tsx";
import {Menu, MenuContent, MenuItem, MenuTrigger} from "@/components/ui/menu.tsx";
import {DetailPageHeader} from "@/components/shared/detail-page-header.tsx";
import {Card, CardContent, CardHeader, CardTitle} from "@/components/ui/card.tsx";
import {DataList, DataListItem, DataListItemLabel, DataListItemValue} from "@/components/ui/data-list.tsx";
import {ClientFormSheet} from "@/features/clients/components/client-form-sheet.tsx";
import {useClient} from "@/features/clients/hooks/use-client.ts";
import {
    transferClientBranch,
    updateClient,
    type UpdateClientPayload,
} from "@/features/clients/api/clients.api.ts";
import {ClientHistoryCard} from "@/features/clients/components/client-history-card.tsx";
import {ClientTasksCard} from "@/features/tasks/components/client-tasks-card.tsx";
import {DEAL_STATUS_LABEL_KEYS, DEAL_STATUS_VISUALS} from "@/features/deals/types/deal.types.ts";
import {LEAD_STATUS_CLASSES, LEAD_STATUS_LABEL_KEYS} from "@/features/leads/types/lead.types.ts";
import {paths} from "@/routes/paths.ts";
import {EntityDocumentsCard} from "@/features/documents/components/entity-documents-card.tsx";
import {WhatsAppLink} from "@/components/shared/whatsapp-link.tsx";
import {useCompanyFormatters} from "@/features/auth/hooks/use-company-formatters.ts";
import {useAuth} from "@/features/auth/hooks/use-auth.ts";
import {hasPermission} from "@/features/auth/access";
import {ReserveForClientDialog} from "@/features/deals/components/reserve-for-client-dialog.tsx";
import {MoveToBranchDialog} from "@/features/branches/components/move-to-branch-dialog.tsx";
import {PageError, PageSkeleton} from "@/components/shared/page-query-state.tsx";
import {toastWithUndo} from "@/lib/undo-toast.ts";
import {formatDay} from "@/utils/date-formatter.ts";

export function ClientDetailsPage() {
    const { t } = useTranslation(["clients", "deals", "leads", "common", "branches"]);
    const { formatCurrency } = useCompanyFormatters();
    const { user } = useAuth();
    const canTransferBranch = hasPermission(user, "clients.transfer_branch");
    const canEdit = hasPermission(user, "clients.edit");
    // E2E-8: a client's next step is usually a reservation.
    const canReserve = hasPermission(user, "deals.create");
    const [reserveOpen, setReserveOpen] = useState(false);
    const { clientId } = useParams<{ clientId: string }>();
    const queryClient = useQueryClient();
    const clientQuery = useClient(clientId);
    const [editOpen, setEditOpen] = useState(false);
    const [transferOpen, setTransferOpen] = useState(false);

    const transferBranchMutation = useMutation({
        mutationFn: ({ branchId }: { branchId: string; previousBranchId: string | null }) =>
            transferClientBranch(clientId!, branchId),
        onSuccess: async (_data, { previousBranchId }) => {
            const invalidate = async () => {
                await queryClient.invalidateQueries({ queryKey: ["client", clientId] });
                await queryClient.invalidateQueries({ queryKey: ["clients"] });
            };
            await invalidate();
            const title = t("moveDialog.success", { ns: "branches", name: clientQuery.data?.fullName });
            // A client that had no branch can't be moved back to "none" — the
            // transfer endpoint only accepts a real branch.
            if (previousBranchId) {
                toastWithUndo({
                    title,
                    undo: () => transferClientBranch(clientId!, previousBranchId),
                    onUndone: invalidate,
                });
            } else {
                toast.success({ title });
            }
            setTransferOpen(false);
        },
        onError: () => {
            toast.error({ title: t("moveDialog.error", { ns: "branches" }) });
        },
    });

    const updateMutation = useMutation({
        mutationFn: (payload: UpdateClientPayload) => updateClient(clientId!, payload),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ["client", clientId] });
            await queryClient.invalidateQueries({ queryKey: ["clients"] });
            toast.success({ title: t("detail.updateSuccessTitle"), description: t("detail.updateSuccessDescription") });
            setEditOpen(false);
        },
        onError: () => {
            toast.error({ title: t("detail.updateErrorTitle"), description: t("detail.updateErrorDescription") });
        },
    });

    const client = clientQuery.data;
    if (clientQuery.isLoading) return <PageSkeleton />;
    if (clientQuery.isError || !client) return <PageError onRetry={() => clientQuery.refetch()} />;

    // Owed once the contract is signed and until the sale completes, as in
    // the receivables export: a reservation can still fall through.
    const OWING = ["CONTRACT_SIGNED", "ACTIVE"];
    const totalPaid = client.deals.reduce((sum, deal) => sum + deal.paid, 0);
    const totalOwed = client.deals
        .filter((deal) => OWING.includes(deal.status))
        .reduce((sum, deal) => sum + Math.max(Number(deal.salePrice) - deal.paid, 0), 0);
    const totalOverdue = client.deals.reduce((sum, deal) => sum + deal.overdue, 0);

    return (
        <div className="space-y-6">
            <DetailPageHeader
                backTo={paths.clients.root}
                title={client.fullName}
                meta={
                    <p className="text-sm text-muted-foreground">
                        {t("detail.clientSince", { date: formatDay(client.createdAt) })}
                    </p>
                }
                actions={
                    <>
                        {/* From md up the actions as buttons; on phones behind one ⋮ menu, as on the other detail pages. */}
                        <div className="hidden items-center gap-2 md:flex">
                            {canTransferBranch && (
                                <Button variant="secondary" onClick={() => setTransferOpen(true)}>
                                    <ArrowsLeftRightIcon className="size-3" />
                                    {t("moveDialog.title", { ns: "branches" })}
                                </Button>
                            )}
                            {canReserve && (
                                <Button variant="secondary" onClick={() => setReserveOpen(true)}>
                                    <GridFourIcon className="size-3" />
                                    {t("reserveUnit", { ns: "deals" })}
                                </Button>
                            )}
                            {canEdit && (
                                <Button variant="default" onClick={() => setEditOpen(true)}>
                                    <PencilSimpleIcon className="size-3"/>
                                    {t("actions.edit", { ns: "common" })}
                                </Button>
                            )}
                        </div>
                        {(canTransferBranch || canReserve || canEdit) && (
                            <Menu positioning={{placement: "bottom-end"}}>
                                <MenuTrigger asChild>
                                    <Button size="icon-sm" variant="outline" className="md:hidden" aria-label={t("actions.moreActions", { ns: "common" })}>
                                        <DotsThreeVerticalIcon className="size-4" />
                                    </Button>
                                </MenuTrigger>
                                <MenuContent className="w-52">
                                    {canEdit && (
                                        <MenuItem value="edit" onClick={() => setEditOpen(true)}>
                                            <PencilSimpleIcon />
                                            {t("actions.edit", { ns: "common" })}
                                        </MenuItem>
                                    )}
                                    {canReserve && (
                                        <MenuItem value="reserve" onClick={() => setReserveOpen(true)}>
                                            <GridFourIcon />
                                            {t("reserveUnit", { ns: "deals" })}
                                        </MenuItem>
                                    )}
                                    {canTransferBranch && (
                                        <MenuItem value="transfer" onClick={() => setTransferOpen(true)}>
                                            <ArrowsLeftRightIcon />
                                            {t("moveDialog.title", { ns: "branches" })}
                                        </MenuItem>
                                    )}
                                </MenuContent>
                            </Menu>
                        )}
                    </>
                }
            />

            {/* Left: who the client is, what they're buying and their paperwork;
                right: to-dos and the timeline. */}
            <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
                <div className="flex min-w-0 flex-col gap-4">
                    <Card className="border">
                        <CardContent>
                            <DataList className="divide-y">
                                <DataListItem>
                                    <DataListItemLabel>{t("detail.phone")}</DataListItemLabel>
                                    <DataListItemValue className="flex flex-wrap items-center gap-x-3 gap-y-1">
                                        <a href={`tel:${client.phone}`} className="flex items-center gap-1.5 hover:text-foreground">
                                            <PhoneIcon size={14} />{client.phone}
                                        </a>
                                        <WhatsAppLink phone={client.whatsapp || client.phone} />
                                    </DataListItemValue>
                                </DataListItem>
                                {client.whatsapp && (
                                    <DataListItem>
                                        <DataListItemLabel>{t("detail.whatsapp")}</DataListItemLabel>
                                        <DataListItemValue>{client.whatsapp}</DataListItemValue>
                                    </DataListItem>
                                )}
                                {client.email && (
                                    <DataListItem>
                                        <DataListItemLabel>{t("detail.email")}</DataListItemLabel>
                                        <DataListItemValue>
                                            <a href={`mailto:${client.email}`} className="flex items-center gap-1.5 hover:text-foreground">
                                                <EnvelopeIcon size={14} className="shrink-0" /><span className="min-w-0 break-words">{client.email}</span>
                                            </a>
                                        </DataListItemValue>
                                    </DataListItem>
                                )}
                                {client.passport && (
                                    <DataListItem>
                                        <DataListItemLabel>{t("detail.passport")}</DataListItemLabel>
                                        <DataListItemValue>{client.passport}</DataListItemValue>
                                    </DataListItem>
                                )}
                                {client.pin && (
                                    <DataListItem>
                                        <DataListItemLabel>{t("detail.pin")}</DataListItemLabel>
                                        <DataListItemValue>{client.pin}</DataListItemValue>
                                    </DataListItem>
                                )}
                            </DataList>
                        </CardContent>
                    </Card>

                    <Card className="border pt-0">
                        <CardHeader className="border-b py-4">
                            <CardTitle className="text-sm text-muted-foreground">
                                {client.deals.length > 0 ? t("detail.dealsWithCount", { count: client.deals.length }) : t("detail.deals")}
                            </CardTitle>
                        </CardHeader>
                        <CardContent>
                            {client.deals.length === 0 ? (
                                <p className="py-6 text-center text-sm text-muted-foreground">{t("detail.noDeals")}</p>
                            ) : (
                                <>
                                {/* What the client has paid and still owes across their deals (FIN-12). */}
                                {(totalPaid !== 0 || totalOwed > 0) && (
                                    <div className="grid grid-cols-3 gap-3 border-b pb-3 pt-1 text-sm">
                                        <div>
                                            <p className="text-xs text-muted-foreground">{t("detail.money.paid")}</p>
                                            <p className="font-medium tabular-nums">{formatCurrency(totalPaid)}</p>
                                        </div>
                                        <div>
                                            <p className="text-xs text-muted-foreground">{t("detail.money.owed")}</p>
                                            <p className="font-medium tabular-nums">{formatCurrency(totalOwed)}</p>
                                        </div>
                                        <div>
                                            <p className="text-xs text-muted-foreground">{t("detail.money.overdue")}</p>
                                            <p className={`font-medium tabular-nums ${totalOverdue > 0 ? "text-rose-600" : ""}`}>{formatCurrency(totalOverdue)}</p>
                                        </div>
                                    </div>
                                )}
                                <div className="flex flex-col divide-y">
                                    {client.deals.map((deal) => {
                                        const visual = DEAL_STATUS_VISUALS[deal.status];
                                        return (
                                            <Link
                                                key={deal.id}
                                                to={paths.deals.detail(deal.id)}
                                                className="-mx-2 flex items-start justify-between gap-4 rounded-md px-2 py-3 text-sm hover:bg-secondary/40"
                                            >
                                                <div className="min-w-0">
                                                    <p className="font-medium">{deal.dealNumber ?? t("detail.unitFallback", { number: deal.unit.number })}</p>
                                                    <p className="text-xs text-muted-foreground">{deal.unit.project?.name}</p>
                                                    <Badge className={`mt-1.5 ${visual?.bg} text-white`}>{t(DEAL_STATUS_LABEL_KEYS[deal.status])}</Badge>
                                                </div>
                                                {/* The sale price large, then paid and overdue as a small label / value list. */}
                                                <div className="shrink-0 text-right">
                                                    {deal.salePrice != null && (
                                                        <p className="text-base font-semibold tabular-nums">{formatCurrency(Number(deal.salePrice))}</p>
                                                    )}
                                                    <dl className="mt-1 grid grid-cols-[auto_auto] gap-x-4 gap-y-0.5 text-xs">
                                                        <dt className="text-right text-muted-foreground">{t("detail.money.paid")}</dt>
                                                        <dd className="font-medium tabular-nums">{formatCurrency(deal.paid)}</dd>
                                                        <dt className="text-right text-muted-foreground">{t("detail.money.overdue")}</dt>
                                                        <dd className={`font-medium tabular-nums ${deal.overdue > 0 ? "text-rose-600" : ""}`}>
                                                            {formatCurrency(deal.overdue)}
                                                        </dd>
                                                    </dl>
                                                </div>
                                            </Link>
                                        );
                                    })}
                                </div>
                                </>
                            )}
                        </CardContent>
                    </Card>

                    {(client.coBuyerDeals?.length ?? 0) > 0 && (
                        <Card className="border pt-0">
                            <CardHeader className="border-b py-4">
                                <CardTitle className="text-sm text-muted-foreground">{t("detail.coBuyerDeals")}</CardTitle>
                            </CardHeader>
                            <CardContent>
                                <div className="flex flex-col divide-y">
                                    {client.coBuyerDeals?.map((deal) => (
                                        <Link
                                            key={deal.id}
                                            to={paths.deals.detail(deal.id)}
                                            className="-mx-2 flex items-start justify-between gap-4 rounded-md px-2 py-3 text-sm hover:bg-secondary/40"
                                        >
                                            <div className="min-w-0">
                                                <p className="font-medium">{deal.dealNumber}</p>
                                                <p className="text-xs text-muted-foreground">
                                                    {[deal.unit.project?.name, t("detail.unitFallback", { number: deal.unit.number })].filter(Boolean).join(" · ")}
                                                </p>
                                                <p className="text-xs text-muted-foreground">{t("detail.withMainBuyer", { name: deal.client.fullName })}</p>
                                                <Badge className={`mt-1.5 ${DEAL_STATUS_VISUALS[deal.status]?.bg} text-white`}>{t(DEAL_STATUS_LABEL_KEYS[deal.status])}</Badge>
                                            </div>
                                            <div className="shrink-0 text-right">
                                                <p className="text-base font-semibold tabular-nums">{formatCurrency(Number(deal.salePrice))}</p>
                                                {deal.sharePercent != null && (
                                                    <p className="text-xs text-muted-foreground">{t("detail.share", { share: deal.sharePercent })}</p>
                                                )}
                                            </div>
                                        </Link>
                                    ))}
                                </div>
                            </CardContent>
                        </Card>
                    )}

                    <Card className="border pt-0">
                        <CardHeader className="border-b py-4">
                            <CardTitle className="text-sm text-muted-foreground">
                                {client.leads.length > 0 ? t("detail.leadsWithCount", { count: client.leads.length }) : t("table.leads")}
                            </CardTitle>
                        </CardHeader>
                        <CardContent>
                            {client.leads.length === 0 ? (
                                <p className="py-6 text-center text-sm text-muted-foreground">{t("detail.noLeadsYet")}</p>
                            ) : (
                                <div className="flex flex-col divide-y">
                                    {client.leads.map((lead) => (
                                        <div key={lead.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                                            <div>
                                                <p className="font-medium">{lead.fullName}</p>
                                                {lead.source && <p className="text-xs text-muted-foreground">{lead.source}</p>}
                                            </div>
                                            <Badge variant="secondary" className={LEAD_STATUS_CLASSES[lead.status]}>{t(LEAD_STATUS_LABEL_KEYS[lead.status])}</Badge>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </CardContent>
                    </Card>

                    <EntityDocumentsCard ownerType="CLIENT" ownerId={client.id} clientDeals={client.deals} />
                </div>

                <div className="flex min-w-0 flex-col gap-4">
                    <ClientTasksCard clientId={client.id} />
                    <ClientHistoryCard clientId={client.id} />
                </div>
            </div>

            <ReserveForClientDialog
                client={reserveOpen ? client : null}
                // What the client's most recent lead asked for, if any.
                prefill={(() => {
                    const lead = client.leads.find((l) => l.preferredProject || l.rooms || l.budget);
                    return lead ? {projectId: lead.preferredProject?.id, rooms: lead.rooms, budget: lead.budget} : undefined;
                })()}
                onClose={() => setReserveOpen(false)}
            />

            <ClientFormSheet
                open={editOpen}
                client={{ ...client, _count: { leads: client.leads.length, deals: client.deals.length } }}
                isSubmitting={updateMutation.isPending}
                hasError={updateMutation.isError}
                onClose={() => setEditOpen(false)}
                onSubmit={(payload) => updateMutation.mutate(payload as UpdateClientPayload)}
            />

            <MoveToBranchDialog
                open={transferOpen}
                entityName={client.fullName}
                currentBranchId={client.branchId}
                isSubmitting={transferBranchMutation.isPending}
                onOpenChange={setTransferOpen}
                onConfirm={(branchId) =>
                    transferBranchMutation.mutate({ branchId, previousBranchId: clientQuery.data?.branchId ?? null })
                }
            />
        </div>
    );
}