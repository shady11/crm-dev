import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {GridFourIcon} from "@phosphor-icons/react";
import { Button } from "@/components/ui/button.tsx";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet.tsx";
import { api } from "@/lib/api.ts";
import {BulkUnitsForm, type UnitRow} from "@/features/units/components/bulk-units-form.tsx";
import type {Unit} from "@/features/units/types/unit.types.ts";
import {useTranslation} from "react-i18next";
import {useAuth} from "@/features/auth/hooks/use-auth.ts";
import {hasPermission} from "@/features/auth/access";

interface AddUnitsBulkButtonProps {
    floorId: string;
    floorNumber: number;
    allBlockUnits?: Unit[];
}

export function AddUnitsBulkButton({
                                       floorId,
                                       floorNumber,
                                       allBlockUnits = []
                                   }: AddUnitsBulkButtonProps) {
    const { t } = useTranslation("units");
    const { user } = useAuth();
    const queryClient = useQueryClient();
    const [open, setOpen] = useState(false);

    const createUnitsBulkMutation = useMutation({
        mutationFn: (payload: { units: UnitRow[] }) =>
            api.post(`/floors/${floorId}/units/bulk`, payload),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ["project-tree"] });
            setOpen(false);
        },
    });

    const lastGlobalUnitNumber = allBlockUnits.length > 0
        ? Math.max(...allBlockUnits.map(u => parseInt(u.number) || 0))
        : 0;

    // Bulk-creating units is COMPANY_ADMIN only (POST /floors/:id/units/bulk).
    if (!hasPermission(user, "inventory.manage")) {
        return null;
    }

    return (
        <>
            <Button
                size="sm"
                variant="outline"
                onClick={() => setOpen(true)}
            >
                <GridFourIcon className="size-3" />
                {/* Icon only on phones, where the row has no room for the label. */}
                <span className="max-sm:sr-only">{t("actions.bulkUnits")}</span></Button>

            <Sheet
                onOpenChange={({ open: isOpen }) => setOpen(isOpen)}
                open={open}
            >
                <SheetContent variant="inset" className="sm:max-w-md">
                    <SheetHeader>
                        <SheetTitle>{t("sheets.bulkAddTitle", { number: floorNumber })}</SheetTitle>
                    </SheetHeader>
                    <BulkUnitsForm
                        existingUnits={allBlockUnits.map(u => ({ number: u.number }))}
                        lastGlobalUnitNumber={lastGlobalUnitNumber}
                        errorMessage={
                            createUnitsBulkMutation.isError
                                ? t("bulk.errorGeneric")
                                : undefined
                        }
                        isSubmitting={createUnitsBulkMutation.isPending}
                        onCancel={() => setOpen(false)}
                        onSubmit={(payload) => createUnitsBulkMutation.mutate(payload)}
                    />
                </SheetContent>
            </Sheet>
        </>
    );
}