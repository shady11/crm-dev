import {useEffect, useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {getLayoutImage, getLayouts} from "./layouts.api";

export const layoutsKey = (projectId: string | undefined) => ["project-layouts", projectId] as const;

export function useLayouts(projectId: string | undefined) {
    return useQuery({
        queryKey: layoutsKey(projectId),
        queryFn: () => getLayouts(projectId!),
        enabled: !!projectId,
    });
}

/** An object URL for a layout's image, released when no longer shown. */
export function useLayoutImageUrl(layoutId: string | undefined | null, version?: string | number) {
    const blob = useQuery({
        queryKey: ["layout-image", layoutId, version],
        queryFn: () => getLayoutImage(layoutId!),
        enabled: !!layoutId,
        staleTime: 5 * 60_000,
    });
    const [url, setUrl] = useState<string | null>(null);

    useEffect(() => {
        if (!blob.data) return;
        const next = URL.createObjectURL(blob.data);
        // eslint-disable-next-line react-hooks/set-state-in-effect -- the URL must be revoked with the blob it was made from
        setUrl(next);
        return () => URL.revokeObjectURL(next);
    }, [blob.data]);

    return {url: layoutId ? url : null, isLoading: blob.isLoading, isError: blob.isError};
}
