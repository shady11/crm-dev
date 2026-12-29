import {useState} from "react";
import {useSearchParams} from "react-router-dom";
import {keepPreviousData, useQuery} from "@tanstack/react-query";
import {useTranslation} from "react-i18next";
import {LifebuoyIcon} from "@phosphor-icons/react";
import {AddButton} from "@/components/shared/add-button.tsx";
import {PageError} from "@/components/shared/page-query-state.tsx";
import {Card} from "@/components/ui/card.tsx";
import {Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle} from "@/components/ui/empty.tsx";
import {Spinner} from "@/components/ui/spinner.tsx";
import {Tabs, TabsList, TabsTrigger} from "@/components/ui/tabs.tsx";
import {useAuth} from "@/features/auth/hooks/use-auth.ts";
import {LeadsPagination} from "@/features/leads/components/leads-pagination.tsx";
import {cn} from "@/lib/utils";
import {formatDate} from "@/utils/date-formatter.ts";
import {getSupportRequests, type SupportFilter, type SupportRequestRow} from "../api/support.api";
import {NewRequestDialog} from "../components/new-request-dialog";
import {SupportChat} from "../components/support-chat";
import {SupportContactsCard} from "../components/support-contacts-card";
import {SupportStateBadge} from "../components/support-state-badge";

const FILTERS: ("ALL" | SupportFilter)[] = ["ALL", "WAITING", "ANSWERED", "CLOSED"];
type Filter = (typeof FILTERS)[number];

/** Support from both sides: a company writes and reads answers, the platform operator answers everyone. */
export function SupportPage() {
    const {t} = useTranslation("support");
    const {user} = useAuth();
    const isOperator = Boolean(user?.isSuperAdmin);
    const [params, setParams] = useSearchParams();
    const [filter, setFilter] = useState<Filter>("ALL");
    const [page, setPage] = useState(1);
    const [limit, setLimit] = useState(10);
    const [writing, setWriting] = useState(false);

    const query = useQuery({
        queryKey: ["support", "requests", {filter, page, limit}],
        queryFn: () => getSupportRequests({page, limit, filter: filter === "ALL" ? undefined : filter}),
        placeholderData: keepPreviousData,
        refetchInterval: 30_000,
    });
    const rows = query.data?.items ?? [];

    // The one in the address (a notification links there), or on a wide
    // screen the first of the list. A phone shows the list or one conversation.
    const openedId = params.get("request");
    // That first one is remembered, so a request arriving on top doesn't
    // swap the conversation under someone writing an answer.
    const [firstId, setFirstId] = useState<string | null>(null);
    if (!firstId && rows[0] && !query.isPlaceholderData) setFirstId(rows[0].id);
    const shownId = openedId ?? firstId;
    const open = (id: string | null) => setParams(id ? {request: id} : {}, {replace: id === openedId});

    return (
        <div className="space-y-6">
            {/* On a phone an open conversation has the page to itself. */}
            <div className={cn("flex items-start justify-between gap-3", openedId && "max-lg:hidden")}>
                <div className="space-y-1">
                    <h2 className="text-2xl font-bold tracking-tight">{t("title")}</h2>
                    <p className="text-sm text-muted-foreground">{t(isOperator ? "operatorDescription" : "description")}</p>
                </div>
                {!isOperator && <AddButton label={t("new.button")} onClick={() => setWriting(true)} />}
            </div>

            <div className={cn("empty:hidden", openedId && "max-lg:hidden")}>
                <SupportContactsCard canEdit={isOperator} />
            </div>

            {isOperator && (
                <Tabs
                    value={filter}
                    onValueChange={({value}) => {
                        setFilter(value as Filter);
                        setPage(1);
                        setFirstId(null);
                        open(null);
                    }}
                    className={cn(openedId && "max-lg:hidden")}
                >
                    <TabsList className="max-sm:w-full">
                        {FILTERS.map((value) => (
                            <TabsTrigger key={value} value={value}>{t(`filters.${value}`)}</TabsTrigger>
                        ))}
                    </TabsList>
                </Tabs>
            )}

            {query.isLoading ? (
                <div className="flex justify-center py-16"><Spinner className="size-6" /></div>
            ) : query.isError ? (
                <PageError onRetry={() => void query.refetch()} />
            ) : !shownId ? (
                <Empty>
                    <EmptyHeader>
                        <EmptyMedia variant="icon"><LifebuoyIcon /></EmptyMedia>
                        <EmptyTitle>{t("empty.title")}</EmptyTitle>
                        <EmptyDescription>{t(isOperator ? "empty.operator" : "empty.company")}</EmptyDescription>
                    </EmptyHeader>
                </Empty>
            ) : (
                <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                    <div className={cn("min-w-0", openedId && "max-lg:hidden")}>
                        {rows.length > 0 ? (
                            <Card className="gap-0 divide-y overflow-hidden p-0 py-0">
                                {rows.map((row) => (
                                    <RequestRow
                                        key={row.id}
                                        row={row}
                                        asSupport={isOperator}
                                        isShown={row.id === shownId}
                                        onOpen={() => open(row.id)}
                                    />
                                ))}
                            </Card>
                        ) : (
                            <p className="py-6 text-center text-sm text-muted-foreground">{t("empty.title")}</p>
                        )}
                    </div>
                    <div className={cn("min-w-0", !openedId && "max-lg:hidden")}>
                        <SupportChat
                            key={shownId}
                            requestId={shownId}
                            asSupport={isOperator}
                            onBack={() => open(null)}
                            onChanged={() => open(shownId)}
                        />
                    </div>
                </div>
            )}

            {/* Nothing to page through until the list outgrows the shortest page. */}
            {(query.data?.meta.total ?? 0) > 10 && (
                <div className={cn(openedId && "max-lg:hidden")}>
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
                </div>
            )}

            <NewRequestDialog
                open={writing}
                onClose={() => setWriting(false)}
                onCreated={(id) => {
                    setWriting(false);
                    open(id);
                }}
            />
        </div>
    );
}

type RequestRowProps = {row: SupportRequestRow; asSupport: boolean; isShown: boolean; onOpen: () => void};

function RequestRow({row, asSupport, isShown, onOpen}: RequestRowProps) {
    const {t, i18n} = useTranslation("support");
    const lastByUs = row.lastMessage?.fromSupport === asSupport;

    return (
        <button
            type="button"
            aria-current={isShown ? "true" : undefined}
            onClick={onOpen}
            className={cn("w-full space-y-1 px-4 py-3 text-left hover:bg-accent", isShown && "lg:bg-accent")}
        >
            <div className="flex items-center justify-between gap-2">
                <span className="truncate font-medium">{row.subject}</span>
                <SupportStateBadge request={row} />
            </div>
            {asSupport && (
                <p className="truncate text-sm">{row.company.name} · {row.createdBy.fullName}</p>
            )}
            <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
                <span className="truncate">
                    {lastByUs ? `${t("chat.you")}: ` : ""}
                    {row.lastMessage?.body}
                </span>
                <span className="shrink-0 text-xs">{formatDate(row.lastMessageAt, i18n.language).date}</span>
            </div>
        </button>
    );
}
