import {MagnifyingGlassIcon} from "@phosphor-icons/react";
import {PlusIcon} from "@/components/ui/line-icons.tsx";
import {createListCollection} from "@ark-ui/react";
import {InputGroup, InputGroupAddon, InputGroupInput} from "@/components/ui/input-group.tsx";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select.tsx";
import {Button} from "@/components/ui/button.tsx";
import {TASK_STATUS_LABEL_KEYS, TaskStatus} from "@/features/tasks/types/task.types.ts";
import type {TaskStatusFilter} from "@/features/tasks/hooks/use-tasks-list.ts";
import {useTaskAssignees} from "@/features/tasks/hooks/use-task-assignees.ts";
import {BranchFilterSelect} from "@/features/branches/components/branch-filter-select";
import {useAuth} from "@/features/auth/hooks/use-auth.ts";
import {canCreateTask} from "@/features/tasks/utils/task-access.ts";
import {useTranslation} from "react-i18next";
import {FilterPopover} from "@/components/shared/filter-popover.tsx";

interface TasksToolbarProps {
    statusFilter: TaskStatusFilter;
    onStatusFilterChange(value: TaskStatusFilter): void;
    assignedToId?: string;
    onAssignedToIdChange(value: string | undefined): void;
    branchId?: string;
    onBranchIdChange(value: string | undefined): void;
    search: string;
    onSearchChange(value: string): void;
    onAddTask(): void;
    hideStatusFilter?: boolean;
}

export function TasksToolbar({ statusFilter, onStatusFilterChange, assignedToId, onAssignedToIdChange, branchId, onBranchIdChange, search, onSearchChange, onAddTask, hideStatusFilter }: TasksToolbarProps) {
    const { t } = useTranslation("tasks");
    const { user } = useAuth();

    // Narrowed to the chosen branch when a company-wide viewer picks one.
    const assignees = useTaskAssignees().data.filter((u) => !branchId || u.branchId === branchId);
    const assigneeCollection = createListCollection({
        items: [{ label: t("toolbar.everyone"), value: "all" }, ...assignees.map((u) => ({ label: u.fullName, value: u.id }))],
    });

    const statusCollection = createListCollection({
        items: [
            { label: t("toolbar.allStatuses"), value: "all" },
            ...Object.values(TaskStatus).map(
                (s) => ({
                    label: t(TASK_STATUS_LABEL_KEYS[s]),
                    value: s
                })
            )
        ],
    });

    // Dropdown filters in the panel that differ from their default.
    const activeFilterCount = [branchId, assignedToId].filter(Boolean).length
        + (!hideStatusFilter && statusFilter !== "all" ? 1 : 0);
    const resetFilters = () => {
        onBranchIdChange(undefined);
        onAssignedToIdChange(undefined);
        if (!hideStatusFilter) onStatusFilterChange("all");
    };

    return (
        // Search on the left, filters and actions on the right, as on every list.
        <div className="flex flex-wrap items-center justify-between gap-3">
            <InputGroup className="w-full sm:w-80">
                <InputGroupInput placeholder={t("toolbar.searchPlaceholder")} value={search} onChange={(e) => onSearchChange(e.target.value)} />
                <InputGroupAddon><MagnifyingGlassIcon className="size-4" /></InputGroupAddon>
            </InputGroup>

            <div className="flex flex-wrap items-center gap-2">
                <FilterPopover activeCount={activeFilterCount} onReset={resetFilters}>
                    <BranchFilterSelect
                        value={branchId ?? "all"}
                        onChange={(value) => onBranchIdChange(value === "all" ? undefined : value)}
                    />

                    <Select collection={assigneeCollection} value={[assignedToId ?? "all"]} onValueChange={({ value }) => onAssignedToIdChange(value[0] === "all" ? undefined : value[0])}>
                        <SelectTrigger className="w-44"><SelectValue placeholder={t("toolbar.assigneePlaceholder")} /></SelectTrigger>
                        <SelectContent>
                            {assigneeCollection.items.map((item) => <SelectItem key={item.value} item={item}>{item.label}</SelectItem>)}
                        </SelectContent>
                    </Select>

                    {!hideStatusFilter && (
                        <Select collection={statusCollection} value={[statusFilter]} onValueChange={({ value }) => onStatusFilterChange((value[0] ?? "all") as TaskStatusFilter)}>
                            <SelectTrigger className="w-48"><SelectValue placeholder={t("toolbar.filterByStatus")} /></SelectTrigger>
                            <SelectContent>
                                {statusCollection.items.map((item) => <SelectItem key={item.value} item={item}>{item.label}</SelectItem>)}
                            </SelectContent>
                        </Select>
                    )}
                </FilterPopover>

                {canCreateTask(user) && (
                    <Button onClick={onAddTask}>
                        <PlusIcon className="size-4" />
                        {t("toolbar.addTask")}
                    </Button>
                )}
            </div>
        </div>
    );
}