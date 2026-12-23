import {companyToday} from "@/lib/company-day.ts";
import {formatDay} from "@/utils/date-formatter.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The company's calendar day something is due, and how many days away that
 * is: 0 all day today, negative from the day after.
 */
export function dueDay(iso: string, timeZone?: string | null, now: Date = new Date()) {
    const day = companyToday(timeZone, new Date(iso));
    return {
        date: formatDay(day, {utc: true}),
        days: Math.round((Date.parse(day) - Date.parse(companyToday(timeZone, now))) / DAY_MS),
    };
}
