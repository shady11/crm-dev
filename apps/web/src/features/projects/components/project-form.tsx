import {useEffect, useState} from "react";
import {zodResolver} from "@hookform/resolvers/zod";
import {WarningIcon} from "@phosphor-icons/react";
import {CircleNotchIcon} from "@/components/ui/line-icons.tsx";
import {Controller, useForm} from "react-hook-form";
import {z} from "zod";

import {Button} from "@/components/ui/button.tsx";
import {Field, FieldDescription, FieldError, FieldGroup, FieldLabel,} from "@/components/ui/field.tsx";
import {Input} from "@/components/ui/input.tsx";
import {DateField} from "@/components/shared/date-field.tsx";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue,} from "@/components/ui/select.tsx";
import type {ProjectPayload} from "@/features/projects/api/projects.api";
import {
    normalizeProjectStatus,
    type Project,
    PROJECT_STATUS_LABEL_KEYS,
    PROJECT_STATUS_VALUES,
    ProjectStatus,
} from "@/features/projects/types/project.types";
import {SheetBody, SheetClose, SheetFooter} from "@/components/ui/sheet.tsx";
import {createListCollection} from "@ark-ui/react";
import {Alert, AlertTitle} from "@/components/ui/alert.tsx";
import {useTranslation} from "react-i18next";
import {useMemo} from "react";

type ProjectFormValues = {
    name: string;
    address?: string;
    status: ProjectStatus;
    handoverDate?: string;
};

type ProjectFormProps = {
    project?: Project | null;
    errorMessage?: string;
    isSubmitting?: boolean;
    submitLabel?: string;
    onCancel?: () => void;
    onSubmit: (payload: ProjectPayload) => void;
};

const DEFAULT_VALUES: ProjectFormValues = {
    name: "",
    address: "",
    status: ProjectStatus.DRAFT,
};

export function ProjectForm({
                                project,
                                errorMessage,
                                isSubmitting = false,
                                submitLabel,
                                onCancel,
                                onSubmit,
                            }: ProjectFormProps) {
    const { t } = useTranslation("projects");

    const projectSchema = useMemo(() => z.object({
        name: z.string().trim().min(2, t("form.validation.nameMin")),
        address: z.string().trim().optional(),
        status: z.enum(PROJECT_STATUS_VALUES, t("form.validation.statusRequired")),
        handoverDate: z.string().optional(),
    }), [t]);

    // E2E-11: a new project starts as Draft, closed to sales while its
    // blocks and units are set up. normalizeProjectStatus falls back to
    // Active for an unknown status, so it is only for an existing project.
    const initialStatus = project ? normalizeProjectStatus(project.status) : DEFAULT_VALUES.status;
    const [, setSelectedStatus] =
        useState<ProjectStatus>(initialStatus);

    const form = useForm<ProjectFormValues>({
        resolver: zodResolver(projectSchema),
        defaultValues: {
            ...DEFAULT_VALUES,
            status: initialStatus,
        },
    });

    useEffect(() => {
        form.reset({
            name: project?.name ?? "",
            address: project?.address ?? "",
            status: initialStatus,
            handoverDate: project?.handoverDate?.slice(0, 10) ?? "",
        });
    }, [form, initialStatus, project?.address, project?.name, project?.handoverDate]);
    const handleSubmit = (values: ProjectFormValues) => {
        onSubmit({
            name: values.name.trim(),
            address: values.address?.trim() ?? "",
            status: values.status,
            handoverDate: values.handoverDate || null,
        });
    };

    const statusCollection = createListCollection({
        items: [
            ...PROJECT_STATUS_VALUES.map((status) => ({
                label: t(PROJECT_STATUS_LABEL_KEYS[status]),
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
                        name="name"
                        render={({ field, fieldState }) => (
                            <Field invalid={fieldState.invalid}>
                                <FieldLabel>{t("form.nameLabel")}</FieldLabel>
                                <Input
                                    {...field}
                                    placeholder={t("form.namePlaceholder")}
                                    aria-label={t("form.namePlaceholder")}
                                />
                                <FieldError>{fieldState.error?.message}</FieldError>
                            </Field>
                        )}
                    />
                    <Controller
                        control={form.control}
                        name="address"
                        render={({ field, fieldState }) => (
                            <Field invalid={fieldState.invalid}>
                                <FieldLabel>{t("form.addressLabel")}</FieldLabel>
                                <Input
                                    {...field}
                                    placeholder={t("form.addressPlaceholder")}
                                    aria-label={t("form.addressPlaceholder")}
                                />
                                <FieldError>{fieldState.error?.message}</FieldError>
                            </Field>
                        )}
                    />
                    <Controller
                        control={form.control}
                        name="handoverDate"
                        render={({ field }) => (
                            <Field>
                                <FieldLabel>{t("form.handoverDateLabel")}</FieldLabel>
                                <DateField value={field.value ?? ""} onChange={(value) => field.onChange(value)} clearable />
                                <FieldDescription>{t("form.handoverDateHint")}</FieldDescription>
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
                                    name={field.name}
                                    onValueChange={(item) => {
                                        const status = item.value[0] as ProjectStatus;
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
                                {/* E2E-11: a new project starts as Draft, closed for sales. */}
                                <FieldDescription>{t("form.statusHint")}</FieldDescription>
                                <FieldError>{fieldState.error?.message}</FieldError>
                            </Field>
                        )}
                    />
                </FieldGroup>


                {errorMessage && (
                    <Alert variant="destructive" className="mt-4">
                        <WarningIcon />
                        <AlertTitle>{errorMessage}</AlertTitle>
                    </Alert>
                )}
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
                    {isSubmitting && <CircleNotchIcon className="animate-spin"/>}
                    {submitLabel ?? (project ? t("common:actions.saveChanges") : t("form.submitCreate"))}
                </Button>
            </SheetFooter>
        </form>
    );
}
