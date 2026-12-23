import {useState} from "react";
import {PlusIcon} from "@/components/ui/line-icons.tsx";
import {Button} from "@/components/ui/button.tsx";
import {Sheet, SheetContent, SheetHeader, SheetTitle} from "@/components/ui/sheet.tsx";
import {UnitForm} from "./unit-form.tsx";
import type {Floor} from "@/features/floors/types/floor.types.ts";
import {useCreateUnit} from "@/features/units/hooks/use-create-unit.ts";
import {useTranslation} from "react-i18next";
import {useAuth} from "@/features/auth/hooks/use-auth.ts";
import {hasPermission} from "@/features/auth/access";

interface AddUnitButtonProps {
    floor: Floor;
}

export function AddUnitButton({
                                  floor,
                              }: AddUnitButtonProps) {
    const { t } = useTranslation("units");
    const { user } = useAuth();
    const [open, setOpen] = useState(false);

    const createUnitMutation = useCreateUnit({
        floorId: floor.id,
        onSuccess: () => setOpen(false),
    });

    // Creating a unit is COMPANY_ADMIN only (POST /floors/:id/units).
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
                <PlusIcon className="size-3" />
                {/* Icon only on phones, where the row has no room for the label. */}
                <span className="max-sm:sr-only">{t("actions.addUnit")}</span></Button>

            <Sheet
                open={open}
                onOpenChange={({ open }) => setOpen(open)}
            >
                <SheetContent
                    variant="inset"
                    className="sm:max-w-sm"
                >
                    <SheetHeader>
                        <SheetTitle>
                            {t("sheets.addTitle", { number: floor.number })}
                        </SheetTitle>
                    </SheetHeader>

                    <UnitForm
                        errorMessage={
                            createUnitMutation.isError
                                ? t("form.errorCreate")
                                : undefined
                        }
                        isSubmitting={createUnitMutation.isPending}
                        submitLabel={t("form.submitCreate")}
                        onCancel={() => setOpen(false)}
                        onSubmit={createUnitMutation.mutate}
                    />
                </SheetContent>
            </Sheet>
        </>
    );
}