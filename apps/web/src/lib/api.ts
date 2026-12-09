import axios from "axios";
import {authStorage} from "@/features/auth/utils/auth-storage.ts";
import {disconnectNotificationsSocket} from "@/lib/socket.ts";
import i18n from "@/lib/i18n";

export const api = axios.create({
    baseURL: import.meta.env.VITE_API_URL,
});

api.interceptors.request.use((config) => {
    const token = authStorage.getToken();

    if (token) {
        config.headers.Authorization = `Bearer ${token}`;
    }

    // The app's own language, not the browser's: the Excel exports are
    // written in it.
    if (i18n.language) {
        config.headers["Accept-Language"] = i18n.language;
    }

    return config;
});

// Endpoints where a 401 means "the password you typed into this form was
// wrong" rather than "your session has expired" — the global logout below
// would otherwise force-log-out a fully signed-in user for a simple typo.
// The sign-in form itself is one too (SA-12): reloading the page would
// lose the reason it shows.
const REAUTH_ENDPOINTS = ["/auth/login", "/auth/me/password", "/auth/2fa/disable"];

api.interceptors.response.use(
    (response) => response,
    (error) => {
        const isReauthEndpoint = REAUTH_ENDPOINTS.some((path) => error.config?.url?.includes(path));

        if (error.response?.status === 401 && !isReauthEndpoint) {
            disconnectNotificationsSocket();

            // SA-5: a "view as" session that ran out goes back to the
            // platform admin's own session, where they were, instead of
            // signing them out. If that session has expired too, the next
            // 401 lands here with nothing stashed and signs out as usual.
            const impersonatorToken = authStorage.getImpersonatorToken();
            if (error.response?.data?.code === "IMPERSONATION_ENDED" && impersonatorToken) {
                const returnTo = authStorage.getImpersonationReturn() ?? "/companies";
                authStorage.setToken(impersonatorToken);
                authStorage.clearImpersonatorToken();
                authStorage.setFlash("impersonation.ended");
                window.location.href = returnTo;
                return Promise.reject(error);
            }

            authStorage.clear();
            authStorage.clearImpersonatorToken();
            window.location.href = "/login";
        }

        // SA-6: the API refuses everything until a password set by someone
        // else is replaced; take the person to where they can do that.
        if (
            error.response?.status === 403 &&
            error.response?.data?.code === "PASSWORD_CHANGE_REQUIRED" &&
            window.location.pathname !== "/change-password"
        ) {
            window.location.href = "/change-password";
        }

        // The company's trial ended while this page was open: the session
        // has turned read-only, so reload it and the add/edit buttons go.
        if (error.response?.status === 403 && error.response?.data?.code === "COMPANY_READ_ONLY") {
            window.dispatchEvent(new Event(COMPANY_READ_ONLY_EVENT));
        }

        return Promise.reject(error);
    },
);

export const COMPANY_READ_ONLY_EVENT = "company-read-only";