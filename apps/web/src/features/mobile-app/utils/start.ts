import {listenForInstallPrompt} from "./install.ts";

/**
 * Makes the site installable and able to show notifications. Called once,
 * before the first render: the browser may offer installation right away.
 */
export function startMobileApp(open: (url: string) => void) {
    listenForInstallPrompt();

    // Missing on plain http and in some private windows; the dev server has no /sw.js.
    if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;

    navigator.serviceWorker.register("/sw.js").catch((error: unknown) => {
        console.warn("Service worker not registered", error);
    });
    // A notification was tapped while the app is open (src/sw/service-worker.ts).
    navigator.serviceWorker.addEventListener("message", (event: MessageEvent<{type?: string; url?: string}>) => {
        if (event.data.type === "open" && event.data.url) open(event.data.url);
    });
}
