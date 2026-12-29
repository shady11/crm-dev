import {useEffect, useState, type ReactNode} from "react";
import {useTranslation} from "react-i18next";
import {Button} from "@/components/ui/button.tsx";
import {Input} from "@/components/ui/input.tsx";
import {Textarea} from "@/components/ui/textarea.tsx";
import {Checkbox} from "@/components/ui/checkbox.tsx";
import {Switch} from "@/components/ui/switch.tsx";
import {
    Sheet,
    SheetBody,
    SheetContent,
    SheetDescription,
    SheetFooter,
    SheetHeader,
    SheetTitle,
} from "@/components/ui/sheet.tsx";
import {FieldGroup} from "@/components/ui/field.tsx";
import {SettingOptionSelect} from "@/features/setting-options/components/setting-option-select.tsx";
import type {PlanPayload} from "../api/plans.api";
import {PLAN_FEATURES, type Plan} from "../types/plan.types";

type Props = {
    open: boolean;
    /** null = create. */
    plan: Plan | null;
    isSubmitting: boolean;
    onOpenChange(open: boolean): void;
    onSubmit(payload: PlanPayload): void;
};

// Kept as strings while editing so a cleared input stays empty instead of
// snapping to 0 — and empty is meaningful here: "unlimited" / "no add-on".
type Form = {
    name: string;
    description: string;
    priceMonthly: string;
    priceYearly: string;
    priceByAgreement: boolean;
    currency: string;
    maxProjects: string;
    maxUsers: string;
    extraProjectPrice: string;
    extraUserPrice: string;
    features: string[];
    highlights: string;
    isActive: boolean;
    sortOrder: string;
    trialDays: string;
};

const EMPTY: Form = {
    name: "",
    description: "",
    priceMonthly: "",
    priceYearly: "",
    priceByAgreement: false,
    currency: "USD",
    maxProjects: "",
    maxUsers: "",
    extraProjectPrice: "",
    extraUserPrice: "",
    features: [],
    highlights: "",
    isActive: true,
    sortOrder: "0",
    trialDays: "",
};

const str = (value: string | number | null) => (value === null ? "" : String(Number(value)));

function toForm(plan: Plan): Form {
    return {
        name: plan.name,
        description: plan.description ?? "",
        priceMonthly: str(plan.priceMonthly),
        priceYearly: str(plan.priceYearly),
        priceByAgreement: plan.priceByAgreement,
        currency: plan.currency,
        maxProjects: str(plan.maxProjects),
        maxUsers: str(plan.maxUsers),
        extraProjectPrice: str(plan.extraProjectPrice),
        extraUserPrice: str(plan.extraUserPrice),
        features: plan.features,
        highlights: plan.highlights.join("\n"),
        isActive: plan.isActive,
        sortOrder: String(plan.sortOrder),
        trialDays: str(plan.trialDays),
    };
}

const orNull = (value: string) => (value.trim() === "" ? null : Number(value));

function toPayload(form: Form): PlanPayload {
    return {
        name: form.name.trim(),
        description: form.description.trim() || null,
        priceMonthly: Number(form.priceMonthly),
        priceYearly: Number(form.priceYearly),
        priceByAgreement: form.priceByAgreement,
        currency: form.currency,
        maxProjects: orNull(form.maxProjects),
        maxUsers: orNull(form.maxUsers),
        extraProjectPrice: orNull(form.extraProjectPrice),
        extraUserPrice: orNull(form.extraUserPrice),
        features: form.features,
        highlights: form.highlights.split("\n").map((line) => line.trim()).filter(Boolean),
        isActive: form.isActive,
        sortOrder: Number(form.sortOrder || 0),
        trialDays: orNull(form.trialDays),
    };
}

export function PlanFormSheet({open, plan, isSubmitting, onOpenChange, onSubmit}: Props) {
    const {t} = useTranslation("plans");
    const {t: tCommon} = useTranslation("common");
    const [form, setForm] = useState<Form>(EMPTY);

    useEffect(() => {
        if (open) setForm(plan ? toForm(plan) : EMPTY);
    }, [open, plan]);

    const set = (key: keyof Form) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        setForm((previous) => ({...previous, [key]: event.target.value}));

    const toggleFeature = (feature: string, on: boolean) =>
        setForm((previous) => ({
            ...previous,
            features: on
                ? [...previous.features.filter((key) => key !== feature), feature]
                : previous.features.filter((key) => key !== feature),
        }));

    const isEdit = plan !== null;

    return (
        <Sheet open={open} onOpenChange={({open: isOpen}) => onOpenChange(isOpen)}>
            <SheetContent className="sm:max-w-lg" variant="inset">
                <SheetHeader>
                    <SheetTitle>{isEdit ? t("form.editTitle", {name: plan.name}) : t("form.newTitle")}</SheetTitle>
                    <SheetDescription>{t("form.description")}</SheetDescription>
                </SheetHeader>

                <form
                    className="flex min-h-0 flex-1 flex-col"
                    onSubmit={(event) => {
                        event.preventDefault();
                        onSubmit(toPayload(form));
                    }}
                >
                    <SheetBody scrollFade>
                        <FieldGroup className="gap-5 py-4">
                            <Labeled label={t("form.fields.name")}>
                                <Input required maxLength={100} value={form.name} onChange={set("name")} />
                            </Labeled>

                            <Labeled label={t("form.fields.description")}>
                                <Textarea rows={2} maxLength={1000} value={form.description} onChange={set("description")} />
                            </Labeled>

                            <Section title={t("form.sections.pricing")}>
                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                    <Labeled label={t("form.fields.priceMonthly")}>
                                        <MoneyInput required value={form.priceMonthly} onChange={set("priceMonthly")} />
                                    </Labeled>
                                    <Labeled label={t("form.fields.priceYearly")}>
                                        <MoneyInput required value={form.priceYearly} onChange={set("priceYearly")} />
                                    </Labeled>
                                </div>
                                <label className="flex items-start gap-2 text-sm">
                                    <Checkbox
                                        className="mt-0.5"
                                        checked={form.priceByAgreement}
                                        onCheckedChange={({checked}) =>
                                            setForm((previous) => ({...previous, priceByAgreement: checked === true}))
                                        }
                                    />
                                    <span>
                                        <span className="font-medium">{t("priceByAgreement")}</span>
                                        <span className="text-muted-foreground block text-xs">{t("form.hints.priceByAgreement")}</span>
                                    </span>
                                </label>
                                <div>
                                    <Labeled label={t("form.fields.currency")}>
                                        <SettingOptionSelect
                                            type="CURRENCY"
                                            value={form.currency}
                                            onChange={(value) => setForm((previous) => ({...previous, currency: value}))}
                                        />
                                    </Labeled>
                                </div>
                            </Section>

                            <Section title={t("form.sections.limits")} hint={t("form.hints.limits")}>
                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                    <Labeled label={t("form.fields.maxProjects")} hint={t("form.hints.maxProjects")}>
                                        <CountInput
                                            value={form.maxProjects}
                                            placeholder={t("unlimited")}
                                            onChange={set("maxProjects")}
                                        />
                                    </Labeled>
                                    <Labeled label={t("form.fields.maxUsers")} hint={t("form.hints.maxUsers")}>
                                        <CountInput value={form.maxUsers} placeholder={t("unlimited")} onChange={set("maxUsers")} />
                                    </Labeled>
                                    <Labeled label={t("form.fields.extraProjectPrice")}>
                                        <MoneyInput
                                            value={form.extraProjectPrice}
                                            placeholder={t("notAvailable")}
                                            onChange={set("extraProjectPrice")}
                                        />
                                    </Labeled>
                                    <Labeled label={t("form.fields.extraUserPrice")}>
                                        <MoneyInput
                                            value={form.extraUserPrice}
                                            placeholder={t("notAvailable")}
                                            onChange={set("extraUserPrice")}
                                        />
                                    </Labeled>
                                </div>
                            </Section>

                            <Section title={t("form.sections.features")} hint={t("form.hints.features")}>
                                <div className="space-y-2">
                                    {PLAN_FEATURES.map((feature) => (
                                        <label key={feature} className="flex items-start gap-2 text-sm">
                                            <Checkbox
                                                className="mt-0.5"
                                                checked={form.features.includes(feature)}
                                                onCheckedChange={({checked}) => toggleFeature(feature, checked === true)}
                                            />
                                            <span>
                                                <span className="font-medium">{t(`features.${feature}.label`)}</span>
                                                <span className="text-muted-foreground block text-xs">
                                                    {t(`features.${feature}.description`)}
                                                </span>
                                            </span>
                                        </label>
                                    ))}
                                </div>
                            </Section>

                            <Labeled label={t("form.fields.trialDays")} hint={t("form.hints.trialDays")}>
                                <CountInput value={form.trialDays} placeholder={t("form.noTrial")} onChange={set("trialDays")} />
                            </Labeled>

                            <Labeled label={t("form.fields.highlights")} hint={t("form.hints.highlights")}>
                                <Textarea rows={4} value={form.highlights} onChange={set("highlights")} />
                            </Labeled>

                            <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
                                <Labeled label={t("form.fields.sortOrder")} hint={t("form.hints.sortOrder")}>
                                    <CountInput required value={form.sortOrder} onChange={set("sortOrder")} />
                                </Labeled>
                                <label className="flex items-center gap-2 pb-6 text-sm font-medium">
                                    <Switch
                                        checked={form.isActive}
                                        onCheckedChange={({checked}) => setForm((previous) => ({...previous, isActive: checked}))}
                                    />
                                    {t("form.fields.isActive")}
                                </label>
                            </div>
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

function Section({title, hint, children}: {title: string; hint?: string; children: ReactNode}) {
    return (
        <div className="space-y-3 border-t pt-4">
            <div>
                <h4 className="text-sm font-semibold">{title}</h4>
                {hint && <p className="text-muted-foreground text-xs">{hint}</p>}
            </div>
            {children}
        </div>
    );
}

function Labeled({label, hint, children}: {label: string; hint?: string; children: ReactNode}) {
    return (
        <label className="block space-y-1.5">
            <span className="text-sm font-medium">{label}</span>
            {children}
            {hint && <span className="text-muted-foreground block text-xs">{hint}</span>}
        </label>
    );
}

type NumericInputProps = {
    value: string;
    placeholder?: string;
    required?: boolean;
    onChange(event: React.ChangeEvent<HTMLInputElement>): void;
};

function MoneyInput(props: NumericInputProps) {
    return <Input type="number" inputMode="decimal" min={0} step="0.01" {...props} />;
}

function CountInput(props: NumericInputProps) {
    return <Input type="number" inputMode="numeric" min={0} step={1} {...props} />;
}
