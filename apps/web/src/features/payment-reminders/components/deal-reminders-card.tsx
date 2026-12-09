import {useQuery} from "@tanstack/react-query";
import {useTranslation} from "react-i18next";
import {Badge} from "@/components/ui/badge.tsx";
import {Card, CardContent, CardHeader, CardTitle} from "@/components/ui/card.tsx";
import {formatDate} from "@/utils/date-formatter.ts";
import {getPaymentReminders, PAYMENT_REMINDERS_QUERY_KEY, type PaymentReminder} from "../api/payment-reminders.api";

const STATUS_VARIANT: Record<string, "success" | "warning" | "destructive" | "secondary"> = {
    SENT: "success",
    DELIVERED: "success",
    AWAITING_MANAGER: "warning",
    FAILED: "destructive",
    SKIPPED: "secondary",
    QUEUED: "secondary",
};

/** Every payment reminder of a deal: when, which one, and how it went out (or didn't). */
export function DealRemindersCard({dealId}: {dealId: string}) {
    const {t, i18n} = useTranslation("reminders");
    const query = useQuery({
        queryKey: [...PAYMENT_REMINDERS_QUERY_KEY, "deal", dealId],
        queryFn: () => getPaymentReminders({dealId}),
    });
    const reminders = query.data ?? [];

    if (reminders.length === 0) return null;

    return (
        <Card className="border pt-0">
            <CardHeader className="border-b py-4">
                <CardTitle>{t("deal.title")}</CardTitle>
            </CardHeader>
            <CardContent className="divide-y p-0">
                {reminders.map((reminder) => (
                    <div key={reminder.id} className="flex flex-wrap items-center justify-between gap-2 px-6 py-3 text-sm">
                        <div className="space-y-0.5">
                            <p className="font-medium">{t(`stage.${reminder.templateKey}`, {defaultValue: reminder.templateKey})}</p>
                            <p className="text-muted-foreground text-xs">{detail(reminder, t, i18n.language)}</p>
                        </div>
                        <Badge variant={STATUS_VARIANT[reminder.status] ?? "secondary"}>{t(`statusLabel.${reminder.status}`)}</Badge>
                    </div>
                ))}
            </CardContent>
        </Card>
    );
}

function detail(reminder: PaymentReminder, t: (key: string, values?: Record<string, unknown>) => string, language: string) {
    const at = (iso: string) => {
        const {date, time} = formatDate(iso, language);
        return `${date}, ${time}`;
    };
    if (reminder.status === "SENT" || reminder.status === "DELIVERED") {
        const how = t(`channel.${reminder.channel}`);
        return reminder.sentBy
            ? t("deal.sentBy", {how, name: reminder.sentBy.fullName, date: at(reminder.sentAt ?? reminder.createdAt)})
            : t("deal.sentAutomatically", {how, date: at(reminder.sentAt ?? reminder.createdAt)});
    }
    return t("deal.created", {date: at(reminder.createdAt)});
}
