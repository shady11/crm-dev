/** Whole days left until a moment; negative once it has passed by a day. */
export function daysUntil(iso: string) {
    return Math.ceil((new Date(iso).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
}
