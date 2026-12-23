import type {DateValue} from "@ark-ui/react";
import {CalendarBlankIcon} from "@phosphor-icons/react";
import {useTranslation} from "react-i18next";
import {Button} from "@/components/ui/button";
import {DatePicker, DatePickerContent, DatePickerTrigger} from "@/components/ui/date-picker.tsx";
import {
    CalendarMonthSelect,
    CalendarNextTrigger,
    CalendarPrevTrigger,
    CalendarTable,
    CalendarTableDays,
    CalendarViewControl,
    CalendarWeekDays,
    CalendarYearSelect
} from "@/components/ui/calendar.tsx";
import {formatDate} from "@/utils/date-formatter.ts";

interface DealDatePickerProps {
    /** Always one picked day: the deal dialogs have no "no date" state. */
    value: DateValue[];
    onValueChange: (value: DateValue[]) => void;
    min?: DateValue;
    max?: DateValue;
}

/** The single-day picker the deal dialogs share: a full-width outline button
 *  showing the picked day, opening a month calendar. */
export function DealDatePicker({ value, onValueChange, min, max }: DealDatePickerProps) {
    const { i18n } = useTranslation();
    return (
        <DatePicker onValueChange={(details) => onValueChange(details.value)} value={value} min={min} max={max}>
            <DatePickerTrigger asChild>
                <Button className="w-full flex justify-between" variant="outline">
                    {formatDate(value[0].toString(), i18n.language).date}
                    <CalendarBlankIcon />
                </Button>
            </DatePickerTrigger>
            <DatePickerContent>
                <CalendarViewControl>
                    <CalendarPrevTrigger />
                    <CalendarMonthSelect />
                    <CalendarYearSelect />
                    <CalendarNextTrigger />
                </CalendarViewControl>
                <CalendarTable>
                    <CalendarWeekDays />
                    <CalendarTableDays />
                </CalendarTable>
            </DatePickerContent>
        </DatePicker>
    );
}
