import {api} from "@/lib/api";

/** Saves an import's sample .xlsx, in the reader's language. */
export async function downloadImportSample(url: string, lang: string, fileName: string) {
    const response = await api.get<Blob>(url, {params: {lang}, responseType: "blob"});
    const href = URL.createObjectURL(response.data);
    const link = document.createElement("a");
    link.href = href;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(href);
}
