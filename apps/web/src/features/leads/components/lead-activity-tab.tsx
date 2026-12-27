import {useState} from "react";
import {createListCollection} from "@ark-ui/react";
import {useMutation, useQuery, useQueryClient} from "@tanstack/react-query";
import {useTranslation} from "react-i18next";
import {useCan} from "@/features/auth/hooks/use-can.ts";
import {ChatCircleIcon, PhoneCallIcon, UsersIcon} from "@phosphor-icons/react";
import {Button} from "@/components/ui/button.tsx";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select.tsx";
import {Textarea} from "@/components/ui/textarea.tsx";
import {Spinner} from "@/components/ui/spinner.tsx";
import {DateField} from "@/components/shared/date-field.tsx";
import {toast} from "@/components/ui/toast.tsx";
import {
    ContactAttemptType,
    getLeadActivities,
    logLeadContactAttempt,
    type Lead,
} from "@/features/leads/api/leads.api.ts";
import {formatCreatedAt, nextContactToIso} from "@/features/leads/utils/format.ts";
import {useActivityTitle} from "@/features/activities/hooks/use-activity-title.ts";
import {useActivityActor} from "@/features/activities/hooks/use-activity-actor.ts";

const CONTACT_TYPE_ICON: Record<ContactAttemptType, typeof PhoneCallIcon> = {
    [ContactAttemptType.CALL]: PhoneCallIcon,
    [ContactAttemptType.MESSAGE]: ChatCircleIcon,
    [ContactAttemptType.MEETING]: UsersIcon,
};

interface LeadActivityTabProps {
    lead: Lead;
}

// SM-B1: logs a call/message/meeting against a lead in one click, and shows
// the resulting timeline. Before this, the only record of interaction was
// the single freeform comment field, so a lead called five times with no
// answer looked identical to one that had gone cold untouched.
export function LeadActivityTab({lead}: LeadActivityTabProps) {
    const canLog = useCan()("leads.edit");
    const {t, i18n} = useTranslation("leads");
    const activityTitle = useActivityTitle();
    const activityActor = useActivityActor();
    const queryClient = useQueryClient();
    const [type, setType] = useState<ContactAttemptType>(ContactAttemptType.CALL);
    const [note, setNote] = useState("");
    const [nextContactDay, setNextContactDay] = useState("");

    const activitiesQuery = useQuery({
        queryKey: ["leads", lead.id, "activities"],
        queryFn: () => getLeadActivities(lead.id),
    });

    const logMutation = useMutation({
        mutationFn: () =>
            logLeadContactAttempt(lead.id, {
                type,
                note: note.trim() || undefined,
                nextContactAt: nextContactDay ? nextContactToIso(nextContactDay) : undefined,
            }),
        onSuccess: async () => {
            setNote("");
            setNextContactDay("");
            await queryClient.invalidateQueries({queryKey: ["leads", lead.id, "activities"]});
            // Last/next contact dates on the lead itself, and the dashboard's follow-up list.
            await queryClient.invalidateQueries({queryKey: ["leads"]});
            await queryClient.invalidateQueries({queryKey: ["dashboard"]});
            toast.success({title: t("activityTab.logSuccess")});
        },
        onError: () => {
            toast.error({title: t("activityTab.logError")});
        },
    });

    const typeCollection = createListCollection({
        items: [
            {label: t("activityTab.type.call"), value: ContactAttemptType.CALL},
            {label: t("activityTab.type.message"), value: ContactAttemptType.MESSAGE},
            {label: t("activityTab.type.meeting"), value: ContactAttemptType.MEETING},
        ],
    });

    // On phones a swipe that starts on the form must not close the sheet and lose the note.
    return (
        <div className="space-y-4">
            {canLog ? (
            <div data-no-drag className="rounded-lg border border-secondary p-3 space-y-3">
                <Select
                    collection={typeCollection}
                    value={[type]}
                    onValueChange={(item) => setType(item.value[0] as ContactAttemptType)}
                >
                    <SelectTrigger className="w-full">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        {typeCollection.items.map((item) => (
                            <SelectItem key={item.value} item={item}>
                                {item.label}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>

                <Textarea
                    rows={2}
                    placeholder={t("activityTab.notePlaceholder")}
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                />

                <div className="space-y-1">
                    <p className="text-xs text-muted-foreground">{t("activityTab.nextContact")}</p>
                    <DateField value={nextContactDay} onChange={setNextContactDay} clearable />
                </div>

                <Button
                    size="sm"
                    className="w-full"
                    disabled={logMutation.isPending}
                    onClick={() => logMutation.mutate()}
                >
                    {logMutation.isPending ? t("activityTab.logging") : t("activityTab.logButton")}
                </Button>
            </div>
            ) : null}

            {activitiesQuery.isLoading ? (
                <div className="flex justify-center py-6">
                    <Spinner className="size-5" />
                </div>
            ) : !activitiesQuery.data || activitiesQuery.data.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">{t("activityTab.empty")}</p>
            ) : (
                <div className="flex flex-col divide-y">
                    {activitiesQuery.data.map((activity) => {
                        const Icon =
                            activity.type in CONTACT_TYPE_ICON
                                ? CONTACT_TYPE_ICON[activity.type as ContactAttemptType]
                                : ChatCircleIcon;
                        const created = formatCreatedAt(activity.createdAt, i18n.language);

                        return (
                            <div key={activity.id} className="flex gap-3 py-3 text-sm">
                                <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                                <div className="min-w-0 flex-1">
                                    <p className="font-medium">{activityTitle(activity)}</p>
                                    {activity.description && (
                                        <p className="text-muted-foreground">{activity.description}</p>
                                    )}
                                    <p className="text-xs text-muted-foreground">
                                        {activityActor(activity, t("activityTab.system"))} ·{" "}
                                        {t("overview.createdAt", {date: created.date, time: created.time})}
                                    </p>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
