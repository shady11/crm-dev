import {TrashIcon} from "@phosphor-icons/react";
import {XIcon} from "@/components/ui/line-icons.tsx";
import {
    ActionBar,
    ActionBarBody,
    ActionBarClose,
    ActionBarContent,
    ActionBarSeparator,
    ActionBarValue,
} from "@/components/ui/action-bar.tsx";
import {Button} from "@/components/ui/button.tsx";
import {useTranslation} from "react-i18next";
import {useAuth} from "@/features/auth/hooks/use-auth.ts";
import {hasPermission} from "@/features/auth/access.ts";

interface ClientsActionBarProps {
    selectedCount: number;
    isProcessing: boolean;
    onClear(): void;
    onDelete(): void;
}

export function ClientsActionBar({ selectedCount, isProcessing, onClear, onDelete }: ClientsActionBarProps) {
    const { t } = useTranslation("clients");
    const { user } = useAuth();
    const canDelete = hasPermission(user, "clients.delete");

    return (
        <ActionBar open={selectedCount > 0} onOpenChange={(open) => !open && onClear()}>
            <ActionBarContent aria-labelledby="clients-action-bar-count">
                <ActionBarValue id="clients-action-bar-count" count={selectedCount}>
                    {t("actionBar.selected", { count: selectedCount })}
                </ActionBarValue>

                <ActionBarSeparator />

                <ActionBarBody>
                    {canDelete && (
                        <Button
                            variant="ghost"
                            size="sm"
                            className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                            disabled={isProcessing}
                            isLoading={isProcessing}
                            onClick={onDelete}
                        >
                            <TrashIcon className="size-3.5" />
                            {t("actionBar.delete")}
                        </Button>
                    )}

                    <ActionBarClose asChild>
                        <Button variant="ghost" size="icon-sm" aria-label={t("actionBar.clearSelection")}>
                            <XIcon className="size-3.5" />
                        </Button>
                    </ActionBarClose>
                </ActionBarBody>
            </ActionBarContent>
        </ActionBar>
    );
}