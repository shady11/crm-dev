import {api} from "@/lib/api";
import type {TaskReminder} from "@/features/payment-reminders/api/payment-reminders.api.ts";
import type {PaginatedResponse} from "@/lib/api-types.ts";
import type {TaskPriority, TaskStatus, TaskType} from "@/features/tasks/types/task.types.ts";

export type Task = {
    id: string;
    title: string;
    /** E2E-9: set on tasks the system makes; see useTaskTitle. */
    templateKey?: string | null; templateParams?: Record<string, unknown> | null;
    description: string | null;
    dueDate: string | null;
    status: TaskStatus;
    priority: TaskPriority;
    type: TaskType;
    outcome: string | null;
    createdAt: string;
    updatedAt: string;
    assignedTo: { id: string; fullName: string };
    lead: { id: string; fullName: string } | null;
    client: { id: string; fullName: string } | null;
    deal: { id: string; dealNumber: string } | null;
    /** On a payment-reminder task: the message to send from it. */
    paymentReminder?: TaskReminder | null;
};

export type TaskStatusSummaryItem = { status: TaskStatus; count: number };

// Kept in sync with TASK_SORTABLE_FIELDS in the API's query-tasks.dto.ts.
export type TaskSortField = "title" | "dueDate" | "status" | "priority";

export type GetTasksParams = {
    status?: TaskStatus;
    assignedToId?: string;
    dealId?: string;
    clientId?: string;
    leadId?: string;
    // Admin-only cross-branch filter (BR-B3); ignored server-side for a
    // branch-scoped caller, whose own branch filter already takes precedence.
    branchId?: string;
    search?: string;
    overdue?: boolean;
    page?: number;
    limit?: number;
    sortBy?: TaskSortField;
    sortOrder?: "asc" | "desc";
};

export type TaskPayload = {
    title: string;
    description?: string;
    dueDate?: string;
    status?: TaskStatus;
    priority?: TaskPriority;
    type?: TaskType;
    outcome?: string;
    assignedToId: string;
    leadId?: string;
    clientId?: string;
    dealId?: string;
};

export type TaskAssignee = {id: string; fullName: string; branchId: string | null};

/**
 * Who the caller may assign a task to (and filter the list by): active
 * people in their company, or only their own branch for a branch-scoped
 * role. The same rule the API checks on save.
 */
export async function getTaskAssignees() {
    const response = await api.get<TaskAssignee[]>("/tasks/assignees");
    return response.data;
}

export async function getTasks(params?: GetTasksParams) {
    const response = await api.get<PaginatedResponse<Task>>("/tasks", { params });
    return response.data;
}

export async function getTask(id: string) {
    const response = await api.get<Task>(`/tasks/${id}`);
    return response.data;
}

export async function getTaskStatusSummary(branchId?: string) {
    const response = await api.get<TaskStatusSummaryItem[]>("/tasks/status-summary", { params: { branchId } });
    return response.data;
}

export async function createTask(payload: TaskPayload) {
    const response = await api.post<Task>("/tasks", payload);
    return response.data;
}

export async function updateTask(id: string, payload: Partial<TaskPayload>) {
    const response = await api.patch<Task>(`/tasks/${id}`, payload);
    return response.data;
}

export async function updateTaskStatus(id: string, status: TaskStatus, outcome?: string) {
    const response = await api.patch<Task>(`/tasks/${id}/status`, { status, outcome });
    return response.data;
}

export async function deleteTask(id: string) {
    await api.delete(`/tasks/${id}`);
}

// Undoes deleteTask() — the row is only soft-deleted server-side.
export async function restoreTask(id: string) {
    await api.post(`/tasks/${id}/restore`);
}