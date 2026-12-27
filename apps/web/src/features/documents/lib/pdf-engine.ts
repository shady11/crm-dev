// pdf.js and its page viewer, in one module so they load together and only
// when a PDF is opened. The "legacy" build is the one that still runs on
// phones that haven't been updated for a few years. The viewer reads pdf.js
// from globalThis, so the order of these two imports matters.
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import {EventBus, LinkTarget, PDFLinkService, PDFViewer} from "pdfjs-dist/legacy/web/pdf_viewer.mjs";
import "./pdf-pages.css";

// Served by the pdfjsAssets plugin in vite.config.ts.
const ASSETS = `${import.meta.env.BASE_URL}pdfjs/${pdfjs.version}/`;

pdfjs.GlobalWorkerOptions.workerSrc = `${ASSETS}pdf.worker.min.js`;

export type PdfView = {
    zoomIn(): void;
    zoomOut(): void;
    fit(): void;
    destroy(): void;
};

type PdfViewOptions = {
    /** The scrolling element; must be positioned, with one empty div inside. */
    container: HTMLDivElement;
    file: Blob;
    onPages(count: number): void;
    onPage(page: number): void;
    onScale(scale: number): void;
    onError(error: unknown): void;
};

// The page width, but not enlarged past 125% on a wide screen.
const FIT = "auto";

/** Shows a PDF in the container. Pages are drawn as they scroll into view. */
export function openPdf({container, file, onPages, onPage, onScale, onError}: PdfViewOptions): PdfView {
    const eventBus = new EventBus();
    const linkService = new PDFLinkService({
        eventBus,
        externalLinkTarget: LinkTarget.BLANK,
        externalLinkRel: "noopener noreferrer nofollow",
    });
    const viewer = new PDFViewer({
        container,
        eventBus,
        linkService,
        // Read-only: filled-in form fields are drawn as part of the page.
        annotationMode: pdfjs.AnnotationMode.ENABLE,
        // The browser's own selection, coloured in pdf-pages.css.
        enableSelectionRendering: false,
    });
    linkService.setViewer(viewer);

    let task: ReturnType<typeof pdfjs.getDocument> | undefined;
    let destroyed = false;
    let fitted = true;

    const fit = () => {
        fitted = true;
        if (viewer.pagesCount > 0) viewer.currentScaleValue = FIT;
    };

    eventBus.on("pagesinit", () => {
        fit();
        onPages(viewer.pagesCount);
    });
    eventBus.on("pagechanging", ({pageNumber}: {pageNumber: number}) => onPage(pageNumber));
    eventBus.on("scalechanging", ({scale}: {scale: number}) => onScale(scale));

    // Turning the phone or resizing the window keeps the page fitted.
    const resize = new ResizeObserver(() => {
        if (fitted) fit();
        viewer.update();
    });
    resize.observe(container);

    const load = async () => {
        const data = await file.arrayBuffer();
        if (destroyed) return;
        task = pdfjs.getDocument({
            data,
            cMapUrl: `${ASSETS}cmaps/`,
            standardFontDataUrl: `${ASSETS}standard_fonts/`,
            wasmUrl: `${ASSETS}wasm/`,
            // The Content-Security-Policy doesn't allow WebAssembly; pdf.js
            // decodes scans with its plain JavaScript versions instead.
            useWasm: false,
            // Would need a second worker file; documents here are small.
            disableWorkerRendering: true,
        });
        const pdf = await task.promise;
        if (destroyed) return;
        viewer.setDocument(pdf);
        linkService.setDocument(pdf, null);
    };
    load().catch((error) => {
        if (!destroyed) onError(error);
    });

    return {
        zoomIn: () => {
            fitted = false;
            viewer.increaseScale();
        },
        zoomOut: () => {
            fitted = false;
            viewer.decreaseScale();
        },
        fit,
        destroy: () => {
            destroyed = true;
            resize.disconnect();
            viewer.setDocument(null as never);
            linkService.setDocument(null, null);
            void task?.destroy();
        },
    };
}
