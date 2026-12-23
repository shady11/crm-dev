import {useEffect, useState} from "react";
import {zodResolver} from "@hookform/resolvers/zod";
import {WarningIcon} from "@phosphor-icons/react";
import {CircleNotchIcon} from "@/components/ui/line-icons.tsx";
import {Controller, useForm} from "react-hook-form";
import {z} from "zod";
import {Button} from "@/components/ui/button.tsx";
import {Field, FieldDescription, FieldError, FieldGroup, FieldLabel} from "@/components/ui/field.tsx";
import {Input} from "@/components/ui/input.tsx";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select.tsx";
import {
    normalizeUnitStatus,
    normalizeUnitType,
    type Unit,
    UNIT_STATUS_LABEL_KEYS,
    UNIT_STATUS_VALUES,
    UNIT_TYPE_LABEL_KEYS,
    UNIT_TYPE_VALUES,
    UnitStatus,
    UnitType,
} from "@/features/units/types/unit.types.ts";
import {SheetBody, SheetClose, SheetFooter} from "@/components/ui/sheet.tsx";
import {createListCollection} from "@ark-ui/react";
import {
    NumberInput,
    NumberInputDecrement,
    NumberInputGroup,
    NumberInputIncrement,
    NumberInputInput
} from "@/components/ui/number-input.tsx";
import {Alert, AlertTitle} from "@/components/ui/alert.tsx";
import type {CreateUnitPayload} from "@/features/units/types/unit-payload.ts";
import {useTranslation} from "react-i18next";
import {useAuth} from "@/features/auth/hooks/use-auth.ts";
import {hasPermission} from "@/features/auth/access";
import {useParams} from "react-router-dom";
import {useUnit} from "@/features/units/hooks/use-unit.ts";
import {UnitDetailsFields} from "@/features/units/components/unit-details-fields.tsx";
import {
    EMPTY_UNIT_DETAILS,
    unitDetailsDraft,
    unitDetailsErrors,
    unitDetailsPayload,
    type UnitDetailsDraft,
} from "@/features/units/utils/unit-details.ts";

const unitSchema = z.object({
    number: z.string().trim().min(1),
    type: z.enum(UNIT_TYPE_VALUES),
    status: z.enum(UNIT_STATUS_VALUES),
    rooms: z.number().optional(),
    area: z.number().positive(),
    price: z.number().nonnegative(),
});

// RESERVED and SOLD are set only by the deal lifecycle — the API rejects them
// as a manual status, so the form only offers these two.
const MANUAL_STATUS_VALUES: UnitStatus[] = [UnitStatus.AVAILABLE, UnitStatus.UNAVAILABLE];

type UnitFormInput = z.input<typeof unitSchema>;
type UnitFormValues = z.infer<typeof unitSchema>;

type UnitFormProps = {
    unit?: Unit | null;
    errorMessage?: string;
    isSubmitting?: boolean;
    submitLabel?: string;
    onCancel?: () => void;
    onSubmit: (payload: CreateUnitPayload) => void;
};

const DEFAULT_VALUES: UnitFormValues = {
    number: "",
    type: UnitType.APARTMENT,
    status: UnitStatus.AVAILABLE,
    rooms: 1,
    area: 0,
    price: 0,
};

export function UnitForm({
                             unit,
                             errorMessage,
                             isSubmitting = false,
                             submitLabel,
                             onCancel,
                             onSubmit,
                         }: UnitFormProps) {
    const { t } = useTranslation("units");
    const { user } = useAuth();
    // SH-2: an existing unit's list price needs units.edit_price, and goes to
    // an approver without units.approve_price. A new unit's price is part of
    // creating it (inventory.manage).
    const isEdit = !!unit;
    const canEditPrice = !isEdit || hasPermission(user, "units.edit_price");
    const priceNeedsApproval = isEdit && canEditPrice && !hasPermission(user, "units.approve_price");

    const initialType = normalizeUnitType(unit?.type);
    const [, setSelectedType] =
        useState<UnitType>(initialType);

    const initialStatus = normalizeUnitStatus(unit?.status);
    const [, setSelectedStatus] =
        useState<UnitStatus>(initialStatus);
    const isStatusManagedByDeal = !MANUAL_STATUS_VALUES.includes(initialStatus);

    // The card's details come with the full unit; a list or chessboard unit
    // lacks some, so they are only sent once it has loaded, never blanked.
    const fullUnit = useUnit(unit?.id);
    const detailsReady = !unit || !!fullUnit.data;
    const routeProjectId = useParams<{projectId: string}>().projectId;
    const projectId = fullUnit.data?.project?.id ?? routeProjectId;
    const [details, setDetails] = useState<UnitDetailsDraft>(EMPTY_UNIT_DETAILS);
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- the draft starts from the unit once it has loaded
        if (fullUnit.data) setDetails(unitDetailsDraft(fullUnit.data));
    }, [fullUnit.data]);

    const form = useForm<UnitFormInput>({
        resolver: zodResolver(unitSchema),
        defaultValues: DEFAULT_VALUES,
    });

    useEffect(() => {
        form.reset({
            number: unit?.number ?? "",
            type: initialType,
            status: initialStatus,
            rooms: unit?.rooms ?? 1,
            area: Number(unit?.area ?? 0),
            price: Number(unit?.price ?? 0),
        });
    }, [form, unit]);

    const handleSubmit = (values: UnitFormValues) => {
        if (detailsReady && unitDetailsErrors(details).length > 0) return;
        onSubmit({
            ...(detailsReady ? unitDetailsPayload(details) : {}),
            number: values.number.trim(),
            type: values.type,
            status: values.status,
            rooms: values.rooms,
            area: values.area,
            price: values.price,
        });
    };

    const typeCollection = createListCollection({
        items: [
            ...UNIT_TYPE_VALUES.map((type) => ({
                label: t(UNIT_TYPE_LABEL_KEYS[type]),
                value: type,
            })),
        ]
    });

    const statusCollection = createListCollection({
        items: [
            ...(isStatusManagedByDeal ? [initialStatus] : MANUAL_STATUS_VALUES).map((status) => ({
                label: t(UNIT_STATUS_LABEL_KEYS[status]),
                value: status,
            })),
        ]
    });

    return (
        <form
            className="flex min-h-0 flex-1 flex-col"
            onSubmit={form.handleSubmit(handleSubmit)}
        >
            <SheetBody scrollFade>
                <FieldGroup className="gap-5 py-4">
                    <Controller
                        control={form.control}
                        name="number"
                        render={({ field, fieldState }) => (
                            <Field invalid={fieldState.invalid}>
                                <FieldLabel>{t("form.numberLabel")}</FieldLabel>
                                <Input
                                    {...field}
                                    placeholder={t("form.numberPlaceholder")}
                                />
                                <FieldError>{fieldState.error?.message}</FieldError>
                            </Field>
                        )}
                    />

                    <Controller
                        control={form.control}
                        name="type"
                        render={({ field, fieldState }) => (
                            <Field invalid={fieldState.invalid} orientation="responsive">
                                <FieldLabel>{t("common:labels.type")}</FieldLabel>
                                <Select
                                    collection={typeCollection}
                                    name={field.name}
                                    onValueChange={(item) => {
                                        const type = item.value[0] as UnitType;
                                        setSelectedType(type);
                                        form.setValue("type", type, {
                                            shouldDirty: true,
                                            shouldValidate: true,
                                        });
                                    }}
                                    value={[field.value]}
                                >
                                    <SelectTrigger className="w-full min-w-32">
                                        <SelectValue placeholder={t("common:placeholders.select")} />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {typeCollection.items.map((type) => (
                                            <SelectItem key={type.value} item={type}>
                                                {type.label}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                                <FieldError>{fieldState.error?.message}</FieldError>
                            </Field>
                        )}
                    />

                    <Controller
                        control={form.control}
                        name="rooms"
                        render={({ field, fieldState }) => (
                            <Field invalid={fieldState.invalid}>
                                <FieldLabel>{t("form.roomsLabel")}</FieldLabel>
                                <NumberInput
                                    value={field.value?.toString() ?? ""}
                                    min={1}
                                    disabled={isSubmitting}
                                    onValueChange={({ valueAsNumber }) =>
                                        field.onChange(
                                            Number.isNaN(valueAsNumber)
                                                ? undefined
                                                : valueAsNumber
                                        )
                                    }
                                >
                                    <NumberInputGroup>
                                        <NumberInputDecrement />
                                        <NumberInputInput/>
                                        <NumberInputIncrement />
                                    </NumberInputGroup>
                                </NumberInput>
                                <FieldError>{fieldState.error?.message}</FieldError>
                            </Field>
                        )}
                    />

                    <Controller
                        control={form.control}
                        name="area"
                        render={({ field, fieldState }) => (
                            <Field invalid={fieldState.invalid}>
                                <FieldLabel>{t("form.areaLabel")}</FieldLabel>
                                <Input
                                    {...field}
                                />
                                <FieldError>{fieldState.error?.message}</FieldError>
                            </Field>
                        )}
                    />

                    <Controller
                        control={form.control}
                        name="price"
                        render={({ field, fieldState }) => (
                            <Field invalid={fieldState.invalid}>
                                <FieldLabel>{t("common:labels.price")}</FieldLabel>
                                <Input
                                    {...field}
                                    disabled={!canEditPrice}
                                />
                                {!canEditPrice ? (
                                    <FieldDescription>{t("form.priceLocked")}</FieldDescription>
                                ) : priceNeedsApproval ? (
                                    <FieldDescription>{t("form.priceNeedsApproval")}</FieldDescription>
                                ) : null}
                                <FieldError>{fieldState.error?.message}</FieldError>
                            </Field>
                        )}
                    />

                    <Controller
                        control={form.control}
                        name="status"
                        render={({ field, fieldState }) => (
                            <Field invalid={fieldState.invalid} orientation="responsive">
                                <FieldLabel>{t("common:labels.status")}</FieldLabel>
                                <Select
                                    collection={statusCollection}
                                    disabled={isStatusManagedByDeal}
                                    name={field.name}
                                    onValueChange={(item) => {
                                        const status = item.value[0] as UnitStatus;
                                        setSelectedStatus(status);
                                        form.setValue("status", status, {
                                            shouldDirty: true,
                                            shouldValidate: true,
                                        });
                                    }}
                                    value={[field.value]}
                                >
                                    <SelectTrigger className="w-full min-w-32">
                                        <SelectValue placeholder={t("common:placeholders.select")} />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {statusCollection.items.map((status) => (
                                            <SelectItem key={status.value} item={status}>
                                                {status.label}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                                {isStatusManagedByDeal && (
                                    <FieldDescription>{t("form.statusManagedByDeal")}</FieldDescription>
                                )}
                                <FieldError>{fieldState.error?.message}</FieldError>
                            </Field>
                        )}
                    />

                    <UnitDetailsFields
                        projectId={projectId}
                        value={details}
                        disabled={isSubmitting || !detailsReady}
                        onChange={setDetails}
                    />

                    {errorMessage && (
                        <Alert variant="destructive" className="mt-4">
                            <WarningIcon />
                            <AlertTitle>{errorMessage}</AlertTitle>
                        </Alert>
                    )}
                </FieldGroup>
            </SheetBody>

            <SheetFooter>
                <SheetClose asChild>
                    {onCancel && (
                        <Button
                            variant="secondary"
                            className="flex-1"
                            disabled={isSubmitting}
                            onClick={onCancel}
                        >{t("common:actions.cancel")}</Button>
                    )}
                </SheetClose>
                <Button type="submit" className="flex-1" disabled={isSubmitting}>
                    {isSubmitting && <CircleNotchIcon className="animate-spin" />}
                    {submitLabel ?? (unit ? t("common:actions.saveChanges") : t("form.submitCreate"))}
                </Button>
            </SheetFooter>
        </form>
    );
}