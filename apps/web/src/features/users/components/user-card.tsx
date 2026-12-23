import {roleLabel} from "@/features/rbac/utils/role-label.ts";
import {useState} from "react";
import {EnvelopeIcon, PencilSimpleIcon, PhoneIcon, TrashIcon, UserIcon} from "@phosphor-icons/react";
import {Badge} from "@/components/ui/badge.tsx";
import {Button} from "@/components/ui/button.tsx";
import {Separator} from "@/components/ui/separator.tsx";
import {Status} from "@/components/ui/status.tsx";
import {Item, ItemContent, ItemDescription, ItemMedia, ItemTitle} from "@/components/ui/item";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog.tsx";
import type {User} from "@/features/users/types/user.types.ts";
import {useTranslation} from "react-i18next";

type Props = {
    user: User;
    onEdit?: (user: User) => void;
    onDelete?: (user: User) => void;
    isDeleting?: boolean;
};

export function UserCard({ user, onEdit, onDelete, isDeleting }: Props) {
    const { t } = useTranslation("users");
    const { t: tCommon } = useTranslation("common");
    const [deactivateOpen, setDeactivateOpen] = useState(false);

    return (
        <>
            <Item variant="default" className="border border-secondary p-4">
                <div className="flex w-full flex-col gap-4">
                    <div className="flex w-full items-center gap-4">
                        <ItemMedia variant="icon">
                            <UserIcon className="size-10" weight="light" />
                        </ItemMedia>
                        <ItemContent className="gap-0">
                            <div className="flex items-center gap-2">
                                <ItemTitle className="text-lg">{user.fullName}</ItemTitle>
                                {!user.isActive && <Status size="sm" variant="default" className="bg-gray-400" />}
                            </div>
                            <ItemDescription className="flex items-center gap-1 text-xs">
                                <EnvelopeIcon className="size-3" />
                                {user.email}
                            </ItemDescription>
                            {user.phone && (
                                <ItemDescription className="flex items-center gap-1 text-xs">
                                    <PhoneIcon className="size-3" />
                                    {user.phone}
                                </ItemDescription>
                            )}
                        </ItemContent>
                        <Badge variant="default">{roleLabel(t, user.role.name)}</Badge>
                    </div>

                    <Separator />

                    <div className="flex items-center justify-end gap-2">
                        <Button variant="outline" size="sm" onClick={() => onEdit?.(user)}>
                            <PencilSimpleIcon className="size-3" />
                            {tCommon("actions.edit")}
                        </Button>
                        <Button variant="destructive" size="sm" onClick={() => setDeactivateOpen(true)}>
                            <TrashIcon className="size-3" />
                            {t("card.deactivate")}
                        </Button>
                    </div>
                </div>
            </Item>

            <AlertDialog open={deactivateOpen} onOpenChange={({ open }) => setDeactivateOpen(open)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{t("card.deactivateDialog.title")}</AlertDialogTitle>
                        <AlertDialogDescription>
                            {t("card.deactivateDialog.description", { name: user.fullName })}
                        </AlertDialogDescription>
                    </AlertDialogHeader>

                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={isDeleting}>{tCommon("actions.cancel")}</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            disabled={isDeleting}
                            onClick={() => {
                                onDelete?.(user);
                                setDeactivateOpen(false);
                            }}
                        >
                            {t("card.deactivate")}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}