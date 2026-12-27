import type {Document} from "@/features/documents/api/documents.api.ts";

/**
 * How a document can be shown in the app: as PDF pages, as a picture, or not
 * at all (Word files), in which case it can only be downloaded.
 */
export function documentView({mimeType}: Pick<Document, "mimeType">): "pdf" | "image" | null {
    if (mimeType === "application/pdf") return "pdf";
    if (["image/jpeg", "image/png", "image/webp"].includes(mimeType)) return "image";
    return null;
}
