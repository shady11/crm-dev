import {api} from "@/lib/api";
import type {PaginatedResponse} from "@/lib/api-types.ts";
import type {DocumentOwnerType, DocumentType} from "@/features/documents/types/document.types.ts";

export type Document = {
    id: string;
    name: string;
    originalName: string;
    mimeType: string;
    extension: string;
    size: number;
    type: DocumentType;
    ownerType: DocumentOwnerType;
    ownerId: string;
    createdAt: string;
    uploadedBy: { id: string; fullName: string };
};

export type GetDocumentsParams = {
    ownerType?: DocumentOwnerType;
    ownerId?: string;
    // The client's own documents plus those on each of their deals.
    clientId?: string;
    type?: DocumentType;
    search?: string;
    page?: number;
    limit?: number;
};

export async function getDocuments(params?: GetDocumentsParams) {
    const response = await api.get<PaginatedResponse<Document>>("/documents", { params });
    return response.data;
}

export async function uploadDocument(file: File, ownerType: DocumentOwnerType, ownerId: string, type?: DocumentType) {
    const formData = new FormData();
    formData.append("file", file);
    formData.append("ownerType", ownerType);
    formData.append("ownerId", ownerId);
    if (type) formData.append("type", type);

    const response = await api.post<Document>("/documents", formData, {
        headers: { "Content-Type": "multipart/form-data" },
    });
    return response.data;
}

export async function deleteDocument(id: string) {
    await api.delete(`/documents/${id}`);
}

// Undoes deleteDocument() — the row is only soft-deleted server-side.
export async function restoreDocument(id: string) {
    await api.post(`/documents/${id}/restore`);
}

export async function getDocumentFile(id: string) {
    const response = await api.get<Blob>(`/documents/${id}/download`, { responseType: "blob" });
    return response.data;
}

/** Hands a file to the browser as a download. */
export function saveFile(file: Blob, name: string) {
    const url = window.URL.createObjectURL(file);
    const link = window.document.createElement("a");
    link.href = url;
    link.download = name;
    window.document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
}

export async function downloadDocument(doc: Document) {
    saveFile(await getDocumentFile(doc.id), doc.originalName);
}
