import {useState} from "react";
import {ReceiptIcon} from "@phosphor-icons/react";
import {CircleNotchIcon} from "@/components/ui/line-icons.tsx";
import {useTranslation} from "react-i18next";
import {IconTooltipButton} from "@/components/shared/icon-tooltip-button.tsx";
import type {Document} from "@/features/documents/api/documents.api.ts";
import {DocumentViewerDialog} from "@/features/documents/components/document-viewer-dialog.tsx";
import {useIssueReceipt} from "@/features/payments/hooks/use-issue-receipt.ts";

/** Opens a payment's receipt in the app, issuing it the first time. */
export function ReceiptButton({dealId, paymentId, receiptNumber}: {dealId: string; paymentId: string; receiptNumber: string}) {
    const {t} = useTranslation("payments");
    const receipt = useIssueReceipt();
    const [viewing, setViewing] = useState<Document | null>(null);

    return (
        <>
            <IconTooltipButton
                variant="ghost"
                size="icon-sm"
                disabled={receipt.isPending}
                onClick={() => receipt.mutate({dealId, paymentId}, {onSuccess: setViewing})}
                label={t("receipt.download", {number: receiptNumber})}
            >
                {receipt.isPending ? <CircleNotchIcon className="size-3.5 animate-spin" /> : <ReceiptIcon className="size-3.5" />}
            </IconTooltipButton>
            <DocumentViewerDialog document={viewing} onClose={() => setViewing(null)} />
        </>
    );
}
