/**
 * A phone number as WhatsApp's click-to-chat wants it: digits only, with
 * the country code. A local Kyrgyz number ("0700 123 456") gets 996.
 */
export function whatsappNumber(phone: string): string {
    const digits = phone.replace(/\D/g, "");
    if (digits.length === 10 && digits.startsWith("0")) return `996${digits.slice(1)}`;
    return digits;
}

/** Opens a chat with the client, the text already typed in: the manager presses Send. */
export function whatsappLink(phone: string, text: string): string {
    return `https://wa.me/${whatsappNumber(phone)}?text=${encodeURIComponent(text)}`;
}

export function phoneLink(phone: string): string {
    return `tel:${phone.replace(/[^\d+]/g, "")}`;
}
