import {api} from "@/lib/api";

/** A floor plan a project's units are built to ("2A"). */
export type UnitLayout = {
    id: string;
    name: string;
    hasImage: boolean;
    unitsCount: number;
};

export async function getLayouts(projectId: string) {
    const response = await api.get<UnitLayout[]>(`/projects/${projectId}/layouts`);
    return response.data;
}

function layoutForm(name?: string, image?: File | null) {
    const form = new FormData();
    if (name !== undefined) form.append("name", name);
    if (image) form.append("image", image);
    return form;
}

export async function createLayout(projectId: string, name: string, image?: File | null) {
    const response = await api.post<UnitLayout>(`/projects/${projectId}/layouts`, layoutForm(name, image));
    return response.data;
}

export async function updateLayout(id: string, name?: string, image?: File | null) {
    const response = await api.patch<UnitLayout>(`/layouts/${id}`, layoutForm(name, image));
    return response.data;
}

export async function deleteLayout(id: string) {
    await api.delete(`/layouts/${id}`);
}

/**
 * The plan image. Requests carry the token in a header, which an <img src>
 * can't, so the image is fetched as a blob.
 */
export async function getLayoutImage(id: string) {
    const response = await api.get<Blob>(`/layouts/${id}/image`, {responseType: "blob"});
    return response.data;
}
