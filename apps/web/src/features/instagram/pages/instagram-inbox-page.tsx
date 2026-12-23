import {useRef, useState} from "react";
import {Link} from "react-router-dom";
import {keepPreviousData, useMutation, useQuery, useQueryClient} from "@tanstack/react-query";
import {isAxiosError} from "axios";
import {useTranslation} from "react-i18next";
import {InstagramLogoIcon, UserPlusIcon} from "@phosphor-icons/react";
import {Badge} from "@/components/ui/badge.tsx";
import {Button} from "@/components/ui/button.tsx";
import {Card} from "@/components/ui/card.tsx";
import {Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle} from "@/components/ui/empty.tsx";
import {Spinner} from "@/components/ui/spinner.tsx";
import {Tabs, TabsList, TabsTrigger} from "@/components/ui/tabs.tsx";
import {toast} from "@/components/ui/toast.tsx";
import {PageError} from "@/components/shared/page-query-state.tsx";
import {
    createLeadFromInstagram,
    draftLeadFromInstagram,
    getInstagramConversations,
    type InstagramConversationRow,
    type InstagramLeadDraft,
    type InstagramFilter,
} from "@/features/instagram/api/instagram.api.ts";
import {InstagramChat} from "@/features/instagram/components/instagram-chat.tsx";
import type {CreateLeadPayload, DuplicateLeadConflict} from "@/features/leads/api/leads.api.ts";
import {LeadFormSheet} from "@/features/leads/components/lead-form-sheet.tsx";
import {LeadsPagination} from "@/features/leads/components/leads-pagination.tsx";
import {apiErrorMessage} from "@/lib/api-error.ts";
import {cn} from "@/lib/utils";
import {paths} from "@/routes/paths.ts";
import {formatDate} from "@/utils/date-formatter.ts";

const FILTERS: ("ALL" | InstagramFilter)[] = ["ALL", "UNANSWERED", "NO_LEAD", "LEAD"];
type Filter = (typeof FILTERS)[number];

/** Every Direct conversation. A person picks the ones that become leads. */
export function InstagramInboxPage() {
    const {t, i18n} = useTranslation("instagram");
    const [filter, setFilter] = useState<Filter>("ALL");
    const [page, setPage] = useState(1);
    const [limit, setLimit] = useState(10);
    const [selectedId, setSelectedId] = useState<string | null>(null);

    const panelRef = useRef<HTMLDivElement>(null);

    const query = useQuery({
        queryKey: ["instagram", "conversations", {filter, page, limit}],
        queryFn: () => getInstagramConversations({page, limit, filter: filter === "ALL" ? undefined : filter}),
        placeholderData: keepPreviousData,
        refetchInterval: 30_000,
    });
    const rows = query.data?.items ?? [];
    const selected = rows.find((row) => row.id === selectedId) ?? rows[0];

    function select(id: string) {
        setSelectedId(id);
        // On a phone the conversation sits below the list, out of sight.
        if (!window.matchMedia("(min-width: 1024px)").matches) {
            panelRef.current?.scrollIntoView({behavior: "smooth", block: "start"});
        }
    }

    return (
        <div className="space-y-6">
            <div className="space-y-1">
                <h2 className="text-2xl font-bold tracking-tight">{t("inbox.title")}</h2>
                <p className="text-sm text-muted-foreground">{t("inbox.description")}</p>
            </div>

            <Tabs
                value={filter}
                onValueChange={({value}) => {
                    setFilter(value as Filter);
                    setPage(1);
                }}
            >
                <TabsList>
                    {FILTERS.map((value) => (
                        <TabsTrigger key={value} value={value}>{t(`inbox.filters.${value}`)}</TabsTrigger>
                    ))}
                </TabsList>
            </Tabs>

            {query.isLoading ? (
                <div className="flex justify-center py-16"><Spinner className="size-6" /></div>
            ) : query.isError ? (
                <PageError onRetry={() => void query.refetch()} />
            ) : !selected ? (
                <Empty>
                    <EmptyHeader>
                        <EmptyMedia variant="icon"><InstagramLogoIcon weight="light" /></EmptyMedia>
                        <EmptyTitle>{t("inbox.emptyTitle")}</EmptyTitle>
                        <EmptyDescription>{t("inbox.emptyDescription")}</EmptyDescription>
                    </EmptyHeader>
                </Empty>
            ) : (
                <>
                    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                        <Card className="gap-0 divide-y overflow-hidden p-0 py-0">
                            {rows.map((row) => (
                                <button
                                    key={row.id}
                                    type="button"
                                    aria-current={row.id === selected.id ? "true" : undefined}
                                    onClick={() => select(row.id)}
                                    className={cn("w-full space-y-1 px-4 py-3 text-left hover:bg-accent", row.id === selected.id && "bg-accent")}
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <span className={cn("truncate", row.unanswered ? "font-semibold" : "font-medium")}>{displayName(row)}</span>
                                        <span className="flex shrink-0 gap-1.5">
                                            {row.unanswered && <Badge variant="outline">{t("inbox.unanswered")}</Badge>}
                                            {row.lead && <Badge variant="secondary">{t("inbox.lead")}</Badge>}
                                        </span>
                                    </div>
                                    <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
                                        <span className="truncate">
                                            {row.lastMessage?.direction === "OUT" ? `${t("inbox.you")}: ` : ""}
                                            {row.lastMessage?.text ?? t("chat.attachment")}
                                        </span>
                                        {row.lastMessageAt && (
                                            <span className="shrink-0 text-xs">{formatDate(row.lastMessageAt, i18n.language).date}</span>
                                        )}
                                    </div>
                                </button>
                            ))}
                        </Card>
                        <div ref={panelRef} className="min-w-0 scroll-mt-4">
                            <ConversationPanel key={selected.id} row={selected} />
                        </div>
                    </div>
                    <LeadsPagination
                        page={page}
                        limit={limit}
                        total={query.data?.meta.total ?? 0}
                        onPageChange={setPage}
                        onLimitChange={(next) => {
                            setLimit(next);
                            setPage(1);
                        }}
                    />
                </>
            )}
        </div>
    );
}

function displayName(row: InstagramConversationRow) {
    if (row.lead && !row.lead.fullName.startsWith("@")) return row.lead.fullName;
    return row.username ? `@${row.username}` : "Instagram";
}

function ConversationPanel({row}: {row: InstagramConversationRow}) {
    const {t} = useTranslation("instagram");
    const queryClient = useQueryClient();
    // Kept while the sheet slides out, so the form doesn't empty on the way.
    const [draft, setDraft] = useState<InstagramLeadDraft | null>(null);
    const [formOpen, setFormOpen] = useState(false);
    const [duplicate, setDuplicate] = useState<{
        payload: CreateLeadPayload;
        duplicates: DuplicateLeadConflict["duplicates"];
    } | null>(null);

    const draftMutation = useMutation({
        mutationFn: () => draftLeadFromInstagram(row.id),
        onSuccess: (result) => {
            setDraft(result);
            setFormOpen(true);
        },
        onError: (error) => toast.error({title: t("inbox.leadError"), description: apiErrorMessage(error)}),
    });

    const createMutation = useMutation({
        mutationFn: (payload: CreateLeadPayload) => createLeadFromInstagram(row.id, payload),
        onSuccess: async () => {
            closeForm();
            await queryClient.invalidateQueries({queryKey: ["instagram"]});
            await queryClient.invalidateQueries({queryKey: ["leads"]});
            toast.success({title: t("inbox.leadCreated")});
        },
        onError: (error, payload) => {
            if (isAxiosError<DuplicateLeadConflict>(error) && error.response?.status === 409) {
                setDuplicate({payload, duplicates: error.response.data.duplicates});
                return;
            }
            toast.error({title: t("inbox.leadError"), description: apiErrorMessage(error)});
        },
    });

    function closeForm() {
        setFormOpen(false);
        setDuplicate(null);
        createMutation.reset();
    }

    return (
        <Card className="min-w-0 gap-4 px-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                    <p className="truncate font-semibold">{displayName(row)}</p>
                    <p className="text-sm text-muted-foreground">
                        {row.username ? `@${row.username} → ` : ""}@{row.accountUsername}
                    </p>
                </div>
                {row.lead ? (
                    <Button asChild variant="outline">
                        <Link to={paths.leadDetail(row.lead.id)}>{t("inbox.openLead")}</Link>
                    </Button>
                ) : (
                    <Button disabled={draftMutation.isPending} onClick={() => draftMutation.mutate()}>
                        {draftMutation.isPending ? <Spinner className="size-4" /> : <UserPlusIcon className="size-4" />}
                        {draftMutation.isPending ? t("inbox.readingChat") : t("inbox.createLead")}
                    </Button>
                )}
            </div>
            <InstagramChat conversationId={row.id} />
            <LeadFormSheet
                open={formOpen}
                lead={null}
                draft={draft}
                notice={draft ? t(`form.${draft.agent}`) : undefined}
                isSubmitting={createMutation.isPending}
                hasError={createMutation.isError && !duplicate}
                duplicateWarning={duplicate?.duplicates ?? null}
                onConfirmDuplicate={() => duplicate && createMutation.mutate({...duplicate.payload, confirmDuplicate: true})}
                onDismissDuplicate={() => setDuplicate(null)}
                onClose={closeForm}
                onSubmit={(payload) => {
                    setDuplicate(null);
                    createMutation.mutate(payload as CreateLeadPayload);
                }}
            />
        </Card>
    );
}
