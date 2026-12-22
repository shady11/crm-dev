import {useEffect, useRef, useState} from "react";
import {useMutation, useQuery, useQueryClient} from "@tanstack/react-query";
import {useTranslation} from "react-i18next";
import {SendIcon} from "lucide-react";
import {Button} from "@/components/ui/button.tsx";
import {Spinner} from "@/components/ui/spinner.tsx";
import {Textarea} from "@/components/ui/textarea.tsx";
import {toast} from "@/components/ui/toast.tsx";
import {PageError} from "@/components/shared/page-query-state.tsx";
import {useCan} from "@/features/auth/hooks/use-can.ts";
import {getInstagramConversation, sendInstagramMessage} from "@/features/instagram/api/instagram.api.ts";
import {apiErrorMessage} from "@/lib/api-error.ts";
import {cn} from "@/lib/utils";
import {formatDate} from "@/utils/date-formatter.ts";

const REFRESH_MS = 15_000;
/** Instagram counts bytes, and a Cyrillic letter is two. */
const MAX_BYTES = 1000;

/** One Direct conversation with a reply box: in the inbox and on the lead. */
export function InstagramChat({conversationId}: {conversationId: string}) {
    const {t, i18n} = useTranslation("instagram");
    const queryClient = useQueryClient();
    const canReply = useCan()("leads.edit");
    const [text, setText] = useState("");
    const listRef = useRef<HTMLDivElement>(null);

    const queryKey = ["instagram", "conversation", conversationId];
    const query = useQuery({
        queryKey,
        queryFn: () => getInstagramConversation(conversationId),
        refetchInterval: REFRESH_MS,
    });

    const sendMutation = useMutation({
        mutationFn: () => sendInstagramMessage(conversationId, text.trim()),
        onSuccess: async (conversation) => {
            setText("");
            queryClient.setQueryData(queryKey, conversation);
            await queryClient.invalidateQueries({queryKey: ["instagram", "conversations"]});
            await queryClient.invalidateQueries({queryKey: ["leads"]});
        },
        onError: (error) => toast.error({title: t("chat.sendError"), description: apiErrorMessage(error)}),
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

    const {messages, connected, replyUntil} = query.data;
    const windowOpen = !!replyUntil && new Date(replyUntil) > new Date();
    const tooLong = new TextEncoder().encode(text.trim()).length > MAX_BYTES;
    const canSend = !!text.trim() && !tooLong && !sendMutation.isPending;

    return (
        <div className="flex min-h-0 flex-col gap-3">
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
                                {message.sentBy ? `${message.sentBy.fullName} · ` : ""}
                                {sent.date}, {sent.time}
                            </p>
                        </div>
                    );
                })}
            </div>

            {!canReply ? null : !connected ? (
                <p className="text-sm text-muted-foreground">{t("chat.disconnected")}</p>
            ) : !windowOpen ? (
                <p className="text-sm text-muted-foreground">{t("chat.windowClosed")}</p>
            ) : (
                <form
                    className="flex items-end gap-2"
                    onSubmit={(event) => {
                        event.preventDefault();
                        if (canSend) sendMutation.mutate();
                    }}
                >
                    <div className="min-w-0 flex-1 space-y-1">
                        <Textarea
                            rows={2}
                            aria-label={t("chat.placeholder")}
                            placeholder={t("chat.placeholder")}
                            value={text}
                            onChange={(event) => setText(event.target.value)}
                        />
                        {tooLong && <p className="text-sm text-destructive">{t("chat.tooLong")}</p>}
                    </div>
                    <Button type="submit" size="icon-md" aria-label={t("chat.send")} title={t("chat.send")} disabled={!canSend}>
                        {sendMutation.isPending ? <Spinner className="size-4" /> : <SendIcon className="size-4" />}
                    </Button>
                </form>
            )}
        </div>
    );
}
