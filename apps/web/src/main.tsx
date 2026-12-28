import React from "react";
import ReactDOM from "react-dom/client";
import {IconContext} from "@phosphor-icons/react";
import {RouterProvider} from "react-router-dom";
import {AppProviders} from "./app/providers";
import {router} from "./routes/router.tsx";
import "./index.css";
import {Toaster} from "@/components/ui/toast.tsx";
import {ErrorBoundary} from "@/components/shared/error-boundary.tsx";
import "@/lib/i18n"
import {startMobileApp} from "@/features/mobile-app/utils/start.ts";

startMobileApp((url) => void router.navigate(url));

// Size where a class doesn't set one. The text or label beside an icon says what it means.
const ICON_DEFAULTS = {size: 24, weight: "duotone", "aria-hidden": true} as const;

ReactDOM.createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
        <IconContext.Provider value={ICON_DEFAULTS}>
            <ErrorBoundary>
                <AppProviders>
                    <RouterProvider router={router} />
                    <Toaster />
                </AppProviders>
            </ErrorBoundary>
        </IconContext.Provider>
    </React.StrictMode>,
);