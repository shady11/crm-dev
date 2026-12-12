import {useTranslation} from "react-i18next";
import {Checkbox} from "@/components/ui/checkbox.tsx";
import {Field, FieldDescription, FieldError, FieldLabel} from "@/components/ui/field.tsx";
import {Input} from "@/components/ui/input.tsx";
import {NativeSelect, NativeSelectOption} from "@/components/ui/native-select.tsx";
import {UNIT_FINISHING_VALUES, UNIT_VIEW_VALUES, type UnitFinishing} from "@/features/units/types/unit.types.ts";
import {useLayouts} from "@/features/units/layouts/use-layouts.ts";
import {unitDetailsErrors, type UnitDetailsDraft} from "@/features/units/utils/unit-details.ts";

type Props = {
    projectId?: string;
    value: UnitDetailsDraft;
    disabled?: boolean;
    onChange(value: UnitDetailsDraft): void;
};

/**
 * The unit card's details in the unit form: layout, finishing, views,
 * ceiling height, balcony and cadastral number.
 */
export function UnitDetailsFields({projectId, value, disabled, onChange}: Props) {
    const {t} = useTranslation("units");
    const layouts = useLayouts(projectId);
    const errors = unitDetailsErrors(value);
    const set = (patch: Partial<UnitDetailsDraft>) => onChange({...value, ...patch});

    return (
        <fieldset className="space-y-5 border-t pt-5" disabled={disabled}>
            <legend className="sr-only">{t("details.cardTitle")}</legend>
            <p className="text-sm font-medium">{t("details.cardTitle")}</p>

            <Field>
                <FieldLabel>{t("details.layout")}</FieldLabel>
                <NativeSelect value={value.layoutId} onChange={(e) => set({layoutId: e.target.value})}>
                    <NativeSelectOption value="">{t("details.noLayout")}</NativeSelectOption>
                    {(layouts.data ?? []).map((layout) => (
                        <NativeSelectOption key={layout.id} value={layout.id}>{layout.name}</NativeSelectOption>
                    ))}
                </NativeSelect>
                {layouts.data?.length === 0 && <FieldDescription>{t("details.noLayoutsYet")}</FieldDescription>}
            </Field>

            <Field>
                <FieldLabel>{t("details.finishing")}</FieldLabel>
                <NativeSelect value={value.finishing} onChange={(e) => set({finishing: e.target.value as UnitFinishing | ""})}>
                    <NativeSelectOption value="">{t("details.notSet")}</NativeSelectOption>
                    {UNIT_FINISHING_VALUES.map((finishing) => (
                        <NativeSelectOption key={finishing} value={finishing}>{t(`finishing.${finishing}`)}</NativeSelectOption>
                    ))}
                </NativeSelect>
            </Field>

            <div className="space-y-2">
                <p className="text-sm font-medium">{t("details.views")}</p>
                <div className="grid grid-cols-2 gap-2">
                    {UNIT_VIEW_VALUES.map((view) => (
                        <label key={view} className="flex items-center gap-2 text-sm">
                            <Checkbox
                                checked={value.views.includes(view)}
                                onCheckedChange={({checked}) =>
                                    set({views: checked === true ? [...value.views, view] : value.views.filter((v) => v !== view)})}
                            />
                            {t(`view.${view}`)}
                        </label>
                    ))}
                </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
                <Field invalid={errors.includes("ceilingHeight")}>
                    <FieldLabel>{t("details.ceilingHeight")}</FieldLabel>
                    <Input inputMode="decimal" placeholder="2,8" value={value.ceilingHeight} onChange={(e) => set({ceilingHeight: e.target.value})} />
                    <FieldError>{errors.includes("ceilingHeight") ? t("details.ceilingHeightInvalid") : null}</FieldError>
                </Field>
                <Field invalid={errors.includes("balconyArea")}>
                    <FieldLabel>{t("details.balconyArea")}</FieldLabel>
                    <Input inputMode="decimal" value={value.balconyArea} onChange={(e) => set({balconyArea: e.target.value})} />
                    <FieldError>{errors.includes("balconyArea") ? t("details.balconyAreaInvalid") : null}</FieldError>
                </Field>
            </div>

            <Field>
                <FieldLabel>{t("details.cadastralNumber")}</FieldLabel>
                <Input maxLength={64} value={value.cadastralNumber} onChange={(e) => set({cadastralNumber: e.target.value})} />
            </Field>
        </fieldset>
    );
}
