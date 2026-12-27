import {MagnifyingGlassIcon} from "@phosphor-icons/react";
import {createListCollection} from "@ark-ui/react";
import {InputGroup, InputGroupAddon, InputGroupInput} from "@/components/ui/input-group.tsx";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select.tsx";
import {DEAL_STATUS_LABEL_KEYS, DealStatus} from "@/features/deals/types/deal.types";
import type {DealStatusFilter} from "@/features/deals/hooks/use-deals-list.ts";
import {DEAL_ATTENTION_FILTERS, type DealAttentionFilter} from "@/features/deals/api/deals.api.ts";
import {useProjectsFilter} from "@/features/projects/hooks/use-projects-filter.ts";
import {useManagers} from "@/features/users/hooks/use-managers.ts";
import {BranchFilterSelect} from "@/features/branches/components/branch-filter-select";
import {useTranslation} from "react-i18next";
import {FilterPopover} from "@/components/shared/filter-popover.tsx";

interface DealsToolbarProps {
    statusFilter: DealStatusFilter;
    onStatusFilterChange(value: DealStatusFilter): void;
    projectId?: string;
    onProjectIdChange(value: string | undefined): void;
    managerId?: string;
    onManagerIdChange(value: string | undefined): void;
    branchId?: string;
    onBranchIdChange(value: string | undefined): void;
    attention?: DealAttentionFilter;
    onAttentionChange(value: DealAttentionFilter | undefined): void;
    search: string;
    onSearchChange(value: string): void;
}

export function DealsToolbar({ statusFilter, onStatusFilterChange, projectId, onProjectIdChange, managerId, onManagerIdChange, branchId, onBranchIdChange, attention, onAttentionChange, search, onSearchChange }: DealsToolbarProps) {
    const { t } = useTranslation("deals");
    const projects = useProjectsFilter();
    const managers = useManagers();

    const statusCollection = createListCollection({
        items: [
            { label: t("toolbar.allStatuses"), value: "all" },
            ...Object.values(DealStatus).map(
                (status) => ({
                    label: t(DEAL_STATUS_LABEL_KEYS[status]), value: status
                })
            ),
        ],
    });

    const projectCollection = createListCollection({
        items: [{ label: t("toolbar.allProjects"), value: "all" }, ...projects.data.map((p) => ({ label: p.name, value: p.id }))],
    });
    const managerCollection = createListCollection({
        items: [{ label: t("toolbar.allManagers"), value: "all" }, ...managers.data.map((m) => ({ label: m.fullName, value: m.id }))],
    });

    const attentionCollection = createListCollection({
        items: [
            { label: t("toolbar.allDeals"), value: "all" },
            ...DEAL_ATTENTION_FILTERS.map((filter) => ({ label: t(`toolbar.attention.${filter}`), value: filter })),
        ],
    });

    // Dropdown filters in the panel that differ from their default.
    const activeFilterCount = [branchId, projectId, managerId, attention].filter(Boolean).length
        + (statusFilter !== "all" ? 1 : 0);
    const resetFilters = () => {
        onBranchIdChange(undefined);
        onProjectIdChange(undefined);
        onManagerIdChange(undefined);
        onStatusFilterChange("all");
        onAttentionChange(undefined);
    };

    return (
        // Search on the left, filters on the right, as on the Clients list.
        <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
            <InputGroup className="w-auto min-w-28 flex-1 sm:w-80 sm:flex-none">
                <InputGroupInput placeholder={t("toolbar.searchPlaceholder")} value={search} onChange={(e) => onSearchChange(e.target.value)} />
                <InputGroupAddon><MagnifyingGlassIcon className="size-4" /></InputGroupAddon>
            </InputGroup>

            <div className="flex flex-wrap items-center gap-2">
                <FilterPopover activeCount={activeFilterCount} onReset={resetFilters}>
                    <BranchFilterSelect
                        value={branchId ?? "all"}
                        onChange={(value) => onBranchIdChange(value === "all" ? undefined : value)}
                    />

                    <Select
                        collection={projectCollection}
                        value={[projectId ?? "all"]}
                        onValueChange={({ value }) => onProjectIdChange(value[0] === "all" ? undefined : value[0])}
                    >
                        <SelectTrigger className="w-44"><SelectValue placeholder={t("toolbar.projectPlaceholder")} /></SelectTrigger>
                        <SelectContent>
                            {projectCollection.items.map((item) => <SelectItem key={item.value} item={item}>{item.label}</SelectItem>)}
                        </SelectContent>
                    </Select>

                    <Select
                        collection={managerCollection}
                        value={[managerId ?? "all"]}
                        onValueChange={({ value }) => onManagerIdChange(value[0] === "all" ? undefined : value[0])}
                    >
                        <SelectTrigger className="w-44"><SelectValue placeholder={t("toolbar.managerPlaceholder")} /></SelectTrigger>
                        <SelectContent>
                            {managerCollection.items.map((item) => <SelectItem key={item.value} item={item}>{item.label}</SelectItem>)}
                        </SelectContent>
                    </Select>

                    <Select
                        collection={statusCollection}
                        value={[statusFilter]}
                        onValueChange={({ value }) => onStatusFilterChange((value[0] ?? "all") as DealStatusFilter)}
                    >
                        <SelectTrigger className="w-48"><SelectValue placeholder={t("toolbar.filterByStatus")} /></SelectTrigger>
                        <SelectContent>
                            {statusCollection.items.map((item) => <SelectItem key={item.value} item={item}>{item.label}</SelectItem>)}
                        </SelectContent>
                    </Select>

                    <Select
                        collection={attentionCollection}
                        value={[attention ?? "all"]}
                        onValueChange={({ value }) => onAttentionChange(value[0] === "all" ? undefined : (value[0] as DealAttentionFilter))}
                    >
                        <SelectTrigger className="w-56"><SelectValue placeholder={t("toolbar.allDeals")} /></SelectTrigger>
                        <SelectContent>
                            {attentionCollection.items.map((item) => <SelectItem key={item.value} item={item}>{item.label}</SelectItem>)}
                        </SelectContent>
                    </Select>
                </FilterPopover>
            </div>
        </div>
    );
}