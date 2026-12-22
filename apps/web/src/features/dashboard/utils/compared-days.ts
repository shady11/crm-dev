import {formatDay} from "@/utils/date-formatter.ts";

const DAY = 24 * 60 * 60 * 1000;

/**
 * The first and last calendar day the API counted in [from, to), as UTC
 * midnights. Payments and contracts are stored as their day's UTC midnight,
 * so a day is in the range when that midnight is, whatever time zone the
 * server or the browser runs in.
 */
export function comparedDays(from: string, to: string): [Date, Date] {
    const first = Math.ceil(new Date(from).getTime() / DAY) * DAY;
    const last = Math.floor((new Date(to).getTime() - 1) / DAY) * DAY;
    return [new Date(first), new Date(Math.max(first, last))];
}

/**
 * "1–22 ноября", with the year only when it isn't the current one. Chrome has
 * no Kyrgyz month names and would use English ones, so a language it doesn't
 * know gets plain numbers: "01/11/2026 – 22/11/2026".
 */
export function formatDays([first, last]: [Date, Date], language: string, now: Date = new Date()) {
    if (Intl.DateTimeFormat.supportedLocalesOf(language).length === 0) {
        return `${formatDay(first, {utc: true})} – ${formatDay(last, {utc: true})}`;
    }
    const sameYear = last.getUTCFullYear() === now.getFullYear();
    return new Intl.DateTimeFormat(language, {
        day: "numeric",
        month: "long",
        ...(sameYear ? {} : {year: "numeric"}),
        timeZone: "UTC",
    }).formatRange(first, last);
}
