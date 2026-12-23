import {useEffect, useState, type ReactNode} from "react";
import {useTranslation} from "react-i18next";
import {WarningIcon} from "@phosphor-icons/react";
import {Alert, AlertTitle} from "@/components/ui/alert.tsx";
import {Button} from "@/components/ui/button.tsx";
import {Input, type InputProps} from "@/components/ui/input.tsx";
import {
    Sheet,
    SheetBody,
    SheetContent,
    SheetDescription,
    SheetFooter,
    SheetHeader,
    SheetTitle
} from "@/components/ui/sheet.tsx";
import type {CreateCompanyPayload} from "../api/companies.api";
import type {Company} from "../types/company.types";
import {FieldGroup} from "@/components/ui/field.tsx";
import {SettingOptionSelect} from "@/features/setting-options/components/setting-option-select.tsx";
import {isStrongPassword} from "@/lib/password-policy.ts";

const EMPTY: CreateCompanyPayload = {
    name: "",
    phone: "",
    address: "",
    currency: "KGS",
    locale: "ru-RU",
    timezone: "Asia/Bishkek",
    adminFullName: "",
    adminEmail: "",
    adminPassword: "",
};

type Props = {
    open: boolean;
    /** null = create. A company = edit; the admin fields are hidden then. */
    company: Company | null;
    isSubmitting: boolean;
    /** Why the last save failed, shown in the form rather than a toast (SA-4). */
    formError?: string;
    onOpenChange(open: boolean): void;
    onSubmit(payload: CreateCompanyPayload): void;
};

export function CompanyFormSheet({open, company, isSubmitting, formError, onOpenChange, onSubmit}: Props) {
    const {t} = useTranslation("companies");
    const {t: tCommon} = useTranslation("common");
    const [form, setForm] = useState<CreateCompanyPayload>(EMPTY);
    const [localError, setLocalError] = useState<string | undefined>();
    const shownError = localError ?? formError;

    useEffect(() => {
        if (!open) return;
        setLocalError(undefined);

        setForm(
            company
                ? {
                      ...EMPTY,
                      name: company.name,
                      phone: company.phone ?? "",
                      address: company.address ?? "",
                      currency: company.currency ?? "",
                      locale: company.locale ?? "",
                      timezone: company.timezone ?? "",
                  }
                : EMPTY,
        );
    }, [open, company]);

    const set = (key: keyof CreateCompanyPayload) => (event: React.ChangeEvent<HTMLInputElement>) =>
        setForm((previous) => ({...previous, [key]: event.target.value}));

    const isEdit = company !== null;

    return (
        <Sheet open={open} onOpenChange={({open: isOpen}) => onOpenChange(isOpen)}>
            <SheetContent className="sm:max-w-md" variant="inset">
                <SheetHeader>
                    <SheetTitle>
                        {isEdit ? t("form.editTitle", {name: company.name}) : t("form.newTitle")}
                    </SheetTitle>
                    <SheetDescription>
                        {isEdit ? t("form.editDescription") : t("form.newDescription")}
                    </SheetDescription>
                </SheetHeader>

                <form
                    className="flex min-h-0 flex-1 flex-col"
                    onSubmit={(event) => {
                        event.preventDefault();
                        // SA-1: a blank password means "generate one"; send
                        // nothing rather than an empty string.
                        const {adminPassword, ...rest} = form;
                        // SA-6: the same rule as every other password.
                        if (adminPassword?.trim() && !isStrongPassword(adminPassword)) {
                            setLocalError(t("form.errors.weakPassword"));
                            return;
                        }
                        setLocalError(undefined);
                        onSubmit(adminPassword?.trim() ? {...rest, adminPassword} : rest);
                    }}
                >
                    <SheetBody scrollFade>
                        {/* At the top, so it is seen without scrolling down to it. */}
                        {shownError ? (
                            <Alert variant="destructive" className="mt-4">
                                <WarningIcon />
                                <AlertTitle>{shownError}</AlertTitle>
                            </Alert>
                        ) : null}
                        <FieldGroup className="gap-5 py-4">
                            <Field
                                label={t("form.fields.name")}
                                required
                                value={form.name}
                                onChange={set("name")}
                            />
                            <Field label={t("form.fields.phone")} value={form.phone ?? ""} onChange={set("phone")} />
                            <Field
                                label={t("form.fields.address")}
                                value={form.address ?? ""}
                                onChange={set("address")}
                            />

                            <div className="grid gap-4">
                                <SelectField label={t("form.fields.currency")}>
                                    <SettingOptionSelect
                                        type="CURRENCY"
                                        value={form.currency ?? ""}
                                        onChange={(value) => setForm((previous) => ({...previous, currency: value}))}
                                    />
                                </SelectField>
                                <SelectField label={t("form.fields.locale")}>
                                    <SettingOptionSelect
                                        type="LOCALE"
                                        value={form.locale ?? ""}
                                        onChange={(value) => setForm((previous) => ({...previous, locale: value}))}
                                    />
                                </SelectField>
                                <SelectField label={t("form.fields.timezone")}>
                                    <SettingOptionSelect
                                        type="TIMEZONE"
                                        value={form.timezone ?? ""}
                                        onChange={(value) => setForm((previous) => ({...previous, timezone: value}))}
                                    />
                                </SelectField>
                            </div>

                            {isEdit ? null : (
                                <div className="border-t pt-4">
                                    <p className="mb-3 text-sm font-medium">{t("form.adminSectionTitle")}</p>
                                    <div className="space-y-4">
                                        <Field
                                            label={t("form.fields.adminFullName")}
                                            required
                                            value={form.adminFullName}
                                            onChange={set("adminFullName")}
                                        />
                                        <Field
                                            label={t("form.fields.adminEmail")}
                                            type="email"
                                            required
                                            value={form.adminEmail}
                                            onChange={set("adminEmail")}
                                        />
                                        <Field
                                            label={t("form.fields.adminPassword")}
                                            type="password"
                                            value={form.adminPassword ?? ""}
                                            onChange={set("adminPassword")}
                                            minLength={8}
                                            autoComplete="new-password"
                                            hint={t("form.adminPasswordHint")}
                                        />
                                    </div>
                                </div>
                            )}
                        </FieldGroup>

                    </SheetBody>

                    <SheetFooter>
                        <Button type="submit" className="flex-1" disabled={isSubmitting}>
                            {isSubmitting
                                ? tCommon("actions.saving")
                                : isEdit
                                    ? tCommon("actions.saveChanges")
                                    : t("form.submit.create")}
                        </Button>
                    </SheetFooter>
                </form>
            </SheetContent>
        </Sheet>
    );
}

type FieldProps = InputProps & {label: string; hint?: string};

function Field({label, hint, ...props}: FieldProps) {
    return (
        <label className="block space-y-1.5">
            <span className="text-sm font-medium">{label}</span>
            <Input aria-label={label} {...props} />
            {hint ? <span className="text-muted-foreground block text-xs">{hint}</span> : null}
        </label>
    );
}

function SelectField({label, children}: {label: string; children: ReactNode}) {
    return (
        <div className="space-y-1.5">
            <span className="text-sm font-medium">{label}</span>
            {children}
        </div>
    );
}
