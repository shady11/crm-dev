import {useQueryClient} from "@tanstack/react-query";
import {ImportFileDialog} from "@/components/shared/import/import-file-dialog.tsx";
import {issueLines} from "@/components/shared/import/import-issues.ts";
import {downloadDealsSample, importDeals} from "./deals-import.api.ts";

const COLUMNS = [
    "project",
    "block",
    "unit",
    "clientPhone",
    "clientName",
    "salePrice",
    "status",
    "financingType",
    "contractNumber",
    "contractDate",
    "reservedAt",
    "paid",
    "paidAt",
    "paymentMethod",
    "installments",
    "firstPaymentDate",
    "intervalMonths",
    "manager",
    "note",
] as const;
const REQUIRED = new Set(["project", "unit", "clientPhone", "salePrice", "status"]);

/**
 * Sales made before the CRM: each row books a free unit for a client at the
 * status the file gives, with what was paid and the installments left.
 */
export function ImportDealsButton() {
    const queryClient = useQueryClient();
    return (
        <ImportFileDialog
            namespace="deals"
            columns={COLUMNS}
            required={REQUIRED}
            upload={importDeals}
            downloadSample={downloadDealsSample}
            onImported={() =>
                Promise.all(["deals", "deal", "dashboard", "project-chessboard", "project-tree", "unit", "units", "clients", "payments"].map((key) => queryClient.invalidateQueries({queryKey: [key]})))
            }
            toSave={(r) => r.created}
            hasSkipped={(r) => r.failed > 0}
            issues={(r, t) =>
                [...issueLines(r.errors, "error", t), ...issueLines(r.warnings, "warning", t)].sort((a, b) => a.row - b.row)
            }
            summary={(r, done, t) => (
                <>
                    <li>{t(done ? "import.summary.created" : "import.summary.willCreate", {count: r.created})}</li>
                    <li>{t(done ? "import.summary.clientsCreated" : "import.summary.willCreateClients", {count: r.clientsCreated})}</li>
                    {r.failed > 0 && <li className="text-destructive">{t("import.summary.failed", {count: r.failed})}</li>}
                </>
            )}
        />
    );
}
