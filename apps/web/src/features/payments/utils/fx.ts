/**
 * FX on the payment form. The API stores what was handed over, what it was
 * credited as in the company currency, and the rate between them as
 * received-currency units per one company-currency unit. People quote a
 * rate the other way when their own currency is the weaker one ("1 USD =
 * 87.5 KGS" on a KGS company taking dollars), so the form asks for it in
 * whichever direction reads naturally and converts here.
 */

/** Currencies quoted as "1 <other> = N <this>": many of them to a dollar. */
const WEAK = new Set(["KGS", "KZT", "RUB", "UZS", "TJS", "AMD"]);

export type RateQuote = {
    /** "1 base = rate quote". */
    base: string;
    quote: string;
    /** True when `base` is the received currency. */
    baseIsReceived: boolean;
};

export function rateQuote(own: string, received: string): RateQuote {
    const ownIsWeak = WEAK.has(own) && !WEAK.has(received);
    return ownIsWeak
        ? {base: received, quote: own, baseIsReceived: true}
        : {base: own, quote: received, baseIsReceived: false};
}

/** Credited amount in the company currency, to the cent. */
export function creditedAmount(received: number, quoted: number, q: RateQuote): number {
    if (!(received > 0) || !(quoted > 0)) return 0;
    const value = q.baseIsReceived ? received * quoted : received / quoted;
    return Math.round(value * 100) / 100;
}

/** What has to be handed over for this credited amount, to the cent. */
export function receivedFor(credited: number, quoted: number, q: RateQuote): number {
    if (!(credited > 0) || !(quoted > 0)) return 0;
    const value = q.baseIsReceived ? credited / quoted : credited * quoted;
    return Math.round(value * 100) / 100;
}

/** A stored rate (received per own) in the quote's direction. */
export function quotedFromStored(stored: number, q: RateQuote): number {
    if (!(stored > 0)) return 0;
    const value = q.baseIsReceived ? 1 / stored : stored;
    return Number(value.toFixed(value >= 100 ? 2 : 4));
}

/** "1 USD = 87.5 KGS" for a payment as stored. */
export function rateLabel(stored: number, own: string, received: string): string {
    const q = rateQuote(own, received);
    return `1 ${q.base} = ${quotedFromStored(stored, q)} ${q.quote}`;
}
