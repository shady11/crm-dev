import {useState} from "react";
import {useMutation, useQueryClient} from "@tanstack/react-query";
import {useTranslation} from "react-i18next";
import {WhatsappLogoIcon, CopyIcon, PhoneIcon} from "@phosphor-icons/react";
import {Button} from "@/components/ui/button.tsx";
import {toast} from "@/components/ui/toast.tsx";
import {apiErrorMessage} from "@/lib/api-error.ts";
import {useCan} from "@/features/auth/hooks/use-can.ts";
import {formatDate} from "@/utils/date-formatter.ts";
import {
    markReminderSent,
    PAYMENT_REMINDERS_QUERY_KEY,
    type ManualChannel,
    type TaskReminder,
} from "../api/payment-reminders.api";
import {phoneLink, whatsappLink} from "../utils/contact-links";

type Props = {
    reminder: TaskReminder;
    /** Without the message text: a row in a list, where it would crowd. */
    compact?: boolean;
};

/**
 * Sending a payment reminder by hand: WhatsApp opens a chat with the
 * client and the reminder already typed (the manager presses Send), Call
 * dials them, Copy takes the text anywhere else. Each one records the
 * reminder as sent that way, and closes the manager's reminder task.
 */
export function ReminderActions({reminder: initial, compact}: Props) {
    const {t, i18n} = useTranslation("reminders");
    const can = useCan();
    const queryClient = useQueryClient();
    const [reminder, setReminder] = useState(initial);
    const client = reminder.recipientClient;
    const chatNumber = client.whatsapp || client.phone;

    const mark = useMutation({
        mutationFn: (channel: ManualChannel) => markReminderSent(reminder.id, channel),
        onSuccess: (sent) => {
            setReminder((previous) => ({...previous, ...sent}));
            void queryClient.invalidateQueries({queryKey: PAYMENT_REMINDERS_QUERY_KEY});
            void queryClient.invalidateQueries({queryKey: ["tasks"]});
            toast.success({title: t(`toasts.marked.${sent.channel}`, {defaultValue: t("toasts.marked.OTHER")})});
        },
        onError: (error) => toast.error({title: t("toasts.error"), description: apiErrorMessage(error)}),
    });

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(reminder.body);
            mark.mutate("OTHER");
        } catch {
            toast.error({title: t("toasts.copyError")});
        }
    };

    const canSend = can("deals.manage_payments");

    return (
        <div className="space-y-3">
            <p className="text-muted-foreground text-xs">{statusLine(reminder, t, i18n.language)}</p>

            {!compact && (
                <p className="bg-muted/50 whitespace-pre-wrap rounded-lg border p-3 text-sm">{reminder.body}</p>
            )}

            {canSend && (
                <div className="flex flex-wrap gap-2">
                    <Button size="sm" asChild>
                        <a
                            href={whatsappLink(chatNumber, reminder.body)}
                            target="_blank"
                            rel="noreferrer"
                            onClick={() => mark.mutate("WHATSAPP")}
                        >
                            <WhatsappLogoIcon className="size-4" />
                            {t("actions.whatsapp")}
                        </a>
                    </Button>
                    <Button size="sm" variant="outline" asChild>
                        <a href={phoneLink(client.phone)} onClick={() => mark.mutate("PHONE_CALL")}>
                            <PhoneIcon className="size-4" />
                            {t("actions.call")}
                        </a>
                    </Button>
                    <Button size="sm" variant="ghost" disabled={mark.isPending} onClick={() => void copy()}>
                        <CopyIcon className="size-4" />
                        {t("actions.copy")}
                    </Button>
                </div>
            )}
        </div>
    );
}

function statusLine(reminder: TaskReminder, t: (key: string, values?: Record<string, unknown>) => string, language: string) {
    const when = reminder.sentAt ? formatDate(reminder.sentAt, language) : null;
    const date = when ? `${when.date}, ${when.time}` : "";

    if (reminder.status === "SENT" || reminder.status === "DELIVERED") {
        return reminder.sentBy
            ? t(`status.sentBy.${reminder.channel}`, {name: reminder.sentBy.fullName, date})
            : t(`status.sentAutomatically.${reminder.channel}`, {date, defaultValue: t("status.sentAutomatically.EMAIL", {date})});
    }
    if (reminder.status === "SKIPPED") return t("status.skipped");
    return t("status.waiting", {name: reminder.recipientClient.fullName});
}
