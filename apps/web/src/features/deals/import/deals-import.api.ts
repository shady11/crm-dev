import {api} from "@/lib/api";
import {downloadImportSample} from "@/components/shared/import/download-import-sample.ts";
import type {ImportIssue} from "@/components/shared/import/import-issues.ts";

export type ImportDealsResult = {
    preview: boolean;
    created: number;
    /** New clients made for phones the company didn't know. */
    clientsCreated: number;
    failed: number;
    errors: ImportIssue[];
    /** Imported anyway, but worth a look. */
    warnings: ImportIssue[];
};

export async function importDeals(file: File, preview: boolean) {
    const formData = new FormData();
    formData.append("file", file);
    const response = await api.post<ImportDealsResult>("/deals/import", formData, {params: {preview}});
    return response.data;
}

export function downloadDealsSample(lang: string) {
    return downloadImportSample("/deals/import-sample", lang, "deals-import-sample.xlsx");
}
