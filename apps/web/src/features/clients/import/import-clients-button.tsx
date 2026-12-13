import {useRef, useState} from "react";
import {useMutation, useQueryClient} from "@tanstack/react-query";
import {isAxiosError} from "axios";
import {DownloadIcon, FileWarning, UploadIcon} from "lucide-react";
import {useTranslation} from "react-i18next";
import {Alert, AlertDescription, AlertTitle} from "@/components/ui/alert.tsx";
import {Button} from "@/components/ui/button.tsx";
import {Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader} from "@/components/ui/dialog.tsx";
import {ScrollArea} from "@/components/ui/scroll-area.tsx";
import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from "@/components/ui/table.tsx";
import {toast} from "@/components/ui/toast.tsx";
import {
    type ColumnsMissing,
    downloadClientsSample,
    importClients,
    type ImportClientsResult,
} from "./clients-import.api.ts";

const COLUMNS = ["fullName", "phone", "whatsapp", "email", "passport", "pin", "birthDate", "address", "notes"] as const;
const REQUIRED = new Set(["fullName", "phone"]);

function columnsMissingOf(error: unknown): ColumnsMissing | null {
    if (!isAxiosError<Partial<ColumnsMissing>>(error)) return null;
    const data = error.response?.data;
    return data?.code === "columnsMissing" ? {code: data.code, missing: data.missing ?? [], found: data.found ?? []} : null;
}

/**
 * A client list from Excel or another CRM: the columns it reads, a sample,
 * then a preview of what would happen before anything is saved. Known
 * phones are the same client, and only their blank fields get filled.
 */
export function ImportClientsButton() {
    const {t, i18n} = useTranslation("clients");
    const queryClient = useQueryClient();
    const fileInput = useRef<HTMLInputElement>(null);
    const [open, setOpen] = useState(false);
    const [file, setFile] = useState<File | null>(null);
    const [preview, setPreview] = useState<ImportClientsResult | null>(null);
    const [result, setResult] = useState<ImportClientsResult | null>(null);
    const [missing, setMissing] = useState<ColumnsMissing | null>(null);

    const onError = (error: unknown) => {
        const columns = columnsMissingOf(error);
        if (columns) setMissing(columns);
        else toast.error({title: t("import.error")});
    };
    const check = useMutation({mutationFn: (f: File) => importClients(f, true), onError});
    const run = useMutation({
        mutationFn: (f: File) => importClients(f, false),
        onError,
        onSuccess: async (data) => {
            setPreview(null);
            setResult(data);
            await queryClient.invalidateQueries({queryKey: ["clients"]});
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
    const errorText = (code: string, params?: Record<string, string | number>) => t(`import.errors.${code}`, params ?? {});

    return (
        <>
            <Button variant="outline" onClick={() => setOpen(true)}>
                <UploadIcon />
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
                                <FileWarning />
                                <AlertTitle>{t("import.columnsMissing", {columns: missing.missing.map((c) => t(`import.columns.${c}`)).join(", ")})}</AlertTitle>
                                <AlertDescription>{t("import.columnsFound", {columns: missing.found.join(", ") || "—"})}</AlertDescription>
                            </Alert>
                        )}

                        {shown ? (
                            <>
                                <ul className="grid gap-1.5 text-sm sm:grid-cols-2">
                                    <li>{t(result ? "import.summary.created" : "import.summary.willCreate", {count: shown.created})}</li>
                                    <li>{t(result ? "import.summary.updated" : "import.summary.willUpdate", {count: shown.updated})}</li>
                                    <li className="text-muted-foreground">{t("import.summary.unchanged", {count: shown.unchanged})}</li>
                                    {shown.failed > 0 && <li className="text-destructive">{t("import.summary.failed", {count: shown.failed})}</li>}
                                </ul>
                                {shown.errors.length > 0 && (
                                    <ScrollArea className="max-h-64 rounded-md border [&>[data-slot=scroll-area-viewport]]:max-h-[inherit]">
                                        <Table>
                                            <TableHeader>
                                                <TableRow>
                                                    <TableHead className="w-20">{t("import.row")}</TableHead>
                                                    <TableHead>{t("import.problem")}</TableHead>
                                                </TableRow>
                                            </TableHeader>
                                            <TableBody>
                                                {shown.errors.map((error) => (
                                                    <TableRow key={error.row}>
                                                        <TableCell className="tabular-nums">{error.row}</TableCell>
                                                        <TableCell className="whitespace-normal">
                                                            {error.codes.map((c) => errorText(c.code, c.params)).join(" ")}
                                                        </TableCell>
                                                    </TableRow>
                                                ))}
                                            </TableBody>
                                        </Table>
                                    </ScrollArea>
                                )}
                                {preview && !result && shown.failed > 0 && (
                                    <p className="text-sm text-muted-foreground">{t("import.failedRowsSkipped")}</p>
                                )}
                            </>
                        ) : (
                            <>
                                <div className="rounded-lg border p-3 text-sm">
                                    <p className="mb-2 font-medium">{t("import.columnsTitle")}</p>
                                    <ul className="grid gap-1 sm:grid-cols-2">
                                        {COLUMNS.map((column) => (
                                            <li key={column}>
                                                {t(`import.columns.${column}`)}
                                                {REQUIRED.has(column) && <span className="text-destructive"> *</span>}
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                                <p className="text-sm text-muted-foreground">{t("import.rule")}</p>
                                <Button
                                    variant="link"
                                    className="h-auto p-0"
                                    onClick={() => downloadClientsSample(i18n.language).catch(() => toast.error({title: t("import.error")}))}
                                >
                                    <DownloadIcon className="size-4" />
                                    {t("import.sample")}
                                </Button>
                            </>
                        )}
                    </DialogBody>
                    <DialogFooter>
                        <Button variant="secondary" onClick={close}>{t(result ? "import.close" : "import.cancel")}</Button>
                        {!result && (preview ? (
                            <Button
                                disabled={!file || preview.created + preview.updated === 0 || run.isPending}
                                isLoading={run.isPending}
                                onClick={() => file && run.mutate(file)}
                            >
                                {t("import.confirm", {count: preview.created + preview.updated})}
                            </Button>
                        ) : (
                            <Button isLoading={check.isPending} onClick={() => fileInput.current?.click()}>
                                <UploadIcon />
                                {t("import.chooseFile")}
                            </Button>
                        ))}
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}
