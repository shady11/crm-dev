import {useEffect, useRef, useState} from "react";
import {useTranslation} from "react-i18next";
import {IconTooltipButton} from "@/components/shared/icon-tooltip-button.tsx";
import {Button} from "@/components/ui/button.tsx";
import {MinusIcon, PlusIcon} from "@/components/ui/line-icons.tsx";
import {Spinner} from "@/components/ui/spinner.tsx";
import type {PdfView} from "@/features/documents/lib/pdf-engine.ts";

/** The pages of a PDF, scrolling, with the page number and zoom below. */
export function PdfPages({file, name, onError}: {file: Blob; name: string; onError(): void}) {
    const {t} = useTranslation("documents");
    const containerRef = useRef<HTMLDivElement>(null);
    const viewRef = useRef<PdfView | null>(null);
    const onErrorRef = useRef(onError);
    const [pages, setPages] = useState(0);
    const [page, setPage] = useState(1);
    const [scale, setScale] = useState(1);

    useEffect(() => {
        onErrorRef.current = onError;
    }, [onError]);

    useEffect(() => {
        const container = containerRef.current;
        if (!container) return;
        let cancelled = false;
        const fail = (error: unknown) => {
            if (cancelled) return;
            console.error(error);
            onErrorRef.current();
        };

        import("@/features/documents/lib/pdf-engine.ts")
            .then(({openPdf}) => {
                if (cancelled) return;
                viewRef.current = openPdf({
                    container,
                    file,
                    onPages: setPages,
                    onPage: setPage,
                    onScale: setScale,
                    onError: fail,
                });
            })
            .catch(fail);

        return () => {
            cancelled = true;
            viewRef.current?.destroy();
            viewRef.current = null;
        };
    }, [file]);

    return (
        <>
            <div className="relative min-h-0 flex-1 bg-shell">
                <div
                    ref={containerRef}
                    className="absolute inset-0 overflow-auto overscroll-contain outline-none"
                    tabIndex={0}
                    role="document"
                    aria-label={name}
                >
                    <div className="pdfViewer" />
                </div>
                {pages === 0 && (
                    <div className="absolute inset-0 flex items-center justify-center">
                        <Spinner />
                    </div>
                )}
            </div>
            <div className="flex shrink-0 items-center justify-between gap-2 border-t px-(--space) py-2">
                <span className="text-sm text-muted-foreground tabular-nums">
                    {pages > 0 && t("viewer.page", {page, pages})}
                </span>
                <div className="flex items-center gap-1">
                    <IconTooltipButton variant="ghost" size="icon-md" disabled={pages === 0} onClick={() => viewRef.current?.zoomOut()} label={t("viewer.zoomOut")}>
                        <MinusIcon />
                    </IconTooltipButton>
                    <Button
                        variant="ghost"
                        size="md"
                        className="w-16 px-0 tabular-nums"
                        disabled={pages === 0}
                        onClick={() => viewRef.current?.fit()}
                        aria-label={t("viewer.fit")}
                        title={t("viewer.fit")}
                    >
                        {Math.round(scale * 100)}%
                    </Button>
                    <IconTooltipButton variant="ghost" size="icon-md" disabled={pages === 0} onClick={() => viewRef.current?.zoomIn()} label={t("viewer.zoomIn")}>
                        <PlusIcon />
                    </IconTooltipButton>
                </div>
            </div>
        </>
    );
}
