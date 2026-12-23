import {useState} from "react";
import {CheckCircleIcon, ClockIcon, XCircleIcon} from "@phosphor-icons/react";
import {CircleIcon} from "@/components/ui/line-icons.tsx";
import {Badge} from "@/components/ui/badge.tsx";
import {Button} from "@/components/ui/button.tsx";
import {Card, CardContent, CardHeader, CardTitle} from "@/components/ui/card.tsx";
import {TaskFormSheet} from "@/features/tasks/components/task-form-sheet.tsx";
import {TaskDetailsSheet} from "@/features/tasks/components/task-details-sheet.tsx";
import {useAuth} from "@/features/auth/hooks/use-auth.ts";
import {canCreateTask} from "@/features/tasks/utils/task-access.ts";
import {useDealTasks} from "@/features/tasks/hooks/use-deal-tasks.ts";
import {useTaskActions} from "@/features/tasks/hooks/use-task-actions.ts";
import {TASK_STATUS_CLASSES, TASK_STATUS_LABEL_KEYS} from "@/features/tasks/types/task.types.ts";
import type {Task, TaskPayload} from "@/features/tasks/api/tasks.api.ts";
import {formatDate} from "@/utils/date-formatter.ts";
import {useTranslation} from "react-i18next";
import {useTaskTitle} from "@/features/tasks/hooks/use-task-title.ts";

const ICONS: Record<string, typeof CircleIcon> = {
    TODO: CircleIcon,
    IN_PROGRESS: ClockIcon,
    DONE: CheckCircleIcon,
    CANCELLED: XCircleIcon,
};

export function DealTasksCard({ dealId }: { dealId: string }) {
    const { t, i18n } = useTranslation("tasks");
    const taskTitle = useTaskTitle();

    const { tasks, isLoading } = useDealTasks(dealId);
    const actions = useTaskActions();

    const [formOpen, setFormOpen] = useState(false);
    const [editingTask, setEditingTask] = useState<Task | null>(null);
    const [viewingTask, setViewingTask] = useState<Task | null>(null);
    const [detailsOpen, setDetailsOpen] = useState(false);
    const { user } = useAuth();

    const openDetails = (task: Task) => { setViewingTask(task); setDetailsOpen(true); };
    const openCreate = () => { setEditingTask(null); setFormOpen(true); };
    const openEdit = (task: Task) => { setDetailsOpen(false); setEditingTask(task); setFormOpen(true); };
    const closeForm = () => { setFormOpen(false); setEditingTask(null); actions.create.reset(); actions.update.reset(); };

    const handleSubmit = (payload: TaskPayload) => {
        if (editingTask) {
            actions.update.mutate({ id: editingTask.id, payload }, { onSuccess: closeForm });
            return;
        }
        // dealId прокидывается здесь, а не через форму — форма его не знает и не должна
        actions.create.mutate({ ...payload, dealId }, { onSuccess: closeForm });
    };

    return (
        <Card className="border pt-0">
            <CardHeader className="flex items-center justify-between border-b py-4">
                <CardTitle className="text-sm text-muted-foreground">
                    {tasks.length > 0 ? t("dealCard.titleWithCount", { count: tasks.length }) : t("dealCard.title")}
                </CardTitle>
                {canCreateTask(user) && (
                    <Button variant="secondary" size="sm" onClick={openCreate}>
                        {t("dealCard.addTask")}
                    </Button>
                )}
            </CardHeader>
            <CardContent>
                {isLoading ? null : tasks.length === 0 ? (
                    <p className="py-6 text-center text-sm text-muted-foreground">{t("dealCard.empty")}</p>
                ) : (
                    <div className="flex flex-col divide-y">
                        {tasks.map((task) => {
                            const Icon = ICONS[task.status] ?? CircleIcon;
                            return (
                                <div
                                    key={task.id}
                                    className="flex cursor-pointer items-center gap-3 py-2.5 text-sm"
                                    onClick={() => openDetails(task)}
                                >
                                    <Icon size={16} className="shrink-0 text-muted-foreground" />
                                    <div className="min-w-0 flex-1">
                                        <p className="truncate font-medium">{taskTitle(task)}</p>
                                        <p className="truncate text-xs text-muted-foreground">
                                            {task.assignedTo.fullName}
                                            {task.dueDate && ` · ${formatDate(task.dueDate, i18n.language).date}`}
                                        </p>
                                    </div>
                                    <Badge className={`${TASK_STATUS_CLASSES[task.status]} shrink-0 text-white`}>
                                        {t(TASK_STATUS_LABEL_KEYS[task.status])}
                                    </Badge>
                                </div>
                            );
                        })}
                    </div>
                )}
            </CardContent>

            <TaskDetailsSheet
                open={detailsOpen}
                task={viewingTask}
                onOpenChange={setDetailsOpen}
                onEdit={openEdit}
            />

            <TaskFormSheet
                open={formOpen}
                task={editingTask}
                isSubmitting={actions.create.isPending || actions.update.isPending}
                hasError={actions.create.isError || actions.update.isError}
                onClose={closeForm}
                onSubmit={handleSubmit}
            />
        </Card>
    );
}