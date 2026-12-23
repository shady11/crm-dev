import {CheckCircleIcon, ClockIcon, XCircleIcon} from "@phosphor-icons/react";
import {CircleIcon} from "@/components/ui/line-icons.tsx";
import {Card, CardContent} from "@/components/ui/card.tsx";
import {TASK_STATUS_CLASSES, TASK_STATUS_LABEL_KEYS, type TaskStatus} from "@/features/tasks/types/task.types.ts";
import {useTranslation} from "react-i18next";

const ICONS: Record<TaskStatus, typeof CircleIcon> = {
    TODO: CircleIcon,
    IN_PROGRESS: ClockIcon,
    DONE: CheckCircleIcon,
    CANCELLED: XCircleIcon,
};

export function TaskStatusCard({ status, count }: { status: TaskStatus; count: number }) {
    const { t } = useTranslation("tasks");

    const Icon = ICONS[status];

    return (
        <Card className="border">
            <CardContent className="flex items-center gap-3">
                <div className={`icon-tile flex size-7 shrink-0 items-center justify-center ${TASK_STATUS_CLASSES[status]}`}>
                    <Icon size={16} />
                </div>
                <div>
                    <h3 className="font-medium">{t(TASK_STATUS_LABEL_KEYS[status])}</h3>
                    <p className="text-sm text-muted-foreground">{t("statusCard.count", { count })}</p>
                </div>
            </CardContent>
        </Card>
    );
}