import {useQueryClient} from "@tanstack/react-query";
import {ImportFileDialog} from "@/components/shared/import/import-file-dialog.tsx";
import {issueLines} from "@/components/shared/import/import-issues.ts";
import {downloadClientsSample, importClients} from "./clients-import.api.ts";

const COLUMNS = ["fullName", "phone", "whatsapp", "email", "passport", "pin", "birthDate", "address", "notes"] as const;
const REQUIRED = new Set(["fullName", "phone"]);

/**
 * A client list from Excel or another CRM. Known phones are the same
 * client, and only their blank fields get filled.
 */
export function ImportClientsButton() {
    const queryClient = useQueryClient();
    return (
        <ImportFileDialog
            namespace="clients"
            columns={COLUMNS}
            required={REQUIRED}
            upload={importClients}
            downloadSample={downloadClientsSample}
            onImported={() => queryClient.invalidateQueries({queryKey: ["clients"]})}
            toSave={(r) => r.created + r.updated}
            hasSkipped={(r) => r.failed > 0}
            issues={(r, t) => issueLines(r.errors, "error", t)}
            summary={(r, done, t) => (
                <>
                    <li>{t(done ? "import.summary.created" : "import.summary.willCreate", {count: r.created})}</li>
                    <li>{t(done ? "import.summary.updated" : "import.summary.willUpdate", {count: r.updated})}</li>
                    <li className="text-muted-foreground">{t("import.summary.unchanged", {count: r.unchanged})}</li>
                    {r.failed > 0 && <li className="text-destructive">{t("import.summary.failed", {count: r.failed})}</li>}
                </>
            )}
        />
    );
}
