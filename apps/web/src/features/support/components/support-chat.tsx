import {type FormEvent, useEffect, useRef, useState} from "react";
import {Link} from "react-router-dom";
import {useMutation, useQuery, useQueryClient} from "@tanstack/react-query";
import {useTranslation} from "react-i18next";
import {PaperPlaneRightIcon} from "@phosphor-icons/react";
import {PageError} from "@/components/shared/page-query-state.tsx";
import {Button} from "@/components/ui/button.tsx";
import {Card} from "@/components/ui/card.tsx";
import {ArrowLeftIcon, CheckIcon} from "@/components/ui/line-icons.tsx";
import {Spinner} from "@/components/ui/spinner.tsx";
import {Textarea} from "@/components/ui/textarea.tsx";
import {toast} from "@/components/ui/toast.tsx";
import {apiErrorMessage} from "@/lib/api-error.ts";
import {cn} from "@/lib/utils";
import {formatDate} from "@/utils/date-formatter.ts";
import {closeSupportRequest, getSupportRequest, replyToSupportRequest, type SupportRequest} from "../api/support.api";
import {SupportStateBadge} from "./support-state-badge";

const REFRESH_MS = 15_000;

type Props = {
    requestId: string;
    /** The operator answers as support; a company writes to it. */
    asSupport: boolean;
    /** Phones only, where the conversation takes the list's place. */
    onBack: () => void;
    /** Keeps this conversation open when answering moves it out of the filtered list. */
    onChanged: () => void;
};

export function SupportChat({requestId, asSupport, onBack, onChanged}: Props) {
    const {t, i18n} = useTranslation("support");
    const queryClient = useQueryClient();
    const listRef = useRef<HTMLDivElement>(null);
    const [text, setText] = useState("");
    const queryKey = ["support", "request", requestId];

    const query = useQuery({
        queryKey,
        queryFn: () => getSupportRequest(requestId),
        refetchInterval: REFRESH_MS,
    });

    // Newest message in view, on opening and whenever one arrives.
    const lastId = query.data?.messages.at(-1)?.id;
    useEffect(() => {
        const list = listRef.current;
        if (list) list.scrollTop = list.scrollHeight;
    }, [lastId]);

    function onSaved(request: SupportRequest) {
        queryClient.setQueryData(queryKey, request);
        void queryClient.invalidateQueries({queryKey: ["support", "requests"]});
        onChanged();
    }
    const onError = (error: Error) => toast.error({title: t("chat.error"), description: apiErrorMessage(error)});

    const reply = useMutation({
        mutationFn: (message: string) => replyToSupportRequest(requestId, message),
        onSuccess: (request) => {
            setText("");
            onSaved(request);
        },
        onError,
    });
    const close = useMutation({mutationFn: () => closeSupportRequest(requestId), onSuccess: onSaved, onError});

    const back = (
        <Button variant="ghost" size="sm" className="-ml-2 self-start lg:hidden" onClick={onBack}>
            <ArrowLeftIcon className="size-4" />
            {t("chat.back")}
        </Button>
    );

    if (query.isLoading) {
        return <div className="flex justify-center py-16"><Spinner className="size-6" /></div>;
    }
    if (!query.data) {
        return (
            <div className="flex flex-col">
                {back}
                <PageError onRetry={() => void query.refetch()} />
            </div>
        );
    }

    const request = query.data;
    const isClosed = request.status === "CLOSED";

    function submit(event: FormEvent) {
        event.preventDefault();
        if (text.trim() && !reply.isPending) reply.mutate(text.trim());
    }

    return (
        <Card className="min-w-0 gap-4 px-4 py-4">
            {back}
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                    <h3 className="font-semibold break-words">{request.subject}</h3>
                    <p className="text-sm text-muted-foreground">
                        {asSupport && (
                            <>
                                <Link to={`/companies/${request.company.id}`} className="font-medium text-foreground hover:underline">
                                    {request.company.name}
                                </Link>
                                {" · "}
                            </>
                        )}
                        {request.createdBy.fullName}
                    </p>
                </div>
                <div className="flex items-center gap-2">
                    <SupportStateBadge request={request} />
                    {!isClosed && (
                        <Button size="sm" variant="outline" disabled={close.isPending} onClick={() => close.mutate()}>
                            <CheckIcon className="size-4" />
                            {t("chat.close")}
                        </Button>
                    )}
                </div>
            </div>

            <div ref={listRef} className="flex max-h-[50vh] min-h-40 flex-col gap-3 overflow-y-auto rounded-lg border border-secondary p-3">
                {request.messages.map((message) => {
                    const sent = formatDate(message.createdAt, i18n.language);
                    const ours = message.fromSupport === asSupport;
                    return (
                        <div key={message.id} className={cn("flex max-w-[85%] flex-col gap-0.5", ours ? "items-end self-end" : "self-start")}>
                            <p
                                className={cn(
                                    "rounded-lg border px-3 py-2 text-sm break-words whitespace-pre-wrap",
                                    ours ? "border-secondary bg-secondary text-secondary-foreground" : "bg-background",
                                )}
                            >
                                {message.body}
                            </p>
                            <p className="text-xs text-muted-foreground">
                                {message.authorName ?? t("chat.support")} · {sent.date}, {sent.time}
                            </p>
                        </div>
                    );
                })}
            </div>

            <form onSubmit={submit} className="space-y-2">
                {isClosed && <p className="text-sm text-muted-foreground">{t("chat.closedHint")}</p>}
                <Textarea
                    rows={3}
                    maxLength={4000}
                    value={text}
                    aria-label={t("chat.placeholder")}
                    placeholder={t("chat.placeholder")}
                    onChange={(event) => setText(event.target.value)}
                />
                <div className="flex justify-end">
                    <Button type="submit" disabled={!text.trim() || reply.isPending}>
                        <PaperPlaneRightIcon className="size-4" />
                        {t("chat.send")}
                    </Button>
                </div>
            </form>
        </Card>
    );
}
