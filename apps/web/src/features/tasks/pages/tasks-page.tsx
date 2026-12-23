import {useState} from "react";
import {GridFourIcon} from "@phosphor-icons/react";
import {ListIcon} from "@/components/ui/line-icons.tsx";
import {ToggleGroup, ToggleGroupItem} from "@/components/ui/toggle-group.tsx";
import {TaskStatusCardsGrid} from "@/features/tasks/components/task-status-cards-grid.tsx";
import {TasksToolbar} from "@/features/tasks/components/tasks-toolbar.tsx";
import {TasksTable} from "@/features/tasks/components/tasks-table.tsx";
import {TasksPagination} from "@/features/tasks/components/tasks-pagination.tsx";
import {TaskKanbanBoard} from "@/features/tasks/components/task-kanban-board.tsx";
import {TaskFormSheet} from "@/features/tasks/components/task-form-sheet.tsx";
import {TaskOutcomeDialog} from "@/features/tasks/components/task-outcome-dialog.tsx";
import {TaskDetailsSheet} from "@/features/tasks/components/task-details-sheet.tsx";
import {useTasksList} from "@/features/tasks/hooks/use-tasks-list.ts";
import {useTaskActions} from "@/features/tasks/hooks/use-task-actions.ts";
import {getTask, type Task, type TaskPayload} from "@/features/tasks/api/tasks.api.ts";
import {TASK_TERMINAL_STATUSES, type TaskStatus} from "@/features/tasks/types/task.types.ts";
import {useTranslation} from "react-i18next";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {useSearchParams} from "react-router-dom";

type TasksView = "table" | "board";

export function TasksPage() {
    const { t } = useTranslation("tasks");
    const { filters, pagination, table, statusSummary } = useTasksList();
    const actions = useTaskActions();

    const [view, setView] = useState<TasksView>("board");
    const [formOpen, setFormOpen] = useState(false);
    const [editingTask, setEditingTask] = useState<Task | null>(null);
    const [viewingTask, setViewingTask] = useState<Task | null>(null);
    const [detailsOpen, setDetailsOpen] = useState(false);
    const queryClient = useQueryClient();
    const [pendingClose, setPendingClose] = useState<{ taskId: string; status: TaskStatus } | null>(null);

    // ?task=<id> opens that task's details: where the header's island and the
    // dashboard point. The URL updates a moment after the sheet is told to
    // close; until then closedLinkId keeps it shut.
    const [searchParams, setSearchParams] = useSearchParams();
    const taskParam = searchParams.get("task");
    const [closedLinkId, setClosedLinkId] = useState<string | null>(null);
    if (closedLinkId && !taskParam) setClosedLinkId(null);
    const linkedTaskId = taskParam === closedLinkId ? null : taskParam;
    const linkedTask = useQuery({
        queryKey: ["tasks", "detail", linkedTaskId],
        queryFn: () => getTask(linkedTaskId!),
        enabled: !!linkedTaskId,
    }).data;
    // Kept after the link is gone, so the sheet doesn't empty while it closes.
    if (linkedTask && linkedTask !== viewingTask) setViewingTask(linkedTask);

    const closeDetails = () => {
        setDetailsOpen(false);
        if (!linkedTaskId) return;
        setClosedLinkId(linkedTaskId);
        setSearchParams((prev) => {
            const params = new URLSearchParams(prev);
            params.delete("task");
            return params;
        }, { replace: true });
    };

    const openDetails = (task: Task) => { setViewingTask(task); setDetailsOpen(true); };
    const openCreate = () => { setEditingTask(null); setFormOpen(true); };
    const openEdit = (task: Task) => { closeDetails(); setEditingTask(task); setFormOpen(true); };
    const closeForm = () => { setFormOpen(false); setEditingTask(null); actions.create.reset(); actions.update.reset(); };

    // A drag onto Done/Cancelled needs an outcome (the API rejects the
    // transition without one) — every other status change goes straight
    // through, same as before.
    const handleStatusChange = (taskId: string, status: TaskStatus) => {
        if (TASK_TERMINAL_STATUSES.includes(status)) {
            setPendingClose({ taskId, status });
            return;
        }
        actions.changeStatus.mutate({ id: taskId, status });
    };

    const confirmClose = (outcome: string) => {
        if (!pendingClose) return;
        actions.changeStatus.mutate(
            { id: pendingClose.taskId, status: pendingClose.status, outcome },
            { onSuccess: () => setPendingClose(null) },
        );
    };

    const handleSubmit = (payload: TaskPayload) => {
        if (editingTask) {
            actions.update.mutate({ id: editingTask.id, payload }, { onSuccess: closeForm });
            return;
        }
        actions.create.mutate(payload, { onSuccess: closeForm });
    };

    return (
        <div className="space-y-6">
            <div className="flex items-start justify-between gap-4">
                <h2 className="text-2xl font-bold tracking-tight">{t("page.title")}</h2>

                <ToggleGroup
                    size="sm"
                    multiple={false}
                    value={[view]}
                    onValueChange={({ value }) => setView((value[0] as TasksView) ?? "board")}
                >
                    <ToggleGroupItem value="board" aria-label={t("kanban.boardView")}><GridFourIcon className="size-3.5" /></ToggleGroupItem>
                    <ToggleGroupItem value="table" aria-label={t("kanban.tableView")}><ListIcon className="size-3.5" /></ToggleGroupItem>
                </ToggleGroup>
            </div>

            <TaskStatusCardsGrid countsByStatus={statusSummary.countsByStatus} />

            <div className="space-y-4">
                <TasksToolbar
                    statusFilter={filters.statusFilter}
                    onStatusFilterChange={filters.setStatusFilter}
                    assignedToId={filters.assignedToId}
                    onAssignedToIdChange={filters.setAssignedToId}
                    branchId={filters.branchId}
                    onBranchIdChange={filters.setBranchId}
                    search={filters.search}
                    onSearchChange={filters.setSearch}
                    onAddTask={openCreate}
                    hideStatusFilter={view === "board"}
                />

                {view === "table" ? (
                    <>
                        <TasksTable
                            tasks={table.tasks}
                            isLoading={table.isLoading}
                            sortBy={table.sortBy}
                            sortOrder={table.sortOrder}
                            onSort={table.toggleSort}
                            onRowClick={openDetails}
                        />
                        <TasksPagination
                            page={pagination.page}
                            limit={pagination.limit}
                            total={pagination.total}
                            onPageChange={pagination.setPage}
                            onLimitChange={pagination.setLimit}
                        />
                    </>
                ) : (
                    <TaskKanbanBoard
                        search={filters.search}
                        assignedToId={filters.assignedToId}
                        branchId={filters.branchId}
                        onStatusChange={handleStatusChange}
                        onCardClick={openDetails}
                    />
                )}
            </div>

            <TaskDetailsSheet
                open={detailsOpen || !!linkedTask}
                task={viewingTask}
                onOpenChange={(open) => { if (!open) closeDetails(); }}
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

            <TaskOutcomeDialog
                open={!!pendingClose}
                status={pendingClose?.status ?? null}
                isSubmitting={actions.changeStatus.isPending}
                onCancel={() => {
                    // The board already moved the card optimistically; put it back.
                    setPendingClose(null);
                    void queryClient.invalidateQueries({ queryKey: ["tasks"] });
                }}
                onConfirm={confirmClose}
            />
        </div>
    );
}