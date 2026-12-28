import {describePush, type PushPayload} from "./push-notification.ts";

/**
 * Runs in the background, also while the CRM is closed: shows push
 * notifications and opens the right page on a tap. It deliberately caches
 * nothing, so an installed app always runs the version on the server.
 *
 * Built separately into /sw.js (see serviceWorker() in vite.config.ts).
 */
declare const self: ServiceWorkerGlobalScope;

self.addEventListener("install", () => void self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
    const payload = event.data?.json() as PushPayload | undefined;
    if (!payload) return;
    const {title, body, url} = describePush(payload);

    event.waitUntil(self.registration.showNotification(title, {
        body,
        tag: payload.id,
        lang: payload.language,
        icon: "/icons/app-192.png",
        badge: "/icons/notification-badge.png",
        data: {url},
    }));
});

self.addEventListener("notificationclick", (event) => {
    event.notification.close();
    const {url} = event.notification.data as {url: string};

    event.waitUntil((async () => {
        const [open] = await self.clients.matchAll({type: "window", includeUncontrolled: true});
        if (!open) {
            await self.clients.openWindow(url);
            return;
        }
        // Already running: move within the app rather than load it again.
        open.postMessage({type: "open", url});
        await open.focus();
    })());
});
