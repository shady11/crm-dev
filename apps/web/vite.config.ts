import { build, defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from "@tailwindcss/vite";
import {readdirSync, readFileSync} from "fs";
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

/**
 * The files pdf.js (the document viewer) loads by itself at run time: its
 * worker, fonts and character maps for PDFs that don't embed their own, and
 * the decoders for scans. Served from /pdfjs/<version>/, so nothing comes
 * from another site and an upgrade never meets an old cached worker.
 */
function pdfjsAssets(): Plugin {
    const root = path.resolve(__dirname, "node_modules/pdfjs-dist");
    const files = () => {
        const {version} = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
        const list = new Map([
            // Named .js: not every web server knows .mjs is JavaScript.
            [`pdfjs/${version}/pdf.worker.min.js`, path.join(root, "legacy/build/pdf.worker.min.mjs")],
        ]);
        for (const dir of ["cmaps", "standard_fonts", "wasm"]) {
            for (const name of readdirSync(path.join(root, dir))) {
                // WebAssembly is off (see pdf-engine.ts), only its fallbacks are used.
                if (dir === "wasm" && !name.endsWith("_nowasm_fallback.js") && !name.startsWith("LICENSE")) continue;
                list.set(`pdfjs/${version}/${dir}/${name}`, path.join(root, dir, name));
            }
        }
        return list;
    };

    return {
        name: "pdfjs-assets",
        configureServer(server) {
            server.middlewares.use((req, res, next) => {
                const url = req.url?.split("?")[0].slice(1) ?? "";
                const file = url.startsWith("pdfjs/") && files().get(url);
                if (!file) return next();
                res.setHeader("Content-Type", url.endsWith(".js") ? "text/javascript" : "application/octet-stream");
                res.end(readFileSync(file));
            });
        },
        generateBundle() {
            for (const [fileName, file] of files()) this.emitFile({type: "asset", fileName, source: readFileSync(file)});
        },
    };
}

/**
 * The service worker (push notifications), as one self-contained /sw.js:
 * browsers look for it under a fixed name, and a worker for the whole site
 * has to sit at its root. Only in builds; the dev server has no push.
 */
function serviceWorker(): Plugin {
    return {
        name: "service-worker",
        apply: "build",
        async generateBundle() {
            const result = await build({
                configFile: false,
                logLevel: "warn",
                publicDir: false,
                resolve: {alias: {"@": path.resolve(__dirname, "./src")}},
                build: {
                    write: false,
                    lib: {
                        entry: path.resolve(__dirname, "src/sw/service-worker.ts"),
                        formats: ["iife"],
                        name: "serviceWorker",
                        fileName: () => "sw.js",
                    },
                },
                define: {"process.env.NODE_ENV": JSON.stringify("production")},
            });
            const [output] = [result].flat();
            if (!("output" in output)) throw new Error("Service worker: nothing was built");
            this.emitFile({type: "asset", fileName: "sw.js", source: output.output[0].code});
        },
    };
}

export default defineConfig(({ mode }) => ({
    plugins: [
        react(),
        tailwindcss(),
        pdfjsAssets(),
        serviceWorker(),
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
