import {type ReactNode, useRef, useState} from "react";
import {useMutation} from "@tanstack/react-query";
import {isAxiosError} from "axios";
import {FileXIcon} from "@phosphor-icons/react";
import {DownloadSimpleIcon, UploadSimpleIcon} from "@/components/ui/line-icons.tsx";
import type {TFunction} from "i18next";
import {useTranslation} from "react-i18next";
import {Alert, AlertDescription, AlertTitle} from "@/components/ui/alert.tsx";
import {Button} from "@/components/ui/button.tsx";
import {Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader} from "@/components/ui/dialog.tsx";
import {ScrollArea} from "@/components/ui/scroll-area.tsx";
import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from "@/components/ui/table.tsx";
import {toast} from "@/components/ui/toast.tsx";
import {cn} from "@/lib/utils.ts";
import type {ImportIssueLine} from "./import-issues.ts";

/** A file whose required columns weren't found; nothing in it was read. */
type ColumnsMissing = {code: "columnsMissing"; missing: string[]; found: string[]};

export type ImportFileDialogProps<R extends {preview: boolean}> = {
    /** The namespace holding the `import.*` texts. */
    namespace: string;
    columns: readonly string[];
    required: ReadonlySet<string>;
    upload: (file: File, preview: boolean) => Promise<R>;
    downloadSample: (lang: string) => Promise<void>;
    onImported: () => Promise<unknown>;
    /** The summary lines for a preview (done = false) or a finished import. */
    summary: (result: R, done: boolean, t: TFunction) => ReactNode;
    issues: (result: R, t: TFunction) => ImportIssueLine[];
    /** How many rows the import would save; 0 disables it. */
    toSave: (result: R) => number;
    hasSkipped: (result: R) => boolean;
};

function columnsMissingOf(error: unknown): ColumnsMissing | null {
    if (!isAxiosError<Partial<ColumnsMissing>>(error)) return null;
    const data = error.response?.data;
    return data?.code === "columnsMissing" ? {code: data.code, missing: data.missing ?? [], found: data.found ?? []} : null;
}

/**
 * A list from Excel or another system: the columns it reads, a sample, then
 * a preview of what would happen before anything is saved, then the result.
 */
export function ImportFileDialog<R extends {preview: boolean}>(props: ImportFileDialogProps<R>) {
    const {t, i18n} = useTranslation(props.namespace);
    const fileInput = useRef<HTMLInputElement>(null);
    const [open, setOpen] = useState(false);
    const [file, setFile] = useState<File | null>(null);
    const [preview, setPreview] = useState<R | null>(null);
    const [result, setResult] = useState<R | null>(null);
    const [missing, setMissing] = useState<ColumnsMissing | null>(null);

    const onError = (error: unknown) => {
        const columns = columnsMissingOf(error);
        if (columns) setMissing(columns);
        else toast.error({title: t("import.error")});
    };
    const check = useMutation({mutationFn: (f: File) => props.upload(f, true), onError});
    const run = useMutation({
        mutationFn: (f: File) => props.upload(f, false),
        onError,
        onSuccess: async (data) => {
            setPreview(null);
            setResult(data);
            await props.onImported();
        },
    });

    const close = () => {
        setOpen(false);
        setFile(null);
        setPreview(null);
        setResult(null);
        setMissing(null);
    };

    const choose = (event: React.ChangeEvent<HTMLInputElement>) => {
        const chosen = event.target.files?.[0];
        event.target.value = "";
        if (!chosen) return;
        setMissing(null);
        setFile(chosen);
        check.mutate(chosen, {onSuccess: setPreview});
    };

    const shown = result ?? preview;
    const lines = shown ? props.issues(shown, t) : [];
    const toSave = preview ? props.toSave(preview) : 0;

    return (
        <>
            <Button variant="outline" onClick={() => setOpen(true)}>
                <UploadSimpleIcon />
                {t("import.trigger")}
            </Button>
            <input ref={fileInput} type="file" accept=".csv,.xlsx" className="hidden" onChange={choose} />

            <Dialog open={open} onOpenChange={({open: next}) => !next && close()}>
                <DialogContent className="sm:max-w-2xl">
                    <DialogHeader
                        title={t(result ? "import.resultTitle" : preview ? "import.previewTitle" : "import.title")}
                        description={result ? undefined : preview ? t("import.previewDescription", {file: file?.name ?? ""}) : t("import.description")}
                    />
                    <DialogBody className="space-y-4">
                        {missing && (
                            <Alert variant="destructive">
                                <FileXIcon />
                                <AlertTitle>{t("import.columnsMissing", {columns: missing.missing.map((c) => t(`import.columns.${c}`)).join(", ")})}</AlertTitle>
                                <AlertDescription>{t("import.columnsFound", {columns: missing.found.join(", ") || "—"})}</AlertDescription>
                            </Alert>
                        )}

                        {shown ? (
                            <>
                                <ul className="grid gap-1.5 text-sm sm:grid-cols-2">{props.summary(shown, !!result, t)}</ul>
                                {lines.length > 0 && (
                                    <ScrollArea className="max-h-64 rounded-md border [&>[data-slot=scroll-area-viewport]]:max-h-[inherit]">
                                        <Table>
                                            <TableHeader>
                                                <TableRow>
                                                    <TableHead className="w-20">{t("import.row")}</TableHead>
                                                    <TableHead>{t("import.problem")}</TableHead>
                                                </TableRow>
                                            </TableHeader>
                                            <TableBody>
                                                {lines.map((line) => (
                                                    <TableRow key={`${line.tone}-${line.row}`}>
                                                        <TableCell className="tabular-nums">{line.row}</TableCell>
                                                        <TableCell className={cn("whitespace-normal", line.tone === "warning" && "text-muted-foreground")}>
                                                            {line.text}
                                                        </TableCell>
                                                    </TableRow>
                                                ))}
                                            </TableBody>
                                        </Table>
                                    </ScrollArea>
                                )}
                                {preview && !result && props.hasSkipped(preview) && (
                                    <p className="text-sm text-muted-foreground">{t("import.failedRowsSkipped")}</p>
                                )}
                            </>
                        ) : (
                            <>
                                <div className="rounded-lg border p-3 text-sm">
                                    <p className="mb-2 font-medium">{t("import.columnsTitle")}</p>
                                    <ul className="grid gap-1 sm:grid-cols-2">
                                        {props.columns.map((column) => (
                                            <li key={column}>
                                                {t(`import.columns.${column}`)}
                                                {props.required.has(column) && <span className="text-destructive"> *</span>}
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                                <p className="text-sm text-muted-foreground">{t("import.rule")}</p>
                                <Button
                                    variant="link"
                                    className="h-auto p-0"
                                    onClick={() => props.downloadSample(i18n.language).catch(() => toast.error({title: t("import.error")}))}
                                >
                                    <DownloadSimpleIcon className="size-4" />
                                    {t("import.sample")}
                                </Button>
                            </>
                        )}
                    </DialogBody>
                    <DialogFooter>
                        <Button variant="secondary" onClick={close}>{t(result ? "import.close" : "import.cancel")}</Button>
                        {!result && (preview ? (
                            <Button disabled={!file || toSave === 0 || run.isPending} isLoading={run.isPending} onClick={() => file && run.mutate(file)}>
                                {t("import.confirm", {count: toSave})}
                            </Button>
                        ) : (
                            <Button isLoading={check.isPending} onClick={() => fileInput.current?.click()}>
                                <UploadSimpleIcon />
                                {t("import.chooseFile")}
                            </Button>
                        ))}
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}
