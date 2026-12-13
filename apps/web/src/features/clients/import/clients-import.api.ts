import {api} from "@/lib/api";
import {downloadImportSample} from "@/components/shared/import/download-import-sample.ts";

export type ClientImportErrorCode =
    | "fullNameRequired"
    | "phoneRequired"
    | "phoneInvalid"
    | "emailInvalid"
    | "pinInvalid"
    | "birthDateInvalid"
    | "duplicateInFile"
    | "otherBranch"
    | "rowFailed";

export type ImportClientsResult = {
    preview: boolean;
    created: number;
    updated: number;
    unchanged: number;
    failed: number;
    errors: {row: number; codes: {code: ClientImportErrorCode; params?: Record<string, string | number>}[]}[];
};

export async function importClients(file: File, preview: boolean) {
    const formData = new FormData();
    formData.append("file", file);
    const response = await api.post<ImportClientsResult>("/clients/import", formData, {params: {preview}});
    return response.data;
}

export function downloadClientsSample(lang: string) {
    return downloadImportSample("/clients/import-sample", lang, "clients-import-sample.xlsx");
}
