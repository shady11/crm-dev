import {roleLabel} from "@/features/rbac/utils/role-label.ts";
import {ScrollArea} from "@/components/ui/scroll-area.tsx";
import {InputGroup, InputGroupAddon, InputGroupInput} from "@/components/ui/input-group.tsx";
import {useMemo, useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {useTranslation} from "react-i18next";
import {MagnifyingGlassIcon} from "@phosphor-icons/react";
import {
    Dialog,
    DialogBody,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog.tsx";
import {Spinner} from "@/components/ui/spinner.tsx";
import {getRoleMembers} from "../api/rbac.api";
import type {Role} from "../types/rbac.types";

/**
 * Read-only: who currently holds a given Role. Each user has exactly one
 * role, so moving them elsewhere happens from the Users page, not here.
 */
export function RoleUsersDialog({role, onOpenChange}: {role: Role | null; onOpenChange(open: boolean): void}) {
    const {t} = useTranslation("rbac");
    const [search, setSearch] = useState("");

    const roleId = role?.id;

    const membersQuery = useQuery({
        queryKey: ["rbac", "role-members", roleId],
        queryFn: () => getRoleMembers(roleId!),
        enabled: roleId !== undefined,
    });

    const members = membersQuery.data ?? [];
    const filteredMembers = useMemo(() => {
        const query = search.trim().toLowerCase();
        if (!query) return members;
        return members.filter(
            (member) => member.fullName.toLowerCase().includes(query) || member.email.toLowerCase().includes(query),
        );
    }, [members, search]);

    return (
        <Dialog open={role !== null} onOpenChange={({open}) => onOpenChange(open)}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>{t("usersDialog.title", {name: roleLabel(t, role?.name)})}</DialogTitle>
                    <DialogDescription>{t("usersDialog.description")}</DialogDescription>
                </DialogHeader>

                <DialogBody className="space-y-3">
                    <InputGroup>
                        <InputGroupInput
                            placeholder={t("usersDialog.searchPlaceholder")}
                            aria-label={t("usersDialog.searchPlaceholder")}
                            value={search}
                            onChange={(event) => setSearch(event.target.value)}
                        />
                        <InputGroupAddon>
                            <MagnifyingGlassIcon className="size-4" />
                        </InputGroupAddon>
                    </InputGroup>

                    {membersQuery.isLoading ? (
                        <div className="flex h-32 items-center justify-center">
                            <Spinner />
                        </div>
                    ) : filteredMembers.length === 0 ? (
                        <p className="text-muted-foreground py-6 text-center text-sm">{t("usersDialog.empty")}</p>
                    ) : (
                        <ScrollArea className="max-h-80 [&>[data-slot=scroll-area-viewport]]:max-h-[inherit]">
                            <div className="space-y-1">
                                {filteredMembers.map((member) => (
                                    <div
                                        key={member.id}
                                        className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm"
                                    >
                                        <span className="flex-1">{member.fullName}</span>
                                        <span className="text-muted-foreground text-xs">{member.email}</span>
                                    </div>
                                ))}
                            </div>
                        </ScrollArea>
                    )}
                </DialogBody>
            </DialogContent>
        </Dialog>
    );
}
