import {Link} from "react-router-dom";
import {useQuery} from "@tanstack/react-query";
import {useTranslation} from "react-i18next";
import {BellRingingIcon} from "@phosphor-icons/react";
import {Badge} from "@/components/ui/badge.tsx";
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from "@/components/ui/card.tsx";
import {useCompanyFormatters} from "@/features/auth/hooks/use-company-formatters.ts";
import {paths} from "@/routes/paths.ts";
import {formatDay} from "@/utils/date-formatter.ts";
import {getPaymentReminders, PAYMENT_REMINDERS_QUERY_KEY} from "../api/payment-reminders.api";
import {ReminderActions} from "./reminder-actions";

/**
 * Payment reminders no gateway could send, waiting for someone to send
 * them by hand: one row each, with the WhatsApp/Call/Copy buttons, so the
 * day's reminders take a few minutes. A sales manager sees their own
 * deals'; a team lead their branch's; the rest the whole company's.
 * Hidden when there are none.
 */
export function RemindersToSendCard() {
    const {t} = useTranslation("reminders");
    const {formatCurrency} = useCompanyFormatters();
    const query = useQuery({queryKey: [...PAYMENT_REMINDERS_QUERY_KEY, "to-send"], queryFn: () => getPaymentReminders()});
    const reminders = query.data ?? [];

    if (reminders.length === 0) return null;

    return (
        <Card className="border pt-0">
            <CardHeader className="border-b py-4">
                <CardTitle className="flex items-center gap-2">
                    <BellRingingIcon className="size-4" />
                    {t("toSend.title", {count: reminders.length})}
                </CardTitle>
                <CardDescription>{t("toSend.description")}</CardDescription>
            </CardHeader>
            <CardContent className="divide-y p-0">
                {reminders.map((reminder) => {
                    const schedule = reminder.paymentSchedule;
                    return (
                        <div key={reminder.id} className="flex flex-col gap-3 px-6 py-4 lg:flex-row lg:items-center lg:justify-between">
                            <div className="min-w-0 space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-medium">{reminder.recipientClient.fullName}</span>
                                    <Badge variant={reminder.templateKey.startsWith("payment_overdue") ? "destructive" : "warning"}>
                                        {t(`stage.${reminder.templateKey}`, {defaultValue: reminder.templateKey})}
                                    </Badge>
                                </div>
                                {schedule && (
                                    <p className="text-muted-foreground text-sm">
                                        <Link to={paths.deals.payments(schedule.deal.id)} className="hover:underline">
                                            {schedule.deal.dealNumber}
                                        </Link>
                                        {" · "}
                                        {formatCurrency(Number(schedule.amount))}
                                        {" · "}
                                        {t("toSend.due", {date: formatDay(schedule.dueDate, {utc: true})})}
                                        {schedule.deal.manager ? ` · ${schedule.deal.manager.fullName}` : ""}
                                    </p>
                                )}
                            </div>
                            <ReminderActions reminder={reminder} compact />
                        </div>
                    );
                })}
            </CardContent>
        </Card>
    );
}
