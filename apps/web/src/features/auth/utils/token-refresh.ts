import {refreshToken} from "@/features/auth/api/auth.api";
import {authStorage} from "@/features/auth/utils/auth-storage.ts";

/** How often an open tab checks whether its token needs refreshing. */
const CHECK_INTERVAL_MS = 5 * 60 * 1000;

/** The iat/exp claims of a JWT, or null if it can't be read. */
export function readTokenTimes(token: string): {iat: number; exp: number} | null {
    try {
        const part = token.split(".")[1];
        if (!part) return null;
        const json = atob(part.replace(/-/g, "+").replace(/_/g, "/"));
        const claims = JSON.parse(json) as {iat?: unknown; exp?: unknown};
        return typeof claims.iat === "number" && typeof claims.exp === "number"
            ? {iat: claims.iat, exp: claims.exp}
            : null;
    } catch {
        return null;
    }
}

/**
 * True once more than half of the token's lifetime has passed, while it is
 * still valid. An expired token can't be refreshed: the API answers 401 and
 * the app signs out as usual.
 */
export function shouldRefresh(token: string, nowMs = Date.now()): boolean {
    const times = readTokenTimes(token);
    if (!times) return false;
    const now = nowMs / 1000;
    return now < times.exp && now > times.iat + (times.exp - times.iat) / 2;
}

let inFlight: Promise<void> | null = null;

async function refreshIfDue() {
    const token = authStorage.getToken();
    // A "view as" session ends on its own schedule and is never refreshed.
    if (!token || authStorage.getImpersonatorToken() || !shouldRefresh(token)) return;

    inFlight ??= refreshToken()
        .then(({accessToken}) => {
            // Signed out or switched user while the request was out.
            if (authStorage.getToken() === token) authStorage.setToken(accessToken);
        })
        .catch(() => {
            // A 401 is handled by the API client (sign-out); anything else is
            // retried at the next check.
        })
        .finally(() => {
            inFlight = null;
        });
    await inFlight;
}

/**
 * Keeps the access token fresh while the app is open: the API issues
 * short-lived tokens (12h by default), so without this a tab left open
 * overnight would sign its user out. Returns a function that stops it.
 */
export function startTokenRefresh(): () => void {
    void refreshIfDue();
    const timer = window.setInterval(() => void refreshIfDue(), CHECK_INTERVAL_MS);
    const onVisible = () => {
        if (document.visibilityState === "visible") void refreshIfDue();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
        window.clearInterval(timer);
        document.removeEventListener("visibilitychange", onVisible);
    };
}
