import {getPushKey, removePushSubscription, savePushSubscription} from "@/features/mobile-app/api.ts";
import {authStorage} from "@/features/auth/utils/auth-storage.ts";
import {isAppleMobile, isInstalledApp} from "./install.ts";
import {SUPPORTED_LANGUAGES} from "@/lib/i18n";

export type PushState = "on" | "off" | "blocked" | "installFirst" | "unsupported";

function isSupported() {
    return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

async function currentSubscription() {
    if (!isSupported()) return null;
    const registration = await navigator.serviceWorker.getRegistration();
    return (await registration?.pushManager.getSubscription()) ?? null;
}

export async function getPushState(): Promise<PushState> {
    // Safari on iPhone has no push at all outside the installed app.
    if (isAppleMobile() && !isInstalledApp()) return "installFirst";
    if (!isSupported() || !(await navigator.serviceWorker.getRegistration())) return "unsupported";
    if (Notification.permission === "denied") return "blocked";
    return Notification.permission === "granted" && (await currentSubscription()) ? "on" : "off";
}

/** Has to be called from a tap: browsers only show the question then. */
export async function turnPushOn(language: string): Promise<PushState> {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") return permission === "denied" ? "blocked" : "off";
    await subscribe(language);
    return "on";
}

export async function turnPushOff(): Promise<PushState> {
    const subscription = await currentSubscription();
    if (subscription) {
        await removePushSubscription(subscription.endpoint);
        await subscription.unsubscribe();
    }
    return "off";
}

async function subscribe(language: string) {
    const key = decodeKey(await getPushKey());
    const {pushManager} = await navigator.serviceWorker.ready;

    let subscription = await pushManager.getSubscription();
    // Made for another server key (the database was replaced): it can't be used.
    if (subscription && !sameKey(subscription.options.applicationServerKey, key)) {
        await subscription.unsubscribe();
        subscription = null;
    }
    subscription ??= await pushManager.subscribe({userVisibleOnly: true, applicationServerKey: key});
    await savePushSubscription(subscription, supportedLanguage(language));
}

/**
 * Tells the API that this device is still in use, by whom and in which
 * language. Does nothing where notifications were never turned on.
 */
export async function refreshPush(language: string) {
    if ((await getPushState()) === "on") await subscribe(language);
}

/**
 * Signing out: this device gets no more of the user's notifications. The
 * browser keeps its subscription, so the next sign-in turns them on again.
 */
export async function forgetDevice() {
    const token = authStorage.getToken();
    // Leaving a "view as" session: the device was never the viewed user's.
    if (!token || authStorage.getImpersonatorToken()) return;
    try {
        const subscription = await currentSubscription();
        if (subscription) await removePushSubscription(subscription.endpoint, token);
    } catch {
        // Offline, perhaps. Signing out goes ahead regardless.
    }
}

function supportedLanguage(language: string) {
    return SUPPORTED_LANGUAGES.find((supported) => language.startsWith(supported)) ?? "ru";
}

/** The base64url key as the bytes PushManager takes. */
export function decodeKey(key: string) {
    const binary = atob(key.replace(/-/g, "+").replace(/_/g, "/"));
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

export function sameKey(a: ArrayBuffer | null, b: Uint8Array) {
    if (!a) return false;
    const bytes = new Uint8Array(a);
    return bytes.length === b.length && bytes.every((byte, index) => byte === b[index]);
}
