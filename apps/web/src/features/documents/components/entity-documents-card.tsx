import {type ReactNode, useRef, useState} from "react";
import {Link} from "react-router-dom";
import {createListCollection} from "@ark-ui/react";
import {EyeIcon, FileIcon, TrashIcon} from "@phosphor-icons/react";
import {DownloadSimpleIcon} from "@/components/ui/line-icons.tsx";
import {Button} from "@/components/ui/button.tsx";
import {IconTooltipButton} from "@/components/shared/icon-tooltip-button.tsx";
import {Card, CardContent, CardHeader, CardTitle} from "@/components/ui/card.tsx";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select.tsx";
import {useEntityDocuments} from "@/features/documents/hooks/use-entity-documents.ts";
import type {Document} from "@/features/documents/api/documents.api.ts";
import {DocumentViewerDialog} from "@/features/documents/components/document-viewer-dialog.tsx";
import {useDocumentActions} from "@/features/documents/hooks/use-document-actions.ts";
import {documentView} from "@/features/documents/utils/document-view.ts";
import {
    DOCUMENT_TYPE_LABEL_KEYS,
    type DocumentOwnerType,
    DocumentType,
    formatFileSize
} from "@/features/documents/types/document.types.ts";
import {useTranslation} from "react-i18next";
import {useAuth} from "@/features/auth/hooks/use-auth.ts";
import {hasPermission} from "@/features/auth/access.ts";
import {paths} from "@/routes/paths.ts";
import {formatDate} from "@/utils/date-formatter.ts";

interface EntityDocumentsCardProps {
    ownerType: DocumentOwnerType;
    ownerId: string;
    /** Extra controls next to Upload, e.g. a deal's "Generate" menu. */
    headerActions?: ReactNode;
    /**
     * On a client card: the client's deals. Their documents are listed too,
     * each tagged with its deal; uploads still go to the client.
     */
    clientDeals?: { id: string; dealNumber: string }[];
}

export function EntityDocumentsCard({ ownerType, ownerId, headerActions, clientDeals }: EntityDocumentsCardProps) {
    const { t, i18n } = useTranslation("documents");
    const { user } = useAuth();
    const canUpload = hasPermission(user, "documents.upload");
    const canDelete = hasPermission(user, "documents.delete");

    const { documents, isLoading } = useEntityDocuments(ownerType, ownerId, !!clientDeals);
    // E2E-11: a regenerated document (the reservation reissued at the
    // approved price) keeps its file name. The list is newest first, so the
    // first of a name on a record is current and the rest are replaced.
    const seen = new Set<string>();
    const replaced = new Set<string>();
    for (const doc of documents) {
        const key = `${doc.ownerType}:${doc.ownerId}:${doc.type}:${doc.originalName}`;
        if (seen.has(key)) replaced.add(doc.id);
        else seen.add(key);
    }
    const dealNumbers = new Map(clientDeals?.map((deal) => [deal.id, deal.dealNumber]));
    const actions = useDocumentActions();
    const [viewing, setViewing] = useState<Document | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [selectedType, setSelectedType] = useState<DocumentType>(DocumentType.OTHER);

    const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) {
            actions.upload.mutate({ file, ownerType, ownerId, type: selectedType });
        }
        e.target.value = "";
    };

    const typeCollection = createListCollection({
        items: Object.values(DocumentType).map(
            (type) => ({
                label: t(DOCUMENT_TYPE_LABEL_KEYS[type]),
                value: type
            })
        ),
    });

    return (
        <Card className="border pt-0">
            <CardHeader className="flex items-center justify-between border-b py-4">
                <CardTitle className="text-sm whitespace-nowrap text-muted-foreground">
                    {t("card.title")}{documents.length > 0 && ` (${documents.length})`}
                </CardTitle>
                <div className="flex flex-wrap items-center justify-end gap-2">
                    {headerActions}
                    {canUpload && (
                        <>
                            <Select
                                collection={typeCollection}
                                value={[selectedType]}
                                onValueChange={({ value }) => setSelectedType(value[0] as DocumentType)}
                            >
                                <SelectTrigger size="sm" className="w-40"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                    {typeCollection.items.map((item) => <SelectItem key={item.value} item={item}>{item.label}</SelectItem>)}
                                </SelectContent>
                            </Select>
                            <Button variant="secondary" size="sm" onClick={() => fileInputRef.current?.click()} disabled={actions.upload.isPending}>
                                {t("card.upload")}
                            </Button>
                            <input ref={fileInputRef} type="file" className="hidden" onChange={handleFileSelected} />
                        </>
                    )}
                </div>
            </CardHeader>
            <CardContent>
                {isLoading ? null : documents.length === 0 ? (
                    <p className="py-6 text-center text-sm text-muted-foreground">{t("card.empty")}</p>
                ) : (
                    <div className="flex flex-col divide-y">
                        {documents.map((doc) => (
                            <div key={doc.id} className="flex items-center gap-3 py-2.5 text-sm">
                                <FileIcon size={18} className="shrink-0 text-muted-foreground" />
                                <div className="min-w-0 flex-1">
                                    <p className={`truncate font-medium ${replaced.has(doc.id) ? "text-muted-foreground" : ""}`}>
                                        {documentView(doc) ? (
                                            <button type="button" className="max-w-full cursor-pointer truncate align-bottom hover:underline" onClick={() => setViewing(doc)}>
                                                {doc.originalName}
                                            </button>
                                        ) : doc.originalName}
                                    </p>
                                    <p className="text-xs text-muted-foreground">
                                        {doc.ownerType === "DEAL" && dealNumbers.has(doc.ownerId) && (
                                            <>
                                                <Link to={paths.deals.detail(doc.ownerId)} className="font-medium text-foreground hover:underline">
                                                    {t("card.fromDeal", { number: dealNumbers.get(doc.ownerId) })}
                                                </Link>
                                                {" · "}
                                            </>
                                        )}
                                        {t(DOCUMENT_TYPE_LABEL_KEYS[doc.type])} · {formatFileSize(doc.size)} · {doc.uploadedBy.fullName} · {formatDate(doc.createdAt, i18n.language).date}
                                        {replaced.has(doc.id) && <> · <span className="font-medium">{t("card.replaced")}</span></>}
                                    </p>
                                </div>
                                {/* On phones the name itself opens the document. */}
                                {documentView(doc) && (
                                    <IconTooltipButton variant="ghost" size="icon-sm" className="max-sm:hidden" onClick={() => setViewing(doc)} label={t("viewer.open")}>
                                        <EyeIcon className="size-3.5" />
                                    </IconTooltipButton>
                                )}
                                <Button variant="ghost" size="icon-sm" onClick={() => actions.download.mutate(doc)} aria-label={t("common:actions.download")}>
                                    <DownloadSimpleIcon className="size-3.5" />
                                </Button>
                                {canDelete && (
                                    <IconTooltipButton
                                        variant="ghost"
                                        size="icon-sm"
                                        onClick={() => actions.remove.mutate(doc.id)}
                                        disabled={actions.remove.isPending}
                                        label={t("common:actions.delete")}
                                    >
                                        <TrashIcon className="size-3.5 text-destructive" />
                                    </IconTooltipButton>
                                )}
                            </div>
                        ))}
                    </div>
                )}
            </CardContent>
            <DocumentViewerDialog document={viewing} onClose={() => setViewing(null)} />
        </Card>
    );
}