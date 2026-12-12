import {DataList, DataListItem, DataListItemLabel, DataListItemValue} from "@/components/ui/data-list.tsx";
import {
    type Unit,
    UNIT_TYPE_LABEL_KEYS
} from "@/features/units/types/unit.types.ts";
import {UnitLayoutImage} from "@/features/units/components/unit-layout-image.tsx";
import type {Floor} from "@/features/floors/types/floor.types.ts";
import {useTranslation} from "react-i18next";
import {useCompanyFormatters} from "@/features/auth/hooks/use-company-formatters.ts";

interface UnitOverviewProps {
    unit: Unit;
    floor: Floor;
}

// The price and status are in the sheet's summary above the tabs.
export const UnitOverview = ({
                                 unit,
                                 floor,
                             }: UnitOverviewProps) => {
    const { t } = useTranslation("units");
    const { formatPricePerSqm, formatArea, formatNumber } = useCompanyFormatters();
    const views = (unit.views ?? []).map((view) => t(`view.${view}`)).join(", ");

    const pricePerSqM =
        parseFloat(unit.area) > 0
            ? Math.round(parseFloat(unit.price) / parseFloat(unit.area))
            : 0;

    return (
        <div className="space-y-4">
        {unit.layout && <UnitLayoutImage layout={unit.layout} />}
        <div className="border border-secondary rounded-lg px-4 py-2">
            <DataList className="divide-y">
                <DataListItem>
                    <DataListItemLabel>{t("overview.numberLabel")}</DataListItemLabel>
                    <DataListItemValue>{unit.number}</DataListItemValue>
                </DataListItem>
                <DataListItem>
                    <DataListItemLabel>{t("common:labels.floor")}</DataListItemLabel>
                    <DataListItemValue>{floor.number}</DataListItemValue>
                </DataListItem>
                <DataListItem>
                    <DataListItemLabel>{t("common:labels.type")}</DataListItemLabel>
                    <DataListItemValue>{t(UNIT_TYPE_LABEL_KEYS[unit.type])}</DataListItemValue>
                </DataListItem>
                <DataListItem>
                    <DataListItemLabel>{t("common:labels.rooms")}</DataListItemLabel>
                    <DataListItemValue>{unit.rooms}</DataListItemValue>
                </DataListItem>
                <DataListItem>
                    <DataListItemLabel>{t("common:labels.area")}</DataListItemLabel>
                    <DataListItemValue>{formatArea(unit.area)}</DataListItemValue>
                </DataListItem>
                <DataListItem>
                    <DataListItemLabel>{t("overview.pricePerSqmLabel")}</DataListItemLabel>
                    <DataListItemValue>{formatPricePerSqm(pricePerSqM)}</DataListItemValue>
                </DataListItem>
                {/* The card's details, where filled in. */}
                {unit.layout && (
                    <DataListItem>
                        <DataListItemLabel>{t("details.layout")}</DataListItemLabel>
                        <DataListItemValue>{unit.layout.name}</DataListItemValue>
                    </DataListItem>
                )}
                {unit.finishing && (
                    <DataListItem>
                        <DataListItemLabel>{t("details.finishing")}</DataListItemLabel>
                        <DataListItemValue>{t(`finishing.${unit.finishing}`)}</DataListItemValue>
                    </DataListItem>
                )}
                {views && (
                    <DataListItem>
                        <DataListItemLabel>{t("details.views")}</DataListItemLabel>
                        <DataListItemValue>{views}</DataListItemValue>
                    </DataListItem>
                )}
                {unit.ceilingHeight != null && (
                    <DataListItem>
                        <DataListItemLabel>{t("details.ceilingHeight")}</DataListItemLabel>
                        <DataListItemValue>{t("details.metres", {value: formatNumber(Number(unit.ceilingHeight))})}</DataListItemValue>
                    </DataListItem>
                )}
                {unit.balconyArea != null && (
                    <DataListItem>
                        <DataListItemLabel>{t("details.balconyArea")}</DataListItemLabel>
                        <DataListItemValue>{formatArea(unit.balconyArea)}</DataListItemValue>
                    </DataListItem>
                )}
                {unit.cadastralNumber && (
                    <DataListItem>
                        <DataListItemLabel>{t("details.cadastralNumber")}</DataListItemLabel>
                        <DataListItemValue>{unit.cadastralNumber}</DataListItemValue>
                    </DataListItem>
                )}
            </DataList>
        </div>
        </div>
    );
}