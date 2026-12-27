import {useEffect, useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {useTranslation} from "react-i18next";
import {Button} from "@/components/ui/button.tsx";
import {IconTooltipButton} from "@/components/shared/icon-tooltip-button.tsx";
import {Dialog, DialogClose, DialogContent, DialogTitle} from "@/components/ui/dialog.tsx";
import {DownloadSimpleIcon, XIcon} from "@/components/ui/line-icons.tsx";
import {Spinner} from "@/components/ui/spinner.tsx";
import {type Document, getDocumentFile, saveFile} from "@/features/documents/api/documents.api.ts";
import {PdfPages} from "@/features/documents/components/pdf-pages.tsx";
import {documentView} from "@/features/documents/utils/document-view.ts";

interface DocumentViewerDialogProps {
    /** The document on screen; null when the viewer is closed. */
    document: Document | null;
    onClose(): void;
}

/** Shows a PDF or a picture inside the app, with a button to download it. */
export function DocumentViewerDialog({document, onClose}: DocumentViewerDialogProps) {
    // The last document stays on screen while the dialog fades out.
    const [shown, setShown] = useState(document);
    if (document && document !== shown) setShown(document);

    return (
        <Dialog open={!!document} onOpenChange={({open}) => { if (!open) onClose(); }}>
            <DialogContent size="4xl" showCloseButton={false} className="h-[calc(100svh-2rem)] max-sm:h-[calc(100svh-3rem)]">
                {shown && <DocumentView key={shown.id} document={shown} />}
            </DialogContent>
        </Dialog>
    );
}

function DocumentView({document}: {document: Document}) {
    const {t} = useTranslation("documents");
    const [broken, setBroken] = useState(false);
    const file = useQuery({
        queryKey: ["document-file", document.id],
        queryFn: () => getDocumentFile(document.id),
        // Up to 20 MB each, and often a passport: not kept once closed.
        gcTime: 0,
        staleTime: Infinity,
        retry: false,
    });

    return (
        <>
            <div className="flex shrink-0 items-center gap-1 border-b py-2 ps-(--space) pe-2 sm:pe-4">
                <DialogTitle className="min-w-0 flex-1 truncate text-base leading-normal">{document.originalName}</DialogTitle>
                <IconTooltipButton
                    variant="ghost"
                    size="icon-md"
                    disabled={!file.data}
                    onClick={() => file.data && saveFile(file.data, document.originalName)}
                    label={t("common:actions.download")}
                >
                    <DownloadSimpleIcon />
                </IconTooltipButton>
                <DialogClose asChild>
                    <Button variant="ghost" size="icon-md" aria-label={t("common:actions.close")}>
                        <XIcon />
                    </Button>
                </DialogClose>
            </div>
            {file.isError ? (
                <Message text={t("viewer.loadError")}>
                    <Button variant="outline" onClick={() => file.refetch()}>{t("common:actions.retry")}</Button>
                </Message>
            ) : !file.data ? (
                <div className="flex flex-1 items-center justify-center bg-shell"><Spinner /></div>
            ) : broken ? (
                // Damaged or password-protected files, mostly.
                <Message text={t("viewer.cannotShow")}>
                    <Button variant="outline" onClick={() => saveFile(file.data, document.originalName)}>{t("common:actions.download")}</Button>
                </Message>
            ) : documentView(document) === "image" ? (
                <Picture file={file.data} name={document.originalName} onError={() => setBroken(true)} />
            ) : (
                <PdfPages file={file.data} name={document.originalName} onError={() => setBroken(true)} />
            )}
        </>
    );
}

function Message({text, children}: {text: string; children: React.ReactNode}) {
    return (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 bg-shell p-(--space) text-center text-sm text-muted-foreground">
            <p>{text}</p>
            {children}
        </div>
    );
}

function Picture({file, name, onError}: {file: Blob; name: string; onError(): void}) {
    const [url, setUrl] = useState<string>();

    useEffect(() => {
        const objectUrl = URL.createObjectURL(file);
        setUrl(objectUrl);
        return () => URL.revokeObjectURL(objectUrl);
    }, [file]);

    return (
        <div className="flex min-h-0 flex-1 items-center justify-center bg-shell p-2 sm:p-4">
            {url && <img src={url} alt={name} className="max-h-full max-w-full object-contain" onError={onError} />}
        </div>
    );
}
