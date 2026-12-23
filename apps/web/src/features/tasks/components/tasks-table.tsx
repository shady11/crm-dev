import {CalendarBlankIcon, ClipboardTextIcon} from "@phosphor-icons/react";
import {Badge} from "@/components/ui/badge.tsx";
import {TableBody, TableCell, TableHead, TableHeader, TableRow} from "@/components/ui/table.tsx";
import {DataTable} from "@/components/shared/data-table.tsx";
import {SortableTableHead} from "@/components/shared/sortable-table-head.tsx";
import {
    TASK_PRIORITY_CLASSES,
    TASK_PRIORITY_LABEL_KEYS,
    TASK_STATUS_CLASSES,
    TASK_STATUS_LABEL_KEYS,
} from "@/features/tasks/types/task.types.ts";
import type {Task, TaskSortField} from "@/features/tasks/api/tasks.api.ts";
import {useTranslation} from "react-i18next";
import type {SortOrder} from "@/hooks/use-sort.ts";
import {useTaskTitle} from "@/features/tasks/hooks/use-task-title.ts";
import {formatDay} from "@/utils/date-formatter.ts";

interface TasksTableProps {
    tasks: Task[];
    isLoading: boolean;
    sortBy: TaskSortField | undefined;
    sortOrder: SortOrder | undefined;
    onSort(field: TaskSortField): void;
    onRowClick(task: Task): void;
}

function isOverdue(task: Task) {
    return !!task.dueDate && new Date(task.dueDate) < new Date() && task.status !== "DONE" && task.status !== "CANCELLED";
}

export function TasksTable({ tasks, isLoading, sortBy, sortOrder, onSort, onRowClick }: TasksTableProps) {
    const { t } = useTranslation("tasks");
    const taskTitle = useTaskTitle();

    return (
        <DataTable
            isLoading={isLoading}
            isEmpty={tasks.length === 0}
            emptyIcon={<ClipboardTextIcon weight="light" />}
            emptyTitle={t("table.emptyTitle")}
            emptyDescription={t("table.emptyDescription")}
            cards={tasks.map((task) => (
                <div
                    key={task.id}
                    className="cursor-pointer rounded-lg border border-secondary p-4"
                    onClick={() => onRowClick(task)}
                >
                    <div className="flex items-start justify-between gap-3">
                        <p className="min-w-0 truncate font-medium">{taskTitle(task)}</p>
                        <div className="flex shrink-0 items-center gap-1.5">
                            <Badge variant="secondary" className={`${TASK_PRIORITY_CLASSES[task.priority]} text-white`}>
                                {t(TASK_PRIORITY_LABEL_KEYS[task.priority])}
                            </Badge>
                            <Badge className={`${TASK_STATUS_CLASSES[task.status]} text-white`}>
                                {t(TASK_STATUS_LABEL_KEYS[task.status])}
                            </Badge>
                        </div>
                    </div>
                    <p className="mt-1 truncate text-sm text-muted-foreground">
                        {task.deal ? t("related.deal", { number: task.deal.dealNumber }) : task.client ? task.client.fullName : task.lead ? task.lead.fullName : "—"}
                    </p>
                    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                        <span className="truncate">{task.assignedTo.fullName}</span>
                        {task.dueDate ? (
                            <span className={`ml-auto flex items-center gap-1.5 ${isOverdue(task) ? "font-medium text-destructive" : ""}`}>
                                <CalendarBlankIcon size={14} />
                                {formatDay(task.dueDate)}
                            </span>
                        ) : <span className="ml-auto">—</span>}
                    </div>
                </div>
            ))}
        >
            <TableHeader>
                <TableRow>
                    <SortableTableHead field="title" sortBy={sortBy} sortOrder={sortOrder} onSort={onSort}>
                        {t("table.title")}
                    </SortableTableHead>
                    <TableHead>{t("table.relatedTo")}</TableHead>
                    <TableHead>{t("table.assignee")}</TableHead>
                    <SortableTableHead field="dueDate" sortBy={sortBy} sortOrder={sortOrder} onSort={onSort}>
                        {t("table.dueDate")}
                    </SortableTableHead>
                    <SortableTableHead field="priority" sortBy={sortBy} sortOrder={sortOrder} onSort={onSort}>
                        {t("table.priority")}
                    </SortableTableHead>
                    <SortableTableHead field="status" sortBy={sortBy} sortOrder={sortOrder} onSort={onSort}>
                        {t("table.status")}
                    </SortableTableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {tasks.map((task) => (
                    <TableRow key={task.id} className="cursor-pointer" onClick={() => onRowClick(task)}>
                        <TableCell className="font-medium">{taskTitle(task)}</TableCell>
                        <TableCell className="text-muted-foreground">
                            {task.deal ? t("related.deal", { number: task.deal.dealNumber }) : task.client ? task.client.fullName : task.lead ? task.lead.fullName : "—"}
                        </TableCell>
                        <TableCell>{task.assignedTo.fullName}</TableCell>
                        <TableCell>
                            {task.dueDate ? (
                                <span className={`flex items-center gap-1.5 ${isOverdue(task) ? "font-medium text-destructive" : ""}`}>
                                    <CalendarBlankIcon size={14} />
                                    {formatDay(task.dueDate)}
                                </span>
                            ) : "—"}
                        </TableCell>
                        <TableCell>
                            <Badge variant="secondary" className={`${TASK_PRIORITY_CLASSES[task.priority]} text-white`}>
                                {t(TASK_PRIORITY_LABEL_KEYS[task.priority])}
                            </Badge>
                        </TableCell>
                        <TableCell>
                            <Badge className={`${TASK_STATUS_CLASSES[task.status]} text-white`}>
                                {t(TASK_STATUS_LABEL_KEYS[task.status])}
                            </Badge>
                        </TableCell>
                    </TableRow>
                ))}
            </TableBody>
        </DataTable>
    );
}