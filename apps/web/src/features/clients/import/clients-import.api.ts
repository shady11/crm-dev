import {api} from "@/lib/api";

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

/** A file whose required columns weren't found; nothing in it was read. */
export type ColumnsMissing = {code: "columnsMissing"; missing: string[]; found: string[]};

export async function importClients(file: File, preview: boolean) {
    const formData = new FormData();
    formData.append("file", file);
    const response = await api.post<ImportClientsResult>("/clients/import", formData, {params: {preview}});
    return response.data;
}

export async function downloadClientsSample(lang: string) {
    const response = await api.get<Blob>("/clients/import-sample", {params: {lang}, responseType: "blob"});
    const url = URL.createObjectURL(response.data);
    const link = document.createElement("a");
    link.href = url;
    link.download = "clients-import-sample.xlsx";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
}
