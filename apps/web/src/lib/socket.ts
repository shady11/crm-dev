import {io, type Socket} from "socket.io-client";
import {authStorage} from "@/features/auth/utils/auth-storage.ts";

let socket: Socket | null = null;

export function getNotificationsSocket(): Socket | null {
    const token = authStorage.getToken();
    if (!token) return null;

    if (socket?.connected) return socket;

    // VITE_API_URL may be relative ("/api", behind the production nginx
    // proxy) or a full URL on another origin.
    const apiOrigin = new URL(import.meta.env.VITE_API_URL, window.location.origin).origin;

    socket = io(`${apiOrigin}/notifications`, {
        // Read on every (re)connect, so a reconnect after the token was
        // refreshed doesn't present the old, expired one.
        auth: (cb) => cb({ token: authStorage.getToken() }),
        transports: ["websocket"],
    });

    return socket;
}

export function disconnectNotificationsSocket() {
    socket?.disconnect();
    socket = null;
}