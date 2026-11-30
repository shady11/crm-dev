import {useMemo} from "react";
import {useTranslation} from "react-i18next";
import {formatDay} from "@/utils/date-formatter.ts";

export type CompanySettings = {
    currency?: string | null;
    locale?: string | null;
    timezone?: string | null;
};

const DEFAULT_CURRENCY = "KGS"; // matches Company.currency's own schema default

/**
 * Currencies shown by their sign rather than their ISO code. The som sign
 * (U+20C0) is drawn by the 'Kerege Som' font in index.css, since few fonts
 * have it. Anything not listed keeps its code ("USD").
 */
const CURRENCY_SIGNS: Record<string, string> = {
    KGS: "\u20C0",
};
/** "1,490 ⃀" / "1,490 USD": an amount in a currency other than the company's own. */
export function formatMoneyIn(value: number | string, currency: string): string {
    const amount = new Intl.NumberFormat("en-US", {maximumFractionDigits: 2}).format(Number(value));
    return `${amount} ${CURRENCY_SIGNS[currency] ?? currency}`;
}

const DEFAULT_LOCALE = "ru-RU"; // primary target market language, not a browser guess

/**
 * Centralizes number/currency/date formatting so it can never again drift
 * into the inconsistent state found this session — some components hardcoding
 * "ru-RU", others "en-US", all of them hardcoding "$" regardless of the
 * company's actual configured currency.
 *
 * `company` is optional and defaults are deliberately conservative rather
 * than guessing. Most call sites should use useCompanyFormatters() instead
 * (features/auth/hooks/use-company-formatters.ts), which binds this to the
 * signed-in user's own company automatically — call this directly only when
 * you already have a specific company's settings in hand (e.g. the super
 * admin viewing a tenant that isn't the caller's own).
 */
export function useFormatters(company?: CompanySettings) {

    const locale = company?.locale || DEFAULT_LOCALE;
    const currency = company?.currency || DEFAULT_CURRENCY;
    // "м²" in Russian and Kyrgyz, "m²" in English: the reader's script.
    const {t} = useTranslation("common");
    const sqm = t("units.sqm");

    return useMemo(() => {
        const number = new Intl.NumberFormat(locale);
        // Money reads as "12,345 ⃀": comma-grouped digits, then the
        // currency's sign (or its ISO code when it has none listed). Built by hand because Intl's currency style puts the code
        // before the amount in some locales, and pinned to en-US because
        // ru-RU groups with spaces rather than commas.
        const amount = new Intl.NumberFormat("en-US", {
            maximumFractionDigits: 0,
        });
        const sign = CURRENCY_SIGNS[currency] ?? currency;
        const money = (value: number) => `${amount.format(value)} ${sign}`;
        const area = new Intl.NumberFormat(locale, {maximumFractionDigits: 2});
        const time = new Intl.DateTimeFormat(locale, { timeStyle: "short" });

        return {
            formatNumber: (value: number) => number.format(value),
            formatCurrency: money,
            formatPricePerSqm: (value: number) => `${money(value)}/${sqm}`,
            // The area as measured, to the hundredth: a sale contract
            // states 42.5 m², so the chessboard and the deal must too.
            formatArea: (value: number | string) => `${area.format(Number(value))} ${sqm}`,
            formatDate: (value: string | Date) => formatDay(value),
            formatDateTime: (value: string | Date) => `${formatDay(value)} ${time.format(new Date(value))}`,
            // The bare ISO currency code (e.g. "KGS") - for labels like
            // "Deposit (KGS)" where a full Intl.NumberFormat call would be
            // overkill, but "$" regardless of the company's currency is wrong.
            currencyCode: sign,
        };
    }, [locale, currency, sqm]);
}