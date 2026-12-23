import {useEffect, useRef} from "react";
import {useQuery} from "@tanstack/react-query";
import {useTranslation} from "react-i18next";
import {Spinner} from "@/components/ui/spinner.tsx";
import {PageError} from "@/components/shared/page-query-state.tsx";
import {getInstagramConversation} from "@/features/instagram/api/instagram.api.ts";
import {cn} from "@/lib/utils";
import {formatDate} from "@/utils/date-formatter.ts";

const REFRESH_MS = 15_000;

/** One Direct conversation, to read: in the inbox and on the lead. */
export function InstagramChat({conversationId}: {conversationId: string}) {
    const {t, i18n} = useTranslation("instagram");
    const listRef = useRef<HTMLDivElement>(null);

    const query = useQuery({
        queryKey: ["instagram", "conversation", conversationId],
        queryFn: () => getInstagramConversation(conversationId),
        refetchInterval: REFRESH_MS,
    });

    // Newest message in view, on opening and whenever one arrives.
    const lastId = query.data?.messages.at(-1)?.id;
    useEffect(() => {
        const list = listRef.current;
        if (list) list.scrollTop = list.scrollHeight;
    }, [lastId]);

    if (query.isLoading) {
        return (
            <div className="flex justify-center py-10">
                <Spinner className="size-5" />
            </div>
        );
    }
    if (!query.data) return <PageError onRetry={() => void query.refetch()} />;

    const {messages} = query.data;

    return (
        <div ref={listRef} className="flex max-h-[50vh] min-h-40 flex-col gap-2 overflow-y-auto rounded-lg border border-secondary p-3">
            {messages.map((message) => {
                const sent = formatDate(message.sentAt, i18n.language);
                const ours = message.direction === "OUT";
                return (
                    <div key={message.id} className={cn("flex max-w-[85%] flex-col gap-0.5", ours ? "self-end items-end" : "self-start")}>
                        <p
                            className={cn(
                                "rounded-lg border px-3 py-2 text-sm break-words whitespace-pre-wrap",
                                ours ? "border-secondary bg-secondary text-secondary-foreground" : "bg-background",
                                !message.text && "text-muted-foreground italic",
                            )}
                        >
                            {message.text ?? t("chat.attachment")}
                        </p>
                        <p className="text-xs text-muted-foreground">
                            {sent.date}, {sent.time}
                        </p>
                    </div>
                );
            })}
        </div>
    );
}
