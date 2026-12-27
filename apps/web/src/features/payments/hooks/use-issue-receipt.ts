import {useMutation, useQueryClient} from "@tanstack/react-query";
import {useTranslation} from "react-i18next";
import {toast} from "@/components/ui/toast.tsx";
import {issueReceipt} from "@/features/payments/api/payments.api.ts";

/** Issues a payment's receipt, or fetches the one already issued. */
export function useIssueReceipt() {
    const {t} = useTranslation("payments");
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({dealId, paymentId}: {dealId: string; paymentId: string}) => issueReceipt(dealId, paymentId),
        // A first receipt is a new file in the deal's documents.
        onSuccess: () => queryClient.invalidateQueries({queryKey: ["documents"]}),
        onError: () => toast.error({title: t("receipt.error")}),
    });
}
