import {DealStatusCardsGrid} from "@/features/deals/components/deal-status-cards-grid.tsx";
import {DealsToolbar} from "@/features/deals/components/deals-toolbar.tsx";
import {DealsTable} from "@/features/deals/components/deals-table.tsx";
import {DealsPagination} from "@/features/deals/components/deals-pagination.tsx";
import {useDealsList} from "@/features/deals/hooks/use-deals-list.ts";
import {ImportDealsButton} from "@/features/deals/import/import-deals-button.tsx";
import {useFilterLinkKey} from "@/hooks/use-filter-link-key.ts";
import {useTranslation} from "react-i18next";
import {useAuth} from "@/features/auth/hooks/use-auth.ts";
import {hasPermission} from "@/features/auth/access.ts";

// An import does what booking, signing, taking payments and scheduling do.
const IMPORT_PERMISSIONS = ["deals.create", "deals.manage", "deals.manage_payments", "deals.approve_discount"] as const;

export function DealsPage() {
    return <DealsList key={useFilterLinkKey(["attention", "status", "projectId", "managerId"])} />;
}

function DealsList() {
    const { t } = useTranslation("deals");
    const { filters, pagination, table, statusSummary } = useDealsList();
    const { user } = useAuth();
    const canImport = IMPORT_PERMISSIONS.every((permission) => hasPermission(user, permission));

    return (
        <div className="space-y-6">
            <div className="flex items-start justify-between gap-4">
                <h2 className="text-2xl font-bold tracking-tight">{t("page.title")}</h2>
                {canImport && <ImportDealsButton />}
            </div>

            {/* A tile filters the list below to its stage; clicking it again clears that. */}
            <DealStatusCardsGrid
                countsByStatus={statusSummary.countsByStatus}
                selectedStatus={filters.statusFilter === "all" ? undefined : filters.statusFilter}
                onSelect={(status) => filters.setStatusFilter(filters.statusFilter === status ? "all" : status)}
            />

            <div className="space-y-4">
                <DealsToolbar
                    statusFilter={filters.statusFilter}
                    onStatusFilterChange={filters.setStatusFilter}
                    projectId={filters.projectId}
                    onProjectIdChange={filters.setProjectId}
                    managerId={filters.managerId}
                    onManagerIdChange={filters.setManagerId}
                    branchId={filters.branchId}
                    onBranchIdChange={filters.setBranchId}
                    attention={filters.attention}
                    onAttentionChange={filters.setAttention}
                    search={filters.search}
                    onSearchChange={filters.setSearch}
                />

                <DealsTable
                    deals={table.deals}
                    isLoading={table.isLoading}
                    sortBy={table.sortBy}
                    sortOrder={table.sortOrder}
                    onSort={table.toggleSort}
                />

                <DealsPagination
                    page={pagination.page}
                    limit={pagination.limit}
                    total={pagination.total}
                    onPageChange={pagination.setPage}
                    onLimitChange={pagination.setLimit}
                />
            </div>
        </div>
    );
}