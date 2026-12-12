import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from "@tailwindcss/vite";
import path from "path";

/**
 * Content-Security-Policy for the built app, as a <meta> tag so it travels
 * with index.html to whatever server hosts it. The access token lives in
 * localStorage, so the policy's job is to stop any injected script from
 * running or from sending data anywhere but our own API: scripts only from
 * our own origin, network only to the API (and its WebSocket). Inline styles
 * stay allowed, as the UI libraries set them. Not applied by the dev server,
 * whose hot reload needs inline scripts.
 */
function contentSecurityPolicy(apiUrl: string | undefined): Plugin {
    // A relative API URL ("/api", served through the production nginx proxy)
    // is our own origin, which 'self' already covers, WebSocket included.
    const apiOrigin = apiUrl && /^https?:\/\//.test(apiUrl) ? new URL(apiUrl).origin : "";
    const socketOrigin = apiOrigin && apiOrigin.replace(/^http/, "ws");
    const policy = [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self' data:",
        `connect-src 'self' ${apiOrigin} ${socketOrigin}`.trim(),
        "frame-src 'self' blob: data:",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
    ].join("; ");

    return {
        name: "content-security-policy",
        apply: "build",
        transformIndexHtml: () => [
            {tag: "meta", attrs: {"http-equiv": "Content-Security-Policy", content: policy}, injectTo: "head-prepend"},
        ],
    };
}

export default defineConfig(({ mode }) => ({
    plugins: [
        react(),
        tailwindcss(),
        contentSecurityPolicy(process.env.VITE_API_URL ?? loadEnv(mode, process.cwd(), "VITE_").VITE_API_URL),
    ],
    server: {
        // Inside Docker (see docker-compose.yml) file-change events from a
        // bind mount don't always reach the container — notably Docker
        // Desktop on Windows with the code on a Windows drive — so poll.
        watch: process.env.VITE_USE_POLLING === "true"
            ? {usePolling: true, interval: 300}
            : undefined,
    },
    resolve: {
        alias: {
            "@": path.resolve(__dirname, "./src"),
        },
    },
}))
