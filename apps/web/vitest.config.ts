import { defineConfig } from "vitest/config";

// Unit tests for the web app's logic (utils, API-client helpers). Kept apart
// from vite.config.ts so the build's plugins (Tailwind, CSP) stay out of it.
export default defineConfig({
    resolve: {
        alias: {
            "@": new URL("./src", import.meta.url).pathname,
        },
    },
    test: {
        environment: "jsdom",
        include: ["src/**/*.test.{ts,tsx}"],
        restoreMocks: true,
    },
});
