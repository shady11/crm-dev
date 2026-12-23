import {useRef, useState} from "react";
import {useMutation, useQueryClient} from "@tanstack/react-query";
import {isAxiosError} from "axios";
import {ImageIcon, LayoutIcon, TrashIcon} from "@phosphor-icons/react";
import {UploadSimpleIcon} from "@/components/ui/line-icons.tsx";
import {useTranslation} from "react-i18next";
import {Button} from "@/components/ui/button.tsx";
import {
    Dialog,
    DialogBody,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog.tsx";
import {Input} from "@/components/ui/input.tsx";
import {Spinner} from "@/components/ui/spinner.tsx";
import {toast} from "@/components/ui/toast.tsx";
import {useAuth} from "@/features/auth/hooks/use-auth.ts";
import {hasPermission} from "@/features/auth/access";
import {createLayout, deleteLayout, updateLayout, type UnitLayout} from "./layouts.api";
import {layoutsKey, useLayoutImageUrl, useLayouts} from "./use-layouts";

const IMAGE_TYPES = "image/jpeg,image/png,image/webp";

function apiMessage(error: unknown) {
    if (!isAxiosError<{message?: string | string[]}>(error)) return undefined;
    const message = error.response?.data?.message;
    return Array.isArray(message) ? message.join("; ") : message;
}

/**
 * A project's layouts: the floor plans its units are built to. Each is
 * uploaded once and picked on a unit (or named in the import file).
 */
export function LayoutsButton({projectId}: {projectId: string}) {
    const {t} = useTranslation("units");
    const {user} = useAuth();
    const queryClient = useQueryClient();
    const [open, setOpen] = useState(false);
    const [name, setName] = useState("");
    const [image, setImage] = useState<File | null>(null);
    const newImageRef = useRef<HTMLInputElement>(null);
    const layouts = useLayouts(open ? projectId : undefined);

    const refresh = () => Promise.all([
        queryClient.invalidateQueries({queryKey: layoutsKey(projectId)}),
        queryClient.invalidateQueries({queryKey: ["layout-image"]}),
        queryClient.invalidateQueries({queryKey: ["unit"]}),
        queryClient.invalidateQueries({queryKey: ["project-chessboard", projectId]}),
    ]);
    const onError = (error: unknown) =>
        toast.error({title: t("layouts.error"), description: apiMessage(error) ?? t("common:errors.tryAgain")});

    const create = useMutation({
        mutationFn: () => createLayout(projectId, name.trim(), image),
        onSuccess: async () => {
            await refresh();
            setName("");
            setImage(null);
            if (newImageRef.current) newImageRef.current.value = "";
        },
        onError,
    });
    const replaceImage = useMutation({
        mutationFn: ({id, file}: {id: string; file: File}) => updateLayout(id, undefined, file),
        onSuccess: refresh,
        onError,
    });
    const remove = useMutation({
        mutationFn: (id: string) => deleteLayout(id),
        onSuccess: refresh,
        onError,
    });

    if (!hasPermission(user, "inventory.manage")) return null;

    return (
        <>
            <Button variant="outline" onClick={() => setOpen(true)}>
                <LayoutIcon />
                {t("layouts.trigger")}
            </Button>

            <Dialog open={open} onOpenChange={({open: next}) => setOpen(next)}>
                <DialogContent className="sm:max-w-2xl">
                    <DialogHeader>
                        <DialogTitle>{t("layouts.title")}</DialogTitle>
                        <DialogDescription>{t("layouts.description")}</DialogDescription>
                    </DialogHeader>
                    <DialogBody className="space-y-4">
                        <form
                            className="flex flex-wrap items-end gap-2 rounded-lg border p-3"
                            onSubmit={(e) => {
                                e.preventDefault();
                                if (name.trim()) create.mutate();
                            }}
                        >
                            <div className="min-w-32 flex-1 space-y-1">
                                <label className="text-xs text-muted-foreground" htmlFor="layout-name">{t("layouts.name")}</label>
                                <Input id="layout-name" maxLength={60} placeholder={t("layouts.namePlaceholder")} value={name} onChange={(e) => setName(e.target.value)} />
                            </div>
                            <input
                                ref={newImageRef}
                                type="file"
                                accept={IMAGE_TYPES}
                                className="hidden"
                                onChange={(e) => setImage(e.target.files?.[0] ?? null)}
                            />
                            <Button type="button" variant="outline" onClick={() => newImageRef.current?.click()}>
                                <UploadSimpleIcon />
                                <span className="max-w-40 truncate">{image ? image.name : t("layouts.chooseImage")}</span>
                            </Button>
                            <Button type="submit" disabled={!name.trim() || create.isPending} isLoading={create.isPending}>
                                {t("layouts.add")}
                            </Button>
                        </form>

                        {layouts.isLoading ? (
                            <div className="flex justify-center py-6"><Spinner className="size-5 text-muted-foreground" /></div>
                        ) : (layouts.data ?? []).length === 0 ? (
                            <p className="rounded-lg border border-dashed py-6 text-center text-sm text-muted-foreground">{t("layouts.empty")}</p>
                        ) : (
                            <ul className="grid gap-3 sm:grid-cols-2">
                                {layouts.data!.map((layout) => (
                                    <LayoutItem
                                        key={layout.id}
                                        layout={layout}
                                        busy={replaceImage.isPending || remove.isPending}
                                        onReplace={(file) => replaceImage.mutate({id: layout.id, file})}
                                        onDelete={() => remove.mutate(layout.id)}
                                    />
                                ))}
                            </ul>
                        )}
                    </DialogBody>
                    <DialogFooter>
                        <Button variant="secondary" onClick={() => setOpen(false)}>{t("layouts.close")}</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}

function LayoutItem({layout, busy, onReplace, onDelete}: {
    layout: UnitLayout;
    busy: boolean;
    onReplace(file: File): void;
    onDelete(): void;
}) {
    const {t} = useTranslation("units");
    const fileRef = useRef<HTMLInputElement>(null);
    const [confirming, setConfirming] = useState(false);
    const {url} = useLayoutImageUrl(layout.hasImage ? layout.id : null);

    return (
        <li className="flex gap-3 rounded-lg border p-2">
            <div className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-white">
                {url ? <img src={url} alt="" className="size-full object-contain" /> : <ImageIcon className="size-5 text-muted-foreground" />}
            </div>
            <div className="min-w-0 flex-1 space-y-1">
                <p className="truncate font-medium">{layout.name}</p>
                <p className="text-xs text-muted-foreground">{t("layouts.unitsCount", {count: layout.unitsCount})}</p>
                <input
                    ref={fileRef}
                    type="file"
                    accept={IMAGE_TYPES}
                    className="hidden"
                    onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (file) onReplace(file);
                    }}
                />
                <div className="flex flex-wrap gap-x-3 text-xs">
                    <button type="button" className="underline underline-offset-2 disabled:opacity-50" disabled={busy} onClick={() => fileRef.current?.click()}>
                        {layout.hasImage ? t("layouts.replaceImage") : t("layouts.addImage")}
                    </button>
                    {confirming ? (
                        <span className="flex gap-2">
                            <button type="button" className="text-destructive underline underline-offset-2 disabled:opacity-50" disabled={busy} onClick={onDelete}>
                                {t("layouts.confirmDelete")}
                            </button>
                            <button type="button" className="text-muted-foreground underline underline-offset-2" onClick={() => setConfirming(false)}>
                                {t("layouts.keep")}
                            </button>
                        </span>
                    ) : (
                        <button type="button" className="inline-flex items-center gap-1 text-muted-foreground hover:text-destructive" onClick={() => setConfirming(true)}>
                            <TrashIcon className="size-3" />
                            {t("layouts.delete")}
                        </button>
                    )}
                </div>
            </div>
        </li>
    );
}
